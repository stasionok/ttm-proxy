/**
 * Конвертация вебхуков Max API -> формат Update Telegram Bot API
 * Документация: https://dev.max.ru/docs-api, https://core.telegram.org/bots/api#update
 */

import type { MaxWebhookPayload, MaxUser, MaxRecipient } from "../types";
import { extractContactFromAttachments } from "./max-response-to-tg";
import type { TgUpdate, TgMessage, TgUser, TgChat } from "../types";

let updateIdCounter = Math.floor(Date.now() / 1000);

/**
 * Генерирует уникальный update_id для Telegram
 */
function nextUpdateId(): number {
  return ++updateIdCounter;
}

/**
 * Конвертирует вебхук Max в объект Update Telegram
 */
export function maxToTgUpdate(payload: MaxWebhookPayload): TgUpdate {
  const updateId = nextUpdateId();
  const message = payload.message;
  const payloadAny = payload as Record<string, unknown>;

  if (payloadAny.update_type === "message_callback") {
    const cb = payloadAny.callback as { payload?: string; callback_id?: string; user?: MaxUser } | undefined;
    const chatId =
      message?.recipient?.user_id ?? cb?.user?.user_id ?? message?.recipient?.chat_id ?? 0;
    const callbackPayload = cb?.payload ?? "";
    const msgBody = message?.body as { mid?: string } | undefined;
    const maxMessageId = msgBody?.mid ?? String(message?.timestamp ?? "");
    return {
      update_id: updateId,
      callback_query: {
        id: cb?.callback_id ?? String(message?.timestamp ?? updateId),
        from: (cb?.user ? maxUserToTgUser(cb.user) : { id: 0, first_name: "User", is_bot: false }),
        message: message
          ? ({
              message_id: maxMessageId || message.timestamp || 0,
              chat: { id: chatId, type: chatId > 0 ? "private" : "group" },
              date: Math.floor((message.timestamp ?? Date.now()) / 1000),
            } as TgMessage)
          : undefined,
        chat_instance: String(chatId),
        data: callbackPayload,
      },
    };
  }

  if (!message) {
    return { update_id: updateId };
  }

  const msgAny = message as Record<string, unknown>;
  // Для входящего сообщения от пользователя: recipient = бот, sender = пользователь.
  // chat.id для ответа — ID пользователя (sender).
  const chatForReply =
    message.sender?.user_id != null
      ? { id: message.sender.user_id, type: "private" as const }
      : maxRecipientToTgChat(message.recipient);
  const tgMessage: TgMessage & { contact?: unknown } = {
    message_id: message.timestamp ?? updateId,
    date: Math.floor((message.timestamp ?? Date.now()) / 1000),
    chat: chatForReply,
    text: message.body?.text ?? undefined,
  };

  if (message.sender) {
    tgMessage.from = maxUserToTgUser(message.sender);
  }
  const contact =
    msgAny.contact ??
    extractContactFromAttachments((message.body as { attachments?: unknown[] })?.attachments);
  if (contact) {
    tgMessage.contact = contact;
  }

  return {
    update_id: updateId,
    message: tgMessage,
  };
}

function maxUserToTgUser(u: MaxUser): TgUser {
  return {
    id: u.user_id ?? 0,
    first_name: u.first_name ?? "User",
    last_name: u.last_name,
    username: u.username ?? undefined,
    is_bot: false,
  };
}

function maxRecipientToTgChat(r?: MaxRecipient): TgChat {
  if (r?.chat_id) {
    return {
      id: r.chat_id,
      type: "group",
    };
  }
  return {
    id: r?.user_id ?? 0,
    type: "private",
  };
}
