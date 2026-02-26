/**
 * Конвертация ответов Max API -> формат ответов Telegram Bot API
 */

import type {MaxMeResponse, MaxMessage, MaxMessageResponse, MaxUpdate, MaxUpdatesResponse,} from "../types";

/**
 * Конвертирует ответ /me Max в формат getMe Telegram
 */
export function maxMeToTgResult(maxResponse: MaxMeResponse): Record<string, unknown> {
  return {
    ok: true,
    result: {
      id: maxResponse.user_id,
      is_bot: maxResponse.is_bot ?? true,
      first_name: maxResponse.first_name ?? maxResponse.name ?? "Bot",
      username: maxResponse.username ?? "",
    },
  };
}

/**
 * Конвертирует ответ POST /messages Max в формат sendMessage Telegram
 */
export function maxMessageToTgResult(maxResponse: MaxMessageResponse): Record<string, unknown> {
  const msg = maxResponse.message;
  const ts = msg?.timestamp ?? Date.now();
  return {
    ok: true,
    result: {
      message_id: ts,
      date: Math.floor(ts / 1000),
      text: msg?.body?.text ?? "",
    },
  };
}

/**
 * Конвертирует ответ /updates Max в формат getUpdates Telegram
 */
export function maxUpdatesToTgResult(maxResponse: MaxUpdatesResponse): Record<string, unknown> {
  const updates = maxResponse.updates ?? [];
  const tgUpdates = updates.map((u: MaxUpdate, i: number) =>
    u.update_type === "message_callback"
      ? convertCallbackUpdate(u, i, maxResponse.marker)
      : {
          update_id: (maxResponse.marker ?? 0) + i,
          message: u.message ? convertMaxMessageToTg(u.message) : undefined,
        }
  );

  return {
    ok: true,
    result: tgUpdates,
  };
}

function convertCallbackUpdate(
  u: MaxUpdate,
  i: number,
  marker?: number | null
): Record<string, unknown> {
  const msg = u.message;
  const cb = u.callback as { payload?: string; callback_id?: string; user?: { user_id?: number; first_name?: string; username?: string } } | undefined;
  // При callback: message — наше (с кнопкой), recipient = пользователь.
  const chatId = msg?.recipient?.user_id ?? cb?.user?.user_id ?? msg?.sender?.user_id ?? msg?.recipient?.chat_id ?? 0;
  const payload = cb?.payload ?? (msg?.body?.text as string) ?? "";

  const msgBody = msg?.body as { mid?: string } | undefined;
  const maxMessageId = msgBody?.mid ?? String(msg?.timestamp ?? "");

  return {
    update_id: (marker ?? 0) + i,
    callback_query: {
      id: cb?.callback_id ?? String(msg?.timestamp ?? Date.now()),
      from: cb?.user
        ? {
            id: cb.user.user_id ?? 0,
            first_name: cb.user.first_name ?? "User",
            username: cb.user.username,
            is_bot: false,
          }
        : undefined,
      message: msg
        ? {
            message_id: maxMessageId ?? msg.timestamp ?? 0,
            chat: { id: chatId, type: chatId > 0 ? "private" : "group" },
            date: Math.floor((msg.timestamp ?? Date.now()) / 1000),
          }
        : undefined,
      chat_instance: String(chatId),
      data: payload,
    },
  };
}

function convertMaxMessageToTg(msg: MaxMessage): Record<string, unknown> {
  // Для входящего сообщения от пользователя: recipient = бот, sender = пользователь.
  // Для ответа нужен ID пользователя (sender), а не бота (recipient).
  const chatId =
    msg.sender?.user_id ?? msg.recipient?.user_id ?? msg.recipient?.chat_id ?? 0;
  const result: Record<string, unknown> = {
    message_id: msg.timestamp ?? 0,
    from: msg.sender
      ? {
          id: msg.sender.user_id ?? 0,
          first_name: msg.sender.first_name ?? "User",
          username: msg.sender.username,
          is_bot: false,
        }
      : undefined,
    chat: { id: chatId, type: chatId > 0 ? "private" : "group" },
    date: Math.floor((msg.timestamp ?? Date.now()) / 1000),
    text: msg.body?.text,
  };

  const msgAny = msg as Record<string, unknown>;
  if (msgAny.contact) {
    result.contact = msgAny.contact;
  } else {
    const attachments =
      (msg.body as { attachments?: unknown[] } | undefined)?.attachments ??
      (msgAny.body as { attachments?: unknown[] } | undefined)?.attachments ??
      msgAny.attachments;
    const contact = extractContactFromAttachments(
      Array.isArray(attachments) ? attachments : undefined
    );
    if (contact) {
      result.contact = contact;
      console.log("[Proxy] Извлечён контакт:", contact.phone_number, contact.first_name);
    } else if (Array.isArray(attachments) && attachments.length > 0) {
      console.log("[Proxy] Контакт не найден, attachments:", JSON.stringify(attachments).slice(0, 300));
    }
  }

  return result;
}

/**
 * Извлекает контакт из вложений Max (attachment type "contact").
 * Формат Telegram: { phone_number, first_name, last_name?, user_id? }
 */
export function extractContactFromAttachments(
  attachments?: unknown[] | null
): { phone_number: string; first_name: string; last_name?: string; user_id?: number } | null {
  if (!attachments?.length) return null;
  const arr = Array.isArray(attachments) ? attachments : [];
  const contactAtt = arr.find(
    (a): a is Record<string, unknown> =>
      (a as Record<string, unknown>)?.type === "contact"
  );
  if (!contactAtt?.payload || typeof contactAtt.payload !== "object") return null;
  const payload = contactAtt.payload as Record<string, unknown>;
  const maxInfo = payload.max_info as
    | { first_name?: string; last_name?: string; user_id?: number }
    | undefined;
  let phone = "";
  const vcf = String(payload.vcf_info ?? "");
  const telMatch = vcf.match(/TEL[^:]*:(\d[\d\s\-+()]*)/i);
  if (telMatch) phone = telMatch[1].replace(/\D/g, "");
  return {
    phone_number: phone || "+0",
    first_name: maxInfo?.first_name ?? "Contact",
    last_name: maxInfo?.last_name,
    user_id: maxInfo?.user_id,
  };
}
