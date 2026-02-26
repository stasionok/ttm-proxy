/**
 * TTM Proxy — прокладка между API Telegram и API Max
 *
 * Маршруты:
 * - /bot{token}/* — прокси для Telegram Bot API (getMe, sendMessage, getUpdates)
 * - /webhook/max — вебхук для получения обновлений от Max
 */

import { validateConfig, config } from "./config";
import { apiProxyHandler } from "./routes/api-proxy";
import { webhookHandler } from "./routes/webhook";
import { startMaxPoller } from "./lib/max-poller";

validateConfig();

// Max long poll + TG webhook: поллер опрашивает Max и пушит в TG
// Max webhook + TG webhook: обновления приходят на /webhook/max, поллер не нужен
if (config.TG_BOT_WEBHOOK_URL && !config.MAX_USE_WEBHOOK) {
  startMaxPoller();
}

const server = Bun.serve({
  port: config.PORT,
  idleTimeout: 60, // getUpdates long poll до 30с — держим соединение дольше
  fetch(req) {
    const url = new URL(req.url);

    if (url.pathname === "/webhook/max") {
      return webhookHandler(req);
    }

    if (url.pathname.startsWith("/bot")) {
      return apiProxyHandler(req);
    }

    return new Response(
      JSON.stringify({
        ok: false,
        description: "TTM Proxy. Use /bot{token}/... for API, /webhook/max for Max webhook.",
      }),
      {
        status: 404,
        headers: { "Content-Type": "application/json" },
      }
    );
  },
});

const baseUrl = config.PUBLIC_URL || `http://localhost:${server.port}`;
console.log(`TTM Proxy running at ${baseUrl}`);
console.log("");
console.log("  Подключение TG (long poll): base_url =", baseUrl, "→ /bot{token}/getUpdates");
console.log("  Подключение Max (webhook):  POST", `${baseUrl}/webhook/max`);
console.log("  Подключение TG (webhook):   TG_BOT_WEBHOOK_URL — сюда шлём обновления");
console.log("  Max long poll: вебхук не нужен, прокси сама опрашивает /updates");
console.log("");
console.log("Текущий конифиг подключения: ");
if (config.TG_BOT_WEBHOOK_URL) {
  console.log(
    config.MAX_USE_WEBHOOK
      ? "  TG webhook: активен (Max webhook → /webhook/max → TG Bot)"
      : "  TG webhook: активен (Max long poll → TG webhook)"
  );
} else {
  console.log(
    config.MAX_USE_WEBHOOK
      ? "  TG long poll: Max webhook → буфер → getUpdates"
      : "  TG long poll: getUpdates → Max /updates"
  );
}
