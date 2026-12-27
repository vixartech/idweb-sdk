import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Client } from '../../dist/index.js';
import { startIssuer } from './issuer.mjs';

test('login uses PKCE, validates the signed ID token and rejects an incorrect state', async (t) => {
  const { issuer, provider } = await startIssuer(t);

  const client = await Client.discover({
    issuer,
    clientId: 'app',
    redirectUri: `${issuer}/callback`,
  });
  const start = await client.start();
  const transaction = start.transaction;
  provider.nonce = transaction.nonce;
  const authorize = new URL(start.url);
  provider.challenge = authorize.searchParams.get('code_challenge');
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
    provider.claimOverrides = claims;
    await assert.rejects(
      client.complete(`${issuer}/callback?code=code&state=${transaction.state}`, transaction),
    );
  }
  provider.claimOverrides = {};
  provider.corruptSignature = true;
  await assert.rejects(
    client.complete(`${issuer}/callback?code=code&state=${transaction.state}`, transaction),
  );
  provider.corruptSignature = false;
});

test('configuration rejects insecure non-loopback issuer and redirect', async (t) => {
  const { issuer } = await startIssuer(t);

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

test('preserves endpoint query parameters and validates the registered callback query', async (t) => {
  const { issuer, provider } = await startIssuer(t);

  provider.authorizationQuery = '?tenant=blue&hint=a%2Bb';
  const redirectUri = `${issuer}/callback?route=reader&tag=a%2Bb`;
  const client = await Client.discover({ issuer, clientId: 'app', redirectUri });
  const start = await client.start();
  const authorize = new URL(start.url);
  assert.equal(authorize.searchParams.get('tenant'), 'blue');
  assert.equal(authorize.searchParams.get('hint'), 'a+b');
  assert.equal(authorize.searchParams.get('redirect_uri'), redirectUri);
  const transaction = start.transaction;
  provider.nonce = transaction.nonce;
  provider.challenge = authorize.searchParams.get('code_challenge');
  const response = `code=code&state=${transaction.state}`;
  await assert.rejects(
    client.complete(`${issuer}/callback?route=other&tag=a%2Bb&${response}`, transaction),
  );
  await assert.rejects(client.complete(`${issuer}/callback?route=reader&${response}`, transaction));
  await assert.rejects(client.complete(`${redirectUri}&route=other&${response}`, transaction));
  assert.equal(
    (await client.complete(`${redirectUri}&${response}`, transaction)).claims.sub,
    'user',
  );

  provider.authorizationQuery = '?state=unexpected';
  const conflicting = await Client.discover({ issuer, clientId: 'app', redirectUri });
  await assert.rejects(conflicting.start());
  await assert.rejects(
    Client.discover({ issuer, clientId: 'app', redirectUri: `${issuer}/callback?code=reserved` }),
  );
});
