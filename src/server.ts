import { ClientSecretBasic } from 'oauth4webapi';
import { discoverClient, type Client, type ClientOptions } from './core.js';

/** Discover the issuer using a confidential client. Only call from a trusted server. */
export function discoverServer(options: ClientOptions & { clientSecret: string }): Promise<Client> {
  if (typeof window !== 'undefined' || !options.clientSecret) {
    throw new TypeError('A confidential client requires a trusted server and client secret');
  }
  return discoverClient(options, ClientSecretBasic(options.clientSecret));
}
