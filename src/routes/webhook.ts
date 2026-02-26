/**
 * Вебхук: принимает обновления от Max, конвертирует в формат Telegram
 * и отправляет на webhook URL TG-бота
 */

import {maxToTgUpdate} from "../converters/max-to-tg";
import type {MaxWebhookPayload} from "../types";
import {config} from "../config";

const MAX_SECRET_HEADER = "X-Max-Bot-Api-Secret";
const TG_SECRET_HEADER = "X-Telegram-Bot-Api-Secret-Token";

export const webhookHandler = async (req: Request): Promise<Response> => {
  if (req.method !== "POST") {
    return new Response("Method Not Allowed", { status: 405 });
  }

  if (config.MAX_WEBHOOK_SECRET) {
    const received = req.headers.get(MAX_SECRET_HEADER);
    if (received !== config.MAX_WEBHOOK_SECRET) {
      console.warn("[Proxy] /webhook/max: некорректный или отсутствующий secret", {
        received: received ?? "(отсутствует)",
        expectedLen: config.MAX_WEBHOOK_SECRET.length,
      });
      return new Response("Forbidden", { status: 403 });
    }
  }

  let payload: MaxWebhookPayload;
  try {
    payload = (await req.json()) as MaxWebhookPayload;
  } catch {
    return new Response("Invalid JSON", { status: 400 });
  }

  const t0 = Date.now();
  console.log("[Proxy] Вебхук от Max:", new Date().toISOString(), JSON.stringify(payload, null, 2));
  const tgUpdate = maxToTgUpdate(payload);

  if (config.TG_BOT_WEBHOOK_URL) {
    try {
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (config.TG_WEBHOOK_SECRET) {
        headers[TG_SECRET_HEADER] = config.TG_WEBHOOK_SECRET;
      }
      const res = await fetch(config.TG_BOT_WEBHOOK_URL, {
        method: "POST",
        headers,
        body: JSON.stringify(tgUpdate),
      });
      const elapsed = Date.now() - t0;
      console.log("[Proxy] TG webhook ответ за", elapsed, "ms, status:", res.status);
      return new Response(null, { status: res.ok ? 200 : 502 });
    } catch (err) {
      console.error("[Proxy] Failed to forward to TG webhook:", err);
      return new Response("Upstream error", { status: 502 });
    }
  }

  const { pushUpdate } = await import("../lib/update-buffer");
  pushUpdate(tgUpdate);
  return new Response(null, { status: 200 });
};
