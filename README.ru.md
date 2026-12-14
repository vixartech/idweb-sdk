# Vixar ID JavaScript SDK

Клиент OpenID Connect для браузерных и серверных приложений на JavaScript и TypeScript. Работает с любым фреймворком и без него.

## Начать работу

- [Подключить вход в браузере](docs/ru/integration.md)
- [Обработать callback и ошибки](docs/ru/integration.md#обработайте-возврат)
- [Создать OAuth-клиент в Vixar ID](https://cc.vixar.cc/B18SM)

Требования и примеры для версии 1.0.0 приведены в [инструкции](docs/ru/integration.md).

## Проверки при разработке

Node.js 20.19+ и pnpm

```sh
pnpm install --frozen-lockfile
make ts/lib/check ts/format/check ts/lint/check ts/test/unit
pnpm audit --prod
```

Лицензия: [Apache-2.0](LICENSE).
