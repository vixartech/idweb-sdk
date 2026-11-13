# Vixar ID JavaScript SDK

An OpenID Connect client for browser and server applications. Use it with any framework or directly with JavaScript and TypeScript.

## Get started

- [Sign in with a browser app](docs/en/integration.md#browser-button-and-callback)
- [Use the framework-independent core](docs/en/integration.md)
- [Configure a client in Vixar ID](https://id.vixar.cc/docs)

Version 1.0.0 is being prepared; the published npm package is currently an alpha preview. See the [integration guide](docs/en/integration.md) for its version, supported runtimes and security requirements.

## Development checks

Initialize the public Platform submodule and run the shared checks from the repository root:

```sh
git submodule update --init --recursive
pnpm install
make ts/lib/check ts/format/check ts/lint/check ts/test/unit
make ts/audit
```

Licensed under [Apache-2.0](LICENSE).
