# Vixar ID JavaScript SDK (alpha)

Framework-independent OpenID Connect authorization-code client for public OAuth
clients. This is an alpha preview; its API may change and production use requires
independent integration and security verification. It uses `oauth4webapi` for OAuth/OIDC
processing and has no other runtime dependencies. The client relies on Web
Crypto and Fetch; test each target runtime before claiming support.

The GitHub main branch contains the upcoming `0.1.0-alpha.2` API, which is not
yet published to npm. Until it is available, `@next` installs `0.1.0-alpha.1`;
see the [alpha.1 README](https://github.com/vixartech/idweb-sdk/tree/v0.1.0-alpha.1#readme)
for that API. Alpha.1 does not validate all identity-continuity requirements on
refresh, so do not use a refreshed ID token to establish identity.

Install the preview:

```sh
npm install @vixartech/idweb-sdk@next
```

Configure an exact callback URL in Vixar ID, discover the trusted issuer and
start a login:

```ts
import { Client } from '@vixartech/idweb-sdk';

const client = await Client.discover({
  issuer: 'https://YOUR-ISSUER',
  clientId: 'YOUR-CLIENT-ID',
  redirectUri: 'https://YOUR-APP/auth/callback',
  scopes: ['profile'],
});

const { url, transaction } = await client.start();
// Store transaction securely, bound to the initiating browser, with a short
// expiry. It must be consumed exactly once on callback before calling complete.
// Then redirect that browser to url.
```

After consuming the saved transaction for the same browser on the registered
callback, call `await client.complete(callbackUrl, transaction)`. It checks
state, PKCE, nonce, token claims and ID-token signature. Handle provider
errors and establish the app's own session. Do not use the ID token as an API
bearer token; protect access and refresh tokens as credentials.

The core does **not** implement transaction or session storage, logout,
an API authorization policy, framework middleware or React components. The
separate `@vixartech/idweb-sdk/browser` entry provides
`beginLogin` and `finishLogin` for tab-bound, one-use login transactions in
`sessionStorage`; it does not persist tokens. Use a server-side OIDC integration
and an HttpOnly session when an app has a backend. Do not place a confidential
client secret in browser code. Handle callback errors and remove the callback
query from browser history after processing; do not load third-party resources
on the callback page.

For a confidential server-side client, import `discoverServer` from
`@vixartech/idweb-sdk/server` and pass `clientSecret` in addition to the options
above. Store the transaction in an HttpOnly, browser-bound, short-lived session
and consume it once. The server entry never needs to be imported by the browser.

If the provider issues refresh tokens, `client.refresh(token, originalClaims)`
can exchange one. Pass the claims returned by the original successful `complete`
call, stored in trusted application session storage. Serialize concurrent
refreshes and atomically persist a rotated refresh token. When a new ID token is
present, the SDK verifies its signature and checks continuity with the original
identity. If validation fails after the provider rotates a refresh token, start a
new login; retrying the old token can fail or revoke the token family. Storage
and application-session lifetime are the integrator's responsibility.

Development: Node.js 20.19 or later, `pnpm install`, then `pnpm test`.
