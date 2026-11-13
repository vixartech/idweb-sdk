import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { createServer } from 'node:http';
import { after, before, test } from 'node:test';
import { beginLogin, finishLogin } from '../../dist/browser.js';
import { Client } from '../../dist/index.js';
import { discoverServer } from '../../dist/server.js';

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'test', alg: 'RS256', use: 'sig' };
let issuer;
let transaction;
let challenge;
let corruptSignature = false;
let requireSecret = false;
let refreshSubject = null;
let refreshOverrides = {};
let claimOverrides = {};
let authorizationQuery = '';

function jwt(claims) {
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const payload = `${encode({ alg: 'RS256', kid: 'test' })}.${encode(claims)}`;
  const signature = sign('RSA-SHA256', Buffer.from(payload), privateKey);
  if (corruptSignature) signature[0] ^= 1;
  return `${payload}.${signature.toString('base64url')}`;
}

const server = createServer(async (request, response) => {
  response.setHeader('content-type', 'application/json');
  if (request.url === '/.well-known/openid-configuration') {
    response.end(
      JSON.stringify({
        issuer,
        authorization_endpoint: `${issuer}/authorize${authorizationQuery}`,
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
      requireSecret &&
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
        refreshSubject &&
        jwt({
          iss: issuer,
          sub: refreshSubject,
          aud: 'app',
          iat: now,
          exp: now + 300,
          ...refreshOverrides,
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
    if (actual !== challenge) {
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
          nonce: transaction.nonce,
          ...claimOverrides,
        }),
      }),
    );
  } else {
    response.writeHead(404).end();
  }
});

before(async () => {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  issuer = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

test('login uses PKCE, validates the signed ID token and rejects an incorrect state', async () => {
  const client = await Client.discover({
    issuer,
    clientId: 'app',
    redirectUri: `${issuer}/callback`,
  });
  const start = await client.start();
  transaction = start.transaction;
  const authorize = new URL(start.url);
  challenge = authorize.searchParams.get('code_challenge');
  assert.equal(authorize.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(authorize.searchParams.get('nonce'), transaction.nonce);
  await assert.rejects(client.complete(`${issuer}/callback?code=code&state=wrong`, transaction));
  await assert.rejects(
    client.complete(`${issuer}/other?code=code&state=${transaction.state}`, transaction),
  );
  await assert.rejects(
    client.complete(
      `${issuer}/callback?code=code&state=${transaction.state}&state=${transaction.state}`,
      transaction,
    ),
  );
  await assert.rejects(
    client.complete(
      `${issuer}/callback?code=code&code=other&state=${transaction.state}`,
      transaction,
    ),
  );
  await assert.rejects(
    client.complete(
      `${issuer}/callback?error=access_denied&state=${transaction.state}`,
      transaction,
    ),
  );
  await assert.rejects(
    client.complete(`${issuer}/callback?code=code&state=${transaction.state}`, {
      ...transaction,
      nonce: 'x'.repeat(43),
    }),
  );
  await assert.rejects(
    client.complete(`${issuer}/callback?code=code&state=${transaction.state}`, {
      ...transaction,
      codeVerifier: 'x'.repeat(43),
    }),
  );
  const result = await client.complete(
    `${issuer}/callback?code=code&state=${transaction.state}`,
    transaction,
  );
  assert.equal(result.claims.sub, 'user');
  assert.equal(result.tokens.access_token, 'access');
  for (const claims of [
    { aud: 'other-app' },
    { iss: 'https://other.example' },
    { exp: Math.floor(Date.now() / 1000) - 60 },
    { sub: '' },
    { azp: 'other-app' },
    { iat: Math.floor(Date.now() / 1000) + 3600 },
  ]) {
    claimOverrides = claims;
    await assert.rejects(
      client.complete(`${issuer}/callback?code=code&state=${transaction.state}`, transaction),
    );
  }
  claimOverrides = {};
  corruptSignature = true;
  await assert.rejects(
    client.complete(`${issuer}/callback?code=code&state=${transaction.state}`, transaction),
  );
  corruptSignature = false;
});

test('configuration rejects insecure non-loopback issuer and redirect', async () => {
  await assert.rejects(
    Client.discover({
      issuer: 'http://example.com',
      clientId: 'app',
      redirectUri: `${issuer}/callback`,
    }),
  );
  await assert.rejects(
    Client.discover({ issuer, clientId: 'app', redirectUri: 'http://example.com/callback' }),
  );
});

test('preserves endpoint query parameters and validates the registered callback query', async () => {
  authorizationQuery = '?tenant=blue&hint=a%2Bb';
  try {
    const redirectUri = `${issuer}/callback?route=reader&tag=a%2Bb`;
    const client = await Client.discover({ issuer, clientId: 'app', redirectUri });
    const start = await client.start();
    const authorize = new URL(start.url);
    assert.equal(authorize.searchParams.get('tenant'), 'blue');
    assert.equal(authorize.searchParams.get('hint'), 'a+b');
    assert.equal(authorize.searchParams.get('redirect_uri'), redirectUri);
    transaction = start.transaction;
    challenge = authorize.searchParams.get('code_challenge');
    const response = `code=code&state=${transaction.state}`;
    await assert.rejects(
      client.complete(`${issuer}/callback?route=other&tag=a%2Bb&${response}`, transaction),
    );
    await assert.rejects(
      client.complete(`${issuer}/callback?route=reader&${response}`, transaction),
    );
    await assert.rejects(client.complete(`${redirectUri}&route=other&${response}`, transaction));
    assert.equal(
      (await client.complete(`${redirectUri}&${response}`, transaction)).claims.sub,
      'user',
    );

    authorizationQuery = '?state=unexpected';
    const conflicting = await Client.discover({ issuer, clientId: 'app', redirectUri });
    await assert.rejects(conflicting.start());
    await assert.rejects(
      Client.discover({ issuer, clientId: 'app', redirectUri: `${issuer}/callback?code=reserved` }),
    );
  } finally {
    authorizationQuery = '';
  }
});

test('browser helper consumes a tab-bound transaction exactly once', async () => {
  const client = await Client.discover({
    issuer,
    clientId: 'app',
    redirectUri: `${issuer}/callback`,
  });
  const values = new Map();
  const storage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
  const authorize = new URL(await beginLogin(client, storage));
  const state = authorize.searchParams.get('state');
  transaction = JSON.parse(values.get(`vixar-id-login:${state}`)).transaction;
  challenge = authorize.searchParams.get('code_challenge');
  const callback = `${issuer}/callback?code=code&state=${state}`;
  assert.equal((await finishLogin(client, callback, storage)).claims.sub, 'user');
  await assert.rejects(finishLogin(client, callback, storage));

  const expiredAuthorize = new URL(await beginLogin(client, storage));
  const expiredState = expiredAuthorize.searchParams.get('state');
  const key = `vixar-id-login:${expiredState}`;
  const expired = JSON.parse(values.get(key));
  expired.expiresAt = Date.now() - 1;
  values.set(key, JSON.stringify(expired));
  await assert.rejects(
    finishLogin(client, `${issuer}/callback?code=code&state=${expiredState}`, storage),
  );
  assert.equal(values.has(key), false);

  const malformedAuthorize = new URL(await beginLogin(client, storage));
  const malformedState = malformedAuthorize.searchParams.get('state');
  const malformedKey = `vixar-id-login:${malformedState}`;
  values.set(malformedKey, '{');
  await assert.rejects(
    finishLogin(client, `${issuer}/callback?code=code&state=${malformedState}`, storage),
  );
  assert.equal(values.has(malformedKey), false);

  const deniedAuthorize = new URL(await beginLogin(client, storage));
  const deniedState = deniedAuthorize.searchParams.get('state');
  const deniedKey = `vixar-id-login:${deniedState}`;
  await assert.rejects(
    finishLogin(client, `${issuer}/callback?error=access_denied&state=${deniedState}`, storage),
  );
  assert.equal(values.has(deniedKey), false);
});

test('server entry authenticates a confidential client during code exchange', async () => {
  const client = await discoverServer({
    issuer,
    clientId: 'app',
    clientSecret: 'secret',
    redirectUri: `${issuer}/callback`,
  });
  const start = await client.start();
  transaction = start.transaction;
  challenge = new URL(start.url).searchParams.get('code_challenge');
  requireSecret = true;
  const authTime = Math.floor(Date.now() / 1000) - 60;
  claimOverrides = { auth_time: authTime };
  try {
    const result = await client.complete(
      `${issuer}/callback?code=code&state=${transaction.state}`,
      transaction,
    );
    assert.equal(result.claims.sub, 'user');
    const refreshed = await client.refresh('old', result.claims);
    assert.equal(refreshed.tokens.access_token, 'renewed');
    assert.equal(refreshed.tokens.refresh_token, 'new');
    assert.equal(refreshed.claims, undefined);
    refreshSubject = 'user';
    refreshOverrides = { nonce: transaction.nonce, auth_time: authTime };
    const verifiedRefresh = await client.refresh('old', result.claims);
    assert.equal(verifiedRefresh.tokens.access_token, 'renewed');
    assert.equal(verifiedRefresh.claims.sub, result.claims.sub);
    for (const overrides of [
      { nonce: 'other-transaction' },
      { auth_time: authTime + 1 },
      { aud: ['app', 'other-app'], azp: 'app' },
      { azp: 'app' },
      { azp: 'other-app' },
      { iss: 'https://other.example' },
      { iat: Math.floor(Date.now() / 1000) + 3600 },
    ]) {
      refreshOverrides = overrides;
      await assert.rejects(client.refresh('old', result.claims));
    }
    refreshOverrides = {};
    refreshSubject = 'other-user';
    await assert.rejects(client.refresh('old', result.claims));
    refreshSubject = 'user';
    corruptSignature = true;
    await assert.rejects(client.refresh('old', result.claims));
    corruptSignature = false;
    await assert.rejects(client.refresh('old', { ...result.claims, iss: 'https://other.example' }));
    await assert.rejects(client.refresh('old', result.claims.sub));
  } finally {
    requireSecret = false;
    refreshSubject = null;
    refreshOverrides = {};
    claimOverrides = {};
    corruptSignature = false;
  }
});
