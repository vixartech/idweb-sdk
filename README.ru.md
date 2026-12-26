# Vixar ID JavaScript SDK

Клиент OpenID Connect для браузерных и серверных приложений на JavaScript и TypeScript. Работает с любым фреймворком и без него.

## Начать работу

- [Подключить вход в браузере](docs/ru/integration.md)
- [Обработать callback и ошибки](docs/ru/integration.md#обработайте-возврат)
- [Создать OAuth-клиент в Vixar ID](https://cc.vixar.cc/zYjbW)

Требования и примеры для версии 1.0.0 приведены в [инструкции](docs/ru/integration.md).

## Проверки при разработке

Node.js 20.19+ и pnpm

```sh
pnpm install --frozen-lockfile
make ts/check ts/test/unit ts/audit
```

Лицензия: [Apache-2.0](LICENSE).
