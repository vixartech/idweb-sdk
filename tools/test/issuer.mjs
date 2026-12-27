import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { createServer } from 'node:http';

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'test', alg: 'RS256', use: 'sig' };

export async function startIssuer(t) {
  const provider = {
    authorizationQuery: '',
    claimOverrides: {},
    refreshOverrides: {},
  };
  function jwt(claims) {
    const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
    const payload = `${encode({ alg: 'RS256', kid: 'test' })}.${encode(claims)}`;
    const signature = sign('RSA-SHA256', Buffer.from(payload), privateKey);
    if (provider.corruptSignature) signature[0] ^= 1;
    return `${payload}.${signature.toString('base64url')}`;
  }

  const server = createServer(async (request, response) => {
    response.setHeader('content-type', 'application/json');
    if (request.url === '/.well-known/openid-configuration') {
      response.end(
        JSON.stringify({
          issuer,
          authorization_endpoint: `${issuer}/authorize${provider.authorizationQuery}`,
          token_endpoint: `${issuer}/token`,
          jwks_uri: `${issuer}/jwks`,
          response_types_supported: ['code'],
          code_challenge_methods_supported: ['S256'],
          id_token_signing_alg_values_supported: ['RS256'],
        }),
      );
    } else if (request.url === '/jwks') {
      response.end(JSON.stringify({ keys: [jwk] }));
    } else if (request.url === '/token') {
      if (
        provider.requireSecret &&
        request.headers.authorization !== `Basic ${Buffer.from('app:secret').toString('base64')}`
      ) {
        response.writeHead(401).end(JSON.stringify({ error: 'invalid_client' }));
        return;
      }
      let body = '';
      for await (const chunk of request) body += chunk;
      const params = new URLSearchParams(body);
      if (params.get('grant_type') === 'refresh_token') {
        if (params.get('refresh_token') !== 'old') {
          response.writeHead(400).end(JSON.stringify({ error: 'invalid_grant' }));
          return;
        }
        const now = Math.floor(Date.now() / 1000);
        const idToken =
          provider.refreshSubject &&
          jwt({
            iss: issuer,
            sub: provider.refreshSubject,
            aud: 'app',
            iat: now,
            exp: now + 300,
            ...provider.refreshOverrides,
          });
        response.end(
          JSON.stringify({
            access_token: 'renewed',
            token_type: 'Bearer',
            refresh_token: 'new',
            expires_in: 300,
            ...(idToken ? { id_token: idToken } : {}),
          }),
        );
        return;
      }
      const actual = createHash('sha256').update(params.get('code_verifier')).digest('base64url');
      if (actual !== provider.challenge) {
        response.writeHead(400).end(JSON.stringify({ error: 'invalid_grant' }));
        return;
      }
      const now = Math.floor(Date.now() / 1000);
      response.end(
        JSON.stringify({
          access_token: 'access',
          token_type: 'Bearer',
          expires_in: 300,
          id_token: jwt({
            iss: issuer,
            sub: 'user',
            aud: 'app',
            iat: now,
            exp: now + 300,
            nonce: provider.nonce,
            ...provider.claimOverrides,
          }),
        }),
      );
    } else {
      response.writeHead(404).end();
    }
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const issuer = `http://127.0.0.1:${server.address().port}`;

  return { issuer, provider };
}
