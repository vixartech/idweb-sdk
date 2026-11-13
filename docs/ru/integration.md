# Подключить вход в браузерное приложение

## Содержание

- [Создайте приложение](#создайте-приложение)
- [Установите SDK](#установите-sdk)
- [Настройте клиент](#настройте-клиент)
- [Добавьте кнопку входа](#добавьте-кнопку-входа)
- [Обработайте возврат](#обработайте-возврат)
- [Серверный JavaScript](#серверный-javascript)
- [Что остаётся приложению](#что-остаётся-приложению)

## Создайте приложение

В [кабинете Vixar ID](https://id.vixar.cc/app) создайте проект и приложение. Выберите **публичный клиент для браузера** и зарегистрируйте точный callback URL, например `http://localhost:3000/callback`. Скопируйте client ID. Серверный клиент с секретом предназначен для backend и не подходит для входа целиком в браузере.

## Установите SDK

Версия 1.0.0 готовится к выпуску и пока не опубликована. До её выхода используйте опубликованную версию `0.1.0-alpha.3`. После выпуска установите 1.0.0:

```sh
npm install @vixartech/idweb-sdk@1.0.0
```

SDK использует Web Crypto и Fetch и имеет одну runtime-зависимость, `oauth4webapi`. Для Node.js требуется версия 20.19 или новее; используйте актуальный поддерживаемый выпуск с исправлениями безопасности.

## Настройте клиент

Создайте `auth-client.ts`, подставив client ID и callback из кабинета:

```ts
import { Client } from '@vixartech/idweb-sdk';

export const createClient = () => Client.discover({
  issuer: 'https://id.vixar.cc',
  clientId: 'YOUR_PUBLIC_CLIENT_ID',
  redirectUri: 'http://localhost:3000/callback',
  scopes: ['profile', 'email'],
});
```

Для production используйте HTTPS. Точный callback, включая порт и путь, должен совпадать с настройкой в кабинете.

## Добавьте кнопку входа

```html
<button id="sign-in" type="button">Войти</button>
```

```ts
import { beginLogin } from '@vixartech/idweb-sdk/browser';
import { createClient } from './auth-client';

document.querySelector<HTMLButtonElement>('#sign-in')!.addEventListener('click', async () => {
  try {
    window.location.assign(await beginLogin(await createClient()));
  } catch {
    // Покажите ошибку и предложите повторить попытку.
  }
});
```

`beginLogin` сохраняет одноразовую попытку в `sessionStorage` этой вкладки. SDK создаёт state, nonce и PKCE challenge.

## Обработайте возврат

На странице `/callback`, до загрузки аналитики и сторонних скриптов, сохраните адрес и уберите параметры из истории. Используйте ту же конфигурацию клиента:

```ts
import { finishLogin } from '@vixartech/idweb-sdk/browser';
import { createClient } from './auth-client';

const callback = window.location.href;
window.history.replaceState(null, '', '/');
try {
  const result = await finishLogin(await createClient(), callback);
  console.log('User ID:', result.claims.sub);
} catch {
  // Покажите ошибку и предложите начать вход заново.
}
```

`finishLogin` использует попытку один раз и проверяет ответ. Для идентификации используйте `sub`, а не изменяемое имя или адрес почты. Не выводите и не отправляйте в журналы код, токены или секреты.

## Серверный JavaScript

Для серверного OAuth-клиента используйте отдельную точку импорта только на сервере:

```ts
import { discoverServer } from '@vixartech/idweb-sdk/server';

const client = await discoverServer({
  issuer: 'https://id.vixar.cc',
  clientId: 'YOUR_CLIENT_ID',
  clientSecret: process.env.VIXAR_CLIENT_SECRET!,
  redirectUri: 'https://example.com/auth/callback',
  scopes: ['profile', 'email'],
});
const { url, transaction } = await client.start();
// Сохраните transaction в серверной сессии для этого браузера
// с коротким сроком жизни. Затем перенаправьте браузер на url.
```

При возврате однократно извлеките попытку, соберите абсолютный callback URL из доверенной конфигурации и параметров запроса и вызовите `await client.complete(callbackURL, transaction)`. Создайте свою сессию с защищённой host-only HttpOnly cookie и защитой от CSRF. Не импортируйте серверный модуль в браузер.

## Что остаётся приложению

SDK не управляет сессией приложения, правами доступа или глобальным выходом. Если у приложения есть backend, предпочтителен серверный вход с защищённой HttpOnly cookie. Никогда не помещайте client secret в браузер. Для серверного JavaScript доступен импорт `@vixartech/idweb-sdk/server`; подробности и требования к хранению одноразовой попытки есть в [английской инструкции](../en/integration.md).

Новые подключения Vixar ID не получают refresh token. Если другой провайдер его выдаёт, приложение должно последовательно обновлять токены, надёжно хранить новые значения и передавать в `refresh` исходные проверенные claims.
