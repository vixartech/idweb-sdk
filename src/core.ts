import * as oauth from 'oauth4webapi';

const responseParameters = [
  'code',
  'state',
  'error',
  'error_description',
  'error_uri',
  'iss',
  'session_state',
];

/** Configuration for a public OAuth client. Never put a client secret in browser code. */
export interface ClientOptions {
  issuer: string;
  clientId: string;
  redirectUri: string;
  scopes?: readonly string[];
}

/** Keep this one-use transaction private and bind it to the initiating browser. */
export interface LoginTransaction {
  state: string;
  nonce: string;
  codeVerifier: string;
}

export interface LoginStart {
  url: string;
  transaction: LoginTransaction;
}

export interface LoginResult {
  tokens: oauth.TokenEndpointResponse;
  claims: oauth.IDToken;
}

/** The refreshed tokens and, when returned by the provider, verified identity claims. */
export interface RefreshResult {
  tokens: oauth.TokenEndpointResponse;
  claims?: oauth.IDToken;
}

/** A framework-independent OpenID Connect client. */
export interface Client {
  start(): Promise<LoginStart>;
  complete(callback: string, transaction: LoginTransaction): Promise<LoginResult>;
  refresh(refreshToken: string, original: oauth.IDToken): Promise<RefreshResult>;
}

class OidcClient implements Client {
  constructor(
    private readonly server: oauth.AuthorizationServer,
    private readonly authorizationEndpoint: string,
    private readonly client: oauth.Client,
    private readonly redirectUri: string,
    private readonly scopes: readonly string[],
    private readonly auth: oauth.ClientAuth,
  ) {}

  /** Discover a trusted HTTPS issuer. An HTTP loopback issuer is allowed for local development. */
  static async discover(options: ClientOptions, auth: oauth.ClientAuth): Promise<Client> {
    const issuer = new URL(options.issuer);
    const redirect = new URL(options.redirectUri);
    if (
      !options.clientId ||
      issuer.username ||
      issuer.password ||
      issuer.search ||
      issuer.hash ||
      !secureOrLoopback(issuer) ||
      !secureOrLoopback(redirect) ||
      redirect.username ||
      redirect.password ||
      redirect.hash ||
      responseParameters.some((key) => redirect.searchParams.has(key))
    ) {
      throw new TypeError('Invalid client configuration');
    }
    const requestOptions = { [oauth.allowInsecureRequests]: issuer.protocol === 'http:' };
    const response = await oauth.discoveryRequest(issuer, requestOptions);
    const server = await oauth.processDiscoveryResponse(issuer, response);
    if (
      !server.authorization_endpoint ||
      !server.token_endpoint ||
      !server.jwks_uri ||
      !server.code_challenge_methods_supported?.includes('S256')
    ) {
      throw new Error('Issuer does not provide the required OIDC endpoints and PKCE S256');
    }
    for (const endpoint of [
      server.authorization_endpoint,
      server.token_endpoint,
      server.jwks_uri,
    ]) {
      const url = new URL(endpoint);
      if (!secureOrLoopback(url) || url.username || url.password || url.hash) {
        throw new Error('Issuer advertised an unsafe endpoint');
      }
    }
    const scopes = [...new Set(['openid', ...(options.scopes ?? [])])];
    return new OidcClient(
      server,
      server.authorization_endpoint,
      { client_id: options.clientId },
      redirect.href,
      scopes,
      auth,
    );
  }

  /** Start a login. Persist the transaction securely before redirecting the browser. */
  async start(): Promise<LoginStart> {
    const transaction = {
      state: oauth.generateRandomState(),
      nonce: oauth.generateRandomNonce(),
      codeVerifier: oauth.generateRandomCodeVerifier(),
    };
    const url = new URL(this.authorizationEndpoint);
    const params = new URLSearchParams({
      client_id: this.client.client_id,
      redirect_uri: this.redirectUri,
      response_type: 'code',
      scope: this.scopes.join(' '),
      state: transaction.state,
      nonce: transaction.nonce,
      code_challenge: await oauth.calculatePKCECodeChallenge(transaction.codeVerifier),
      code_challenge_method: 'S256',
    });
    for (const [key, value] of params) {
      if (url.searchParams.has(key))
        throw new Error('Authorization endpoint conflicts with request parameters');
      url.searchParams.append(key, value);
    }
    return { url: url.href, transaction };
  }

