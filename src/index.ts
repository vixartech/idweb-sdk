import { None } from 'oauth4webapi';
import { discoverClient, type Client as OidcClient, type ClientOptions } from './core.js';

export type { ClientOptions, LoginResult, LoginStart, LoginTransaction, RefreshResult } from './core.js';
export type Client = OidcClient;

/** Discover the trusted issuer using a public OAuth client. */
export const Client = {
  discover(options: ClientOptions): Promise<OidcClient> {
    return discoverClient(options, None());
  },
};
