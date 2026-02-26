/**
 * Конфигурация приложения из переменных окружения
 */
export const config = {
  /** Токен бота Max (для исходящих запросов к platform-api.max.ru) */
  MAX_BOT_TOKEN: process.env.MAX_BOT_TOKEN ?? "",
  /** URL, куда прокси отправляет входящие обновления (вебхук вашего TG-бота) */
  TG_BOT_WEBHOOK_URL: process.env.TG_BOT_WEBHOOK_URL ?? "",
  /** Max на вебхуке? (true = обновления приходят на /webhook/max, поллер не нужен) */
  MAX_USE_WEBHOOK: /^(1|true|yes)$/i.test(process.env.MAX_USE_WEBHOOK ?? ""),
  /** Secret при приёме на /webhook/max (Max отправляет в X-Max-Bot-Api-Secret) */
  MAX_WEBHOOK_SECRET: process.env.MAX_WEBHOOK_SECRET ?? "",
  /** Secret при отправке на TG_BOT_WEBHOOK_URL (добавляется в заголовок) */
  TG_WEBHOOK_SECRET: process.env.TG_WEBHOOK_SECRET ?? "",
  /** Публичный URL прокси (для логов). Если пусто — http://localhost:{PORT} */
  PUBLIC_URL: process.env.PUBLIC_URL ?? "",
  /** Порт сервера */
  PORT: parseInt(process.env.PORT ?? "3000", 10),
};

export function validateConfig(): void {
  if (!config.MAX_BOT_TOKEN) {
    throw new Error("MAX_BOT_TOKEN обязателен. Добавьте в .env");
  }
}
