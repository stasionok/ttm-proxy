# TTM Proxy

Прокладка между API Telegram и API Max. Позволяет использовать код, написанный под Telegram Bot API, с ботом Max.

## Установка Bun

Проект требует [Bun](https://bun.sh) — JavaScript runtime.

**macOS и Linux:**

```bash
curl -fsSL https://bun.sh/install | bash
```

**Windows (PowerShell):**

```powershell
powershell -c "irm bun.sh/install.ps1|iex"
```

**Проверка:** `bun --version`

Подробнее: [bun.sh/docs/installation](https://bun.sh/docs/installation)

## Быстрый старт

```bash
cp .env.example .env
# Обязательно: MAX_BOT_TOKEN
bun install
bun run dev      # режим разработки с перезапуском
bun run start    # production
```

## Режимы работы

Прокладка связывает **Telegram-бот** и **бот Max**. Поддерживаются все комбинации:

| Max     | TG-бот   | Как работает |
|---------|----------|--------------|
| Webhook | Webhook  | Max → `/webhook/max` → POST на `TG_BOT_WEBHOOK_URL` |
| Webhook | Long poll| Max → буфер; `getUpdates` возвращает из буфера |
| Long poll | Webhook | Фоновый поллер опрашивает Max → POST на `TG_BOT_WEBHOOK_URL` |
| Long poll | Long poll | `getUpdates` → прокси опрашивает Max → возврат |

## Переменные окружения

Скопируйте `.env.example` в `.env` и заполните:

| Переменная | Описание |
|------------|----------|
| `MAX_BOT_TOKEN` | Токен бота Max (обязателен) |
| `PUBLIC_URL` | Публичный URL прокси (напр. `https://proxy.example.com`). Для логов; локально можно не задавать |
| `TG_BOT_WEBHOOK_URL` | URL вебхука TG-бота. Если пусто — буфер + `getUpdates` |
| `MAX_USE_WEBHOOK` | `1`/`true`/`yes` — Max шлёт обновления на `/webhook/max`, поллер не запускается. Пусто — Max по long poll |
| `MAX_WEBHOOK_SECRET` | Secret при приёме на `/webhook/max` (Max передаёт в `X-Max-Bot-Api-Secret`) |
| `TG_WEBHOOK_SECRET` | Secret при отправке на TG_BOT_WEBHOOK_URL (совпадает с `secret_token` в setWebhook) |
| `PORT` | Порт сервера (по умолчанию 3000) |

## Настройка со стороны Telegram-бота

Ваш бот должен использовать **наш URL как базовый вместо api.telegram.org**.

### API URL

Если бот поддерживает кастомный API URL (как в [telegram-bot-api](https://github.com/tdlib/telegram-bot-api)):

```
API URL: https://your-proxy-domain.com
```

Все запросы к `https://your-proxy-domain.com/bot{token}/...` идут в прокси.

### Библиотеки с base_url / api_base

**python-telegram-bot:**

```python
from telegram import Bot
from telegram.request import HTTPXRequest

bot = Bot(
    token="YOUR_TELEGRAM_BOT_TOKEN",
    base_url="https://your-proxy-domain.com",
    request=HTTPXRequest(),
)
```

**node-telegram-bot-api:**

```javascript
const TelegramBot = require('node-telegram-bot-api');
const bot = new TelegramBot(token, {
  baseApiUrl: 'https://your-proxy-domain.com',
});
```

**aiogram (Python):**

```python
from aiogram import Bot
from aiogram.client.session.aiohttp import AiohttpSession
from aiogram.client.telegram import TelegramAPIServer

bot = Bot(
    token=token,
    session=AiohttpSession(
        api=TelegramAPIServer(
            base="https://your-proxy-domain.com",
            file="https://api.telegram.org",
        )
    ),
)
```

> **Важно:** Токен Telegram не используется для вызова Max API. Прокси подставляет `MAX_BOT_TOKEN`. Можно передавать любой валидный TG-токен для совместимости с библиотеками.

### TG-бот по Webhook

Если TG-бот принимает обновления по вебхуку:

1. Укажите `TG_BOT_WEBHOOK_URL` — полный URL, например `https://your-server.com/webhook`.
2. **Max по webhook:** обновления приходят на `/webhook/max` и сразу пересылаются.
3. **Max по long poll:** прокси запускает фоновый поллер и шлёт обновления на ваш URL.

### TG-бот по Long Poll

1. Оставьте `TG_BOT_WEBHOOK_URL` пустым.
2. TG-бот вызывает `getUpdates` на прокси (через `base_url`).
3. **Max по webhook:** вебхук на `https://ваш-прокси/webhook/max` — обновления буферизуются.
4. **Max по long poll:** вебхук не нужен — прокси опрашивает Max при вызове `getUpdates`.

## Настройка со стороны Max-бота

**Max по Webhook:**
1. [MAX для партнёров](https://platform.max.ru) → Интеграция.
2. Вебхук: `https://your-proxy-domain.com/webhook/max`
3. Max поддерживает только HTTPS для вебхуков.

**Max по Long Poll:**
Вебхук в Max не настраивается. Обновления запрашиваются через `GET /updates`, когда TG-бот вызывает `getUpdates` или работает фоновый поллер (при `TG_BOT_WEBHOOK_URL`).

## Поддерживаемые методы API

| Telegram | Max | Описание |
|----------|-----|----------|
| `getMe` | `GET /me` | Информация о боте |
| `sendMessage` | `POST /messages` | Текстовое сообщение |
| `sendPhoto` | `POST /messages` | Сообщение с изображением |
| `getUpdates` | `GET /updates` | Получение обновлений (long polling) |
| `editMessageReplyMarkup` | `PUT /messages` | Редактирование клавиатуры |
| `answerCallbackQuery` | — | Подтверждение (без эквивалента в Max) |

Методы `setWebhook`, `deleteWebhook`, `getWebhookInfo` не проксируются.

## Схема работы

**Исходящие (TG → Max):** всегда через прокси `/bot{token}/*` → Max API.

**Входящие (Max → TG):**
- **Max Webhook** → `POST /webhook/max` → если задан `TG_BOT_WEBHOOK_URL`: POST туда; иначе — в буфер для `getUpdates`
- **Max Long Poll** → при вызове `getUpdates` или фоновым поллером опрашивается Max `/updates` → если `TG_BOT_WEBHOOK_URL` задан: POST; иначе — возврат в `getUpdates`

## Demo-бот

В папке `demo/` — тестовый бот для проверки прокладки. Он запрашивает телефон, показывает сообщение с картинкой и кнопками выбора. Подробнее: [demo/README.md](demo/README.md)

## Структура проекта

```
src/
├── config.ts              # Конфигурация из env
├── index.ts               # Точка входа, роутинг
├── converters/
│   ├── tg-to-max.ts       # Telegram API → Max API
│   ├── max-to-tg.ts       # Max webhook → Telegram Update
│   └── max-response-to-tg.ts  # Ответы Max → ответы Telegram
└── routes/
    ├── api-proxy.ts       # Прокси /bot{token}/*
    └── webhook.ts         # Вебхук /webhook/max
```

## Маршруты

| Путь | Описание |
|------|----------|
| `POST /webhook/max` | Вебхук для Max (принимает обновления) |
| `/bot{token}/getMe` | getMe → Max /me |
| `/bot{token}/sendMessage` | sendMessage → Max POST /messages |
| `/bot{token}/sendPhoto` | sendPhoto → Max POST /messages |
| `/bot{token}/getUpdates` | getUpdates → Max /updates |