  /** Complete a login using the matching, securely stored, single-use transaction. */
  async complete(callback: string, transaction: LoginTransaction): Promise<LoginResult> {
    const actual = new URL(callback);
    const expected = new URL(this.redirectUri);
    if (
      actual.origin !== expected.origin ||
      actual.pathname !== expected.pathname ||
      actual.hash ||
      actual.username ||
      actual.password ||
      !retainsQuery(actual.searchParams, expected.searchParams) ||
      !validProof(transaction.state) ||
      !validProof(transaction.nonce) ||
      !validProof(transaction.codeVerifier)
    ) {
      throw new TypeError('Invalid login callback or transaction');
    }
    const params = oauth.validateAuthResponse(this.server, this.client, actual, transaction.state);
    const requestOptions = {
      [oauth.allowInsecureRequests]: new URL(this.server.issuer).protocol === 'http:',
    };
    const response = await oauth.authorizationCodeGrantRequest(
      this.server,
      this.client,
      this.auth,
      params,
      this.redirectUri,
      transaction.codeVerifier,
      requestOptions,
    );
    const tokens = await oauth.processAuthorizationCodeResponse(
      this.server,
      this.client,
      response,
      {
        expectedNonce: transaction.nonce,
        requireIdToken: true,
      },
    );
    await oauth.validateApplicationLevelSignature(this.server, response, requestOptions);
    const claims = oauth.getValidatedIdTokenClaims(tokens);
    if (
      !claims ||
      !validIdentity(claims, this.server.issuer, this.client.client_id) ||
      tokens.token_type !== 'bearer'
    ) {
      throw new Error('Invalid token response');
    }
    return { tokens, claims };
  }

  /** Refresh tokens using the trusted claims from the original verified login. */
  async refresh(refreshToken: string, original: oauth.IDToken): Promise<RefreshResult> {
    if (
      !refreshToken ||
      !validIdentity(original, this.server.issuer, this.client.client_id) ||
      !original.nonce
    ) {
      throw new TypeError('Invalid refresh request');
    }
    const previous = {
      iss: original.iss,
      sub: original.sub,
      aud: Array.isArray(original.aud) ? [...original.aud] : original.aud,
      azp: original.azp,
      nonce: original.nonce,
      auth_time: original.auth_time,
    };
    const requestOptions = {
      [oauth.allowInsecureRequests]: new URL(this.server.issuer).protocol === 'http:',
    };
    const response = await oauth.refreshTokenGrantRequest(
      this.server,
      this.client,
      this.auth,
      refreshToken,
      requestOptions,
    );
    const tokens = await oauth.processRefreshTokenResponse(this.server, this.client, response);
    if (tokens.token_type !== 'bearer') throw new Error('Invalid token response');
    if (tokens.id_token) {
      await oauth.validateApplicationLevelSignature(this.server, response, requestOptions);
      const claims = oauth.getValidatedIdTokenClaims(tokens);
      if (
        !claims ||
        !validIdentity(claims, this.server.issuer, this.client.client_id) ||
        claims.iss !== previous.iss ||
        claims.sub !== previous.sub ||
        !sameAudience(claims.aud, previous.aud) ||
        claims.azp !== previous.azp ||
        (claims.nonce !== undefined && claims.nonce !== previous.nonce) ||
        (claims.auth_time !== undefined && claims.auth_time !== previous.auth_time)
      ) {
        throw new Error('Invalid refreshed identity');
      }

      return { tokens, claims };
    }
    return { tokens };
  }
}

function retainsQuery(actual: URLSearchParams, expected: URLSearchParams): boolean {
  for (const key of new Set(expected.keys())) {
    const actualValues = actual.getAll(key);
    const expectedValues = expected.getAll(key);
    if (
      actualValues.length !== expectedValues.length ||
      expectedValues.some((value, index) => actualValues[index] !== value)
    )
      return false;
  }
  return true;
}

export async function discoverClient(
  options: ClientOptions,
  auth: oauth.ClientAuth,
): Promise<Client> {
  return OidcClient.discover(options, auth);
}

function secureOrLoopback(url: URL): boolean {
  return (
    url.protocol === 'https:' ||
    (url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
  );
}

function validProof(value: string): boolean {
  return /^[A-Za-z0-9._~-]{43,128}$/.test(value);
}

function validIdentity(claims: oauth.IDToken, issuer: string, clientId: string): boolean {
  if (
    !claims ||
    claims.iss !== issuer ||
    typeof claims.sub !== 'string' ||
    !claims.sub ||
    typeof claims.iat !== 'number' ||
    !Number.isFinite(claims.iat) ||
    claims.iat > Date.now() / 1000 + 60 ||
    (claims.azp !== undefined && claims.azp !== clientId) ||
    (claims.nonce !== undefined && (typeof claims.nonce !== 'string' || !claims.nonce)) ||
    (claims.auth_time !== undefined &&
      (typeof claims.auth_time !== 'number' || !Number.isFinite(claims.auth_time)))
  ) {
    return false;
  }
  const audience = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  return (
    audience.length > 0 &&
    audience.every((value) => typeof value === 'string' && value.length > 0) &&
    audience.includes(clientId) &&
    (audience.length === 1 || claims.azp === clientId)
  );
}

function sameAudience(left: string | string[], right: string | string[]): boolean {
  const a = new Set(Array.isArray(left) ? left : [left]);
  const b = new Set(Array.isArray(right) ? right : [right]);
  return a.size === b.size && [...a].every((audience) => b.has(audience));
}
