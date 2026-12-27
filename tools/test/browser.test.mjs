import assert from 'node:assert/strict';
import { test } from 'node:test';
import { beginLogin, finishLogin } from '../../dist/browser.js';
import { Client } from '../../dist/index.js';
import { startIssuer } from './issuer.mjs';

test('browser helper consumes a tab-bound transaction exactly once', async (t) => {
  const { issuer, provider } = await startIssuer(t);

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
  const transaction = JSON.parse(values.get(`vixar-id-login:${state}`)).transaction;
  provider.nonce = transaction.nonce;
  provider.challenge = authorize.searchParams.get('code_challenge');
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
