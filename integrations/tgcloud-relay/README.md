# mwai Telegram Relay (Telegram Serverless / `tgcloud`)

Позволяет подключить **одного Telegram-бота сразу к нескольким устройствам `mwai`** без гонки `getUpdates` и без собственного VPS/белого IP.

> **Важно:** без `tgcloud` приложение продолжает полностью работать напрямую через `getUpdates` (отлично подходит для одного устройства). Relay нужен именно для того, чтобы 2+ устройства гарантированно видели **все** события бота независимо друг от друга.

## Что понадобится кроме токена бота
1. **CLI-токен Serverless** из `@BotFather` (`app<id>:<secret>`).
2. **Секретный ключ `MWAI_RELAY_SECRET`** — можно сгенерировать прямо в `mwai` кнопкой **«Создать»** в **Настройки → Watch и Telegram → Relay / tgcloud**.
3. **URL эндпоинта `events`** после деплоя (например, `https://<app>.tgcloud.ai/api/events`).
4. **Ваш Telegram Chat ID / User ID** (как и раньше — чужие `/start` будут видны в логе отдельной категорией `Чужой /start`).

## Шаг 0. Если нет Node.js / `npm`
Официальный CLI `@tgcloud/cli` распространяется через npm, поэтому если `npm` ещё не установлен:
- **Windows:** `winget install OpenJS.NodeJS.LTS`
- **macOS:** `brew install node`
- **Linux (Ubuntu/Debian):** `sudo apt install -y nodejs npm`
- Либо скачайте LTS-установщик с https://nodejs.org

После установки откройте новый терминал.

## Шаг 1. Включите Serverless в `@BotFather`
Откройте вашего бота в `@BotFather` → **Serverless** → **CLI Access** → **Access Token** и скопируйте токен вида `app<id>:<secret>`.

## Шаг 2. Установите `@tgcloud/cli` и войдите
```bash
npm install -g @tgcloud/cli
tgcloud login
```
(при запросе вставьте CLI-токен из `@BotFather`).

## Шаг 3. Задайте секрет и задеплойте шаблон
```bash
cd integrations/tgcloud-relay
tgcloud secret set MWAI_RELAY_SECRET=<ваш-секрет-из-mwai>
tgcloud push
```

## Шаг 4. Подключите все устройства `mwai`
Скопируйте полученный URL `https://<app>.tgcloud.ai/api/events` и тот же `MWAI_RELAY_SECRET` в **Настройки → Watch и Telegram → Режим получения: Relay / tgcloud** на каждом устройстве (секрет хранится локально и не попадает в синхронизацию настроек).
