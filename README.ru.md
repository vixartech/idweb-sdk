# Vixar ID JavaScript SDK

Клиент OpenID Connect для браузерных и серверных приложений на JavaScript и TypeScript. Работает с любым фреймворком и без него.

## Начать работу

- [Подключить вход в браузере](docs/ru/integration.md)
- [Обработать callback и ошибки](docs/ru/integration.md#обработайте-возврат)
- [Создать OAuth-клиент в Vixar ID](https://id.vixar.cc/docs)

Версия 1.0.0 готовится к выпуску; сейчас в npm опубликована предварительная версия. Её номер, требования и ограничения описаны в [инструкции](docs/ru/integration.md).

## Проверки при разработке

Инициализируйте публичный submodule Platform и запустите общие проверки из корня репозитория:

```sh
git submodule update --init --recursive
pnpm install
make ts/lib/check ts/format/check ts/lint/check ts/test/unit
make ts/audit
```

Лицензия: [Apache-2.0](LICENSE).
