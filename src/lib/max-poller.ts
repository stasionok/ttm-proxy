/**
 * Фоновый поллер Max /updates для режима Max long poll + TG webhook.
 * Периодически опрашивает Max и отправляет обновления на TG_BOT_WEBHOOK_URL.
 */

import {config} from "../config";
import {maxToTgUpdate} from "../converters/max-to-tg";
import type {MaxUpdate, TgUpdate} from "../types";

const MAX_API = "https://platform-api.max.ru";

async function pollMax(): Promise<{ updates: MaxUpdate[]; marker?: number }> {
  let url = `${MAX_API}/updates?limit=100&timeout=25&types=message_created,message_callback`;
  if (lastMarker !== undefined) url += `&marker=${lastMarker}`;
  const res = await fetch(url, {
    headers: { Authorization: config.MAX_BOT_TOKEN },
  });
  if (!res.ok) return { updates: [] };
  const data = (await res.json()) as { updates?: MaxUpdate[]; marker?: number };
  if (data.marker != null) lastMarker = data.marker;
  return { updates: data.updates ?? [], marker: data.marker };
}

const TG_SECRET_HEADER = "X-Telegram-Bot-Api-Secret-Token";

async function deliverToWebhook(update: TgUpdate): Promise<void> {
  if (!config.TG_BOT_WEBHOOK_URL) return;
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (config.TG_WEBHOOK_SECRET) {
    headers[TG_SECRET_HEADER] = config.TG_WEBHOOK_SECRET;
  }
  await fetch(config.TG_BOT_WEBHOOK_URL, {
    method: "POST",
    headers,
    body: JSON.stringify(update),
  });
}

let lastMarker: number | undefined;
let running = false;

async function pollLoop(): Promise<void> {
  if (running || !config.TG_BOT_WEBHOOK_URL) return;
  running = true;

  while (config.TG_BOT_WEBHOOK_URL) {
    try {
      const { updates } = await pollMax();
      if (updates.length > 0) {
        console.log("[Proxy] MaxPoller: получены обновления от Max:", updates.length, JSON.stringify(updates, null, 2));
      }
      for (const u of updates) {
        const tg = maxToTgUpdate(u);
        await deliverToWebhook(tg);
      }
    } catch (e) {
      console.error("[MaxPoller]", e);
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  running = false;
}

export function startMaxPoller(): void {
  if (!config.TG_BOT_WEBHOOK_URL) return;
  console.log("  Max long poll → TG webhook: активен");
  pollLoop();
}
