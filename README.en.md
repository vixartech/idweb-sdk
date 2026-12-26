# Vixar ID JavaScript SDK

An OpenID Connect client for browser and server applications. Use it with any framework or directly with JavaScript and TypeScript.

## Get started

- [Sign in with a browser app](docs/en/integration.md#browser-button-and-callback)
- [Use the framework-independent core](docs/en/integration.md)
- [Configure a client in Vixar ID](https://cc.vixar.cc/zYjbW)

See the [integration guide](docs/en/integration.md) for version 1.0.0 requirements and examples.

## Development checks

Node.js 20.19+ and pnpm

```sh
pnpm install --frozen-lockfile
make ts/check ts/test/unit ts/audit
```

Licensed under [Apache-2.0](LICENSE).
