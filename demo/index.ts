/**
 * Demo-бот для проверки TTM Proxy
 *
 * Запуск: bun run dev (предварительно запустите прокси)
 * Переменные: PROXY_URL, BOT_TOKEN (см. .env.example)
 */

const CHECK = "✓ ";
const OPTIONS = ["Яблоко", "Банан", "Вишня"] as const;
const OPT_IDS = ["opt_0", "opt_1", "opt_2"] as const;
// Прокси скачивает изображение с этого URL и загружает в Max (без сторонних ссылок в сообщении)
const IMAGE_URL = "https://feth.ru/862-400x300.jpg";

const proxyUrl = process.env.PROXY_URL || "https://api.telegram.org";
const token = process.env.BOT_TOKEN || "placeholder";

function apiUrl(method: string): string {
  return `${proxyUrl.replace(/\/$/, "")}/bot${token}/${method}`;
}

async function api(
  method: string,
  params: Record<string, unknown> = {}
): Promise<{ ok: boolean; result?: unknown; description?: string }> {
  const url = apiUrl(method);
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  });
  const data = (await res.json()) as { ok: boolean; result?: unknown; description?: string };
  console.log("[Demo] Отправка", method, "→", data.ok ? "ok" : "ошибка:", data.description ?? "");
  if (!data.ok) {
    console.error("[Demo] Ошибка API:", method, data.description);
  }
  return data;
}

async function getUpdates(offset?: number): Promise<{ ok: boolean; result?: unknown[] }> {
  const url = apiUrl("getUpdates");
  const q = new URLSearchParams();
  if (offset !== undefined) q.set("offset", String(offset));
  q.set("timeout", "30");
  const res = await fetch(`${url}?${q}`);
  const text = await res.text();

  let data: { ok?: boolean; result?: unknown[]; description?: string };
  try {
    data = JSON.parse(text || "{}") as typeof data;
  } catch {
    const preview = text.trimStart().startsWith("<") ? `HTML ${text.length} bytes` : text.slice(0, 150);
    throw new Error(`getUpdates: ${res.status} — не JSON: ${preview}`);
  }

  if (!res.ok) {
    const msg = data?.description ?? res.statusText;
    throw new Error(`getUpdates: ${res.status} — ${msg}`);
  }

  return data as { ok: boolean; result?: unknown[] };
}

function makeKeyboard(selectedIndex: number): { inline_keyboard: { text: string; callback_data: string }[][] } {
  return {
    inline_keyboard: [
      OPTIONS.map((opt, i) => ({
        text: (i === selectedIndex ? CHECK : "") + opt,
        callback_data: OPT_IDS[i],
      })),
    ],
  };
}

async function sendPhoneRequest(chatId: number): Promise<void> {
  await api("sendMessage", {
    chat_id: chatId,
    text: "Пожалуйста, поделитесь номером телефона:",
    reply_markup: {
      keyboard: [[{ text: "📱 Отправить номер", request_contact: true }]],
      resize_keyboard: true,
      one_time_keyboard: true,
    },
  });
}

async function sendMainMessage(chatId: number): Promise<void> {
  await api("sendPhoto", {
    chat_id: chatId,
    photo: IMAGE_URL,
    caption: "Выберите вариант (нажатие переставляет галочку):",
    reply_markup: makeKeyboard(-1),
  });
}

async function handleCallback(
  callbackQuery: {
    id: string;
    from?: { id: number };
    message?: { message_id: number; chat?: { id: number } };
    data?: string;
  },
  chatId: number
): Promise<void> {
  await api("answerCallbackQuery", { callback_query_id: callbackQuery.id });

  const data = callbackQuery.data || "";
  const idx = OPT_IDS.indexOf(data as (typeof OPT_IDS)[number]);
  if (idx < 0) return;

  const msgId = callbackQuery.message?.message_id;
  if (msgId) {
    await api("editMessageReplyMarkup", {
      chat_id: chatId,
      message_id: msgId,
      reply_markup: makeKeyboard(idx),
    });
  }

  await api("sendMessage", {
    chat_id: chatId,
    text: `Вы выбрали: ${OPTIONS[idx]}`,
  });
}

async function poll(): Promise<void> {
  let offset: number | undefined;

  while (true) {
    try {
      const t0 = Date.now();
      const offsetLog = offset !== undefined ? ` offset=${offset}` : "";
      console.log("[Demo] getUpdates запрос" + offsetLog + "...");
      const { ok, result } = await getUpdates(offset);
      const elapsed = Date.now() - t0;
      if (!ok || !result?.length) {
        console.log("[Demo] getUpdates пусто, ждал", elapsed, "ms");
        continue;
      }

      console.log("[Demo] Получены обновления:", result.length, "в", new Date().toISOString(), "(жд. " + elapsed + " ms)", JSON.stringify(result, null, 2));

      for (const u of result as { update_id: number; message?: unknown; callback_query?: unknown }[]) {
        offset = (u.update_id ?? 0) + 1;

        const msg = u.message as { from?: { id: number }; chat?: { id: number }; contact?: { phone_number: string }; text?: string } | undefined;
        const cb = u.callback_query as { id: string; from?: { id: number }; message?: { message_id: number; chat?: { id: number } }; data?: string } | undefined;

        if (cb) {
          const cid = cb.message?.chat?.id ?? cb.from?.id;
          if (cid) await handleCallback(cb, cid);
          continue;
        }

        if (!msg?.chat) continue;
        const chatId = msg.chat.id;

        if (msg.contact?.phone_number) {
          await api("sendMessage", {
            chat_id: chatId,
            text: `Спасибо! Номер получен: ${msg.contact.phone_number}`,
            reply_markup: { remove_keyboard: true },
          });
          await sendMainMessage(chatId);
          continue;
        }

        if (msg.text === "/start" || msg.text?.toLowerCase() === "start") {
          console.log("[Demo] Обработка /start, chatId:", chatId);
          await sendPhoneRequest(chatId);
        } else {
          await sendMainMessage(chatId);
        }
      }
    } catch (e) {
      console.error("Poll error:", e);
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
}

async function main(): Promise<void> {
  const me = await api("getMe");
  if (!me.ok) {
    console.error("Проверьте PROXY_URL и что прокси запущен с MAX_BOT_TOKEN:", me.description);
    process.exit(1);
  }
  console.log("Бот запущен:", (me.result as { username?: string })?.username);
  console.log("Отправьте /start в чат Max-бота");
  await poll();
}

main();
