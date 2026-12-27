import type { Client, LoginResult, LoginTransaction } from './index.js';

const prefix = 'vixar-id-login:';
const lifetime = 10 * 60 * 1000;

/** Start a browser login and bind its short-lived transaction to this tab. */
export async function beginLogin(
  client: Client,
  storage: Storage = sessionStorage,
): Promise<string> {
  const { url, transaction } = await client.start();

  storage.setItem(
    prefix + transaction.state,
    JSON.stringify({ transaction, expiresAt: Date.now() + lifetime }),
  );

  return url;
}

/** Consume this tab's transaction once and validate the callback. */
export async function finishLogin(
  client: Client,
  callback: string,
  storage: Storage = sessionStorage,
): Promise<LoginResult> {
  const url = new URL(callback);
  const values = url.searchParams.getAll('state');
  const state = values[0];
  if (values.length !== 1 || state === undefined || !/^[A-Za-z0-9_-]{43}$/.test(state)) {
    throw new Error('Invalid login state');
  }

  const key = prefix + state;
  const raw = storage.getItem(key);
  storage.removeItem(key);
  if (!raw) throw new Error('Login transaction not found');

  let saved: unknown;
  try {
    saved = JSON.parse(raw);
  } catch {
    throw new Error('Invalid login transaction');
  }

  const now = Date.now();
  if (
    !isSavedTransaction(saved) ||
    saved.transaction.state !== state ||
    saved.expiresAt <= now ||
    saved.expiresAt > now + lifetime
  ) {
    throw new Error('Invalid or expired login transaction');
  }

  return client.complete(callback, saved.transaction);
}

function isSavedTransaction(
  value: unknown,
): value is { transaction: LoginTransaction; expiresAt: number } {
  if (!value || typeof value !== 'object') return false;
  const record = value as Record<string, unknown>;
  if (
    typeof record.expiresAt !== 'number' ||
    !Number.isFinite(record.expiresAt) ||
    !record.transaction ||
    typeof record.transaction !== 'object'
  )
    return false;

  const transaction = record.transaction as Record<string, unknown>;
  return (
    typeof transaction.state === 'string' &&
    typeof transaction.nonce === 'string' &&
    typeof transaction.codeVerifier === 'string'
  );
}
