import assert from 'node:assert/strict';
import { test } from 'node:test';
import { discoverServer } from '../../dist/server.js';
import { startIssuer } from './issuer.mjs';

test('server entry authenticates a confidential client during code exchange', async (t) => {
  const { issuer, provider } = await startIssuer(t);

  const client = await discoverServer({
    issuer,
    clientId: 'app',
    clientSecret: 'secret',
    redirectUri: `${issuer}/callback`,
  });
  const start = await client.start();
  const transaction = start.transaction;
  provider.nonce = transaction.nonce;
  provider.challenge = new URL(start.url).searchParams.get('code_challenge');
  provider.requireSecret = true;
  const authTime = Math.floor(Date.now() / 1000) - 60;
  provider.claimOverrides = { auth_time: authTime };
  const result = await client.complete(
    `${issuer}/callback?code=code&state=${transaction.state}`,
    transaction,
  );
  assert.equal(result.claims.sub, 'user');
  const refreshed = await client.refresh('old', result.claims);
  assert.equal(refreshed.tokens.access_token, 'renewed');
  assert.equal(refreshed.tokens.refresh_token, 'new');
  assert.equal(refreshed.claims, undefined);
  provider.refreshSubject = 'user';
  provider.refreshOverrides = { nonce: transaction.nonce, auth_time: authTime };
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
    provider.refreshOverrides = overrides;
    await assert.rejects(client.refresh('old', result.claims));
  }
  provider.refreshOverrides = {};
  provider.refreshSubject = 'other-user';
  await assert.rejects(client.refresh('old', result.claims));
  provider.refreshSubject = 'user';
  provider.corruptSignature = true;
  await assert.rejects(client.refresh('old', result.claims));
  provider.corruptSignature = false;
  await assert.rejects(client.refresh('old', { ...result.claims, iss: 'https://other.example' }));
  await assert.rejects(client.refresh('old', result.claims.sub));
});
