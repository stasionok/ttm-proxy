/**
 * Конвертация запросов Telegram Bot API -> Max API
 * Документация: https://dev.max.ru/docs-api
 */

import type {
  TgReplyMarkup,
  TgSendMessageParams,
  TgGetUpdatesParams,
  TgEditMessageReplyMarkupParams,
  TgSendPhotoParams,
  TgMethodParams,
} from "../types";
import type {MaxNewMessageBody, MaxInlineKeyboardAttachment} from "../types";

const MAX_API_BASE = "https://platform-api.max.ru";

export type TgMethod = string;
export type TgParams = TgMethodParams;

export interface MaxRequest {
  method: string;
  url: string;
  headers: Record<string, string>;
  body?: unknown;
}

export interface TgToMaxOptions {
  /** Token изображения после загрузки в Max (для sendPhoto) */
  imageToken?: string | null;
}

/**
 * Парсит путь вида /bot{token}/getMe или /bot{token}/sendMessage
 */
export function parseTgPath(pathname: string): { token: string; method: string } | null {
  const match = pathname.match(/^\/bot([^/]+)\/(.+)$/);
  if (!match) return null;
  return { token: match[1], method: match[2] };
}

/**
 * Конвертирует метод Telegram API в запрос к Max API
 */
export function tgToMaxRequest(
  method: TgMethod,
  params: TgParams,
  maxToken: string,
  options?: TgToMaxOptions
): MaxRequest | null {
  const headers: Record<string, string> = {
    Authorization: maxToken,
    "Content-Type": "application/json",
  };

  const methodLower = method.toLowerCase();

  switch (methodLower) {
    case "getme":
      return {
        method: "GET",
        url: `${MAX_API_BASE}/me`,
        headers,
      };

    case "sendmessage": {
      const p = params as TgSendMessageParams;
      const chatId = p.chat_id;
      const text = p.text;
      if (chatId === undefined || !text) return null;

      const body: MaxNewMessageBody = { text };
      if (p.parse_mode) {
        body.format = p.parse_mode === "HTML" ? "html" : "markdown";
      }
      if (p.disable_notification === true) {
        body.notify = false;
      }
      if (p.reply_markup) {
        const kb = convertReplyMarkup(p.reply_markup);
        if (kb) body.attachments = [kb];
      }

      const isPrivate = typeof chatId === "number" && chatId > 0;
      const url = isPrivate
        ? `${MAX_API_BASE}/messages?user_id=${chatId}`
        : `${MAX_API_BASE}/messages?chat_id=${chatId}`;

      return {
        method: "POST",
        url,
        headers,
        body,
      };
    }

    case "getupdates": {
      const p = params as TgGetUpdatesParams;
      const limit = p.limit ?? 100;
      const timeout = p.timeout ?? 30;
      const offset = p.offset;
      let url = `${MAX_API_BASE}/updates?limit=${limit}&timeout=${timeout}`;
      if (offset !== undefined) {
        url += `&marker=${offset}`;
      }
      url += "&types=message_created,message_callback";
      return {
        method: "GET",
        url,
        headers,
      };
    }

    case "editmessagereplymarkup": {
      const p = params as TgEditMessageReplyMarkupParams;
      const messageId = p.message_id;
      const replyMarkup = p.reply_markup;
      if (messageId === undefined) return null;

      const kb = replyMarkup
        ? convertReplyMarkup(replyMarkup)
        : null;

      const body: MaxNewMessageBody = {};
      if (kb) body.attachments = [kb];

      return {
        method: "PUT",
        url: `${MAX_API_BASE}/messages?message_id=${encodeURIComponent(String(messageId))}`,
        headers,
        body,
      };
    }

    case "answercallbackquery":
      return null;

    case "sendphoto": {
      const p = params as TgSendPhotoParams;
      const chatId = p.chat_id;
      const photo = p.photo;
      const caption = p.caption ?? "";
      const replyMarkup = p.reply_markup;
      if (chatId === undefined || !photo) return null;

      const attachments: NonNullable<MaxNewMessageBody["attachments"]> = [];
      if (options?.imageToken) {
        attachments.push({ type: "image", payload: { token: options.imageToken } });
      }
      const body: MaxNewMessageBody = {
        text: caption || "📷",
        format: caption ? "markdown" : undefined,
      };
      if (attachments.length > 0) body.attachments = attachments;
      if (replyMarkup) {
        const kb = convertReplyMarkup(replyMarkup);
        if (kb) (body.attachments ??= []).push(kb);
      }

      const isPrivate = typeof chatId === "number" && chatId > 0;
      const msgUrl = isPrivate
        ? `${MAX_API_BASE}/messages?user_id=${chatId}`
        : `${MAX_API_BASE}/messages?chat_id=${chatId}`;

      return {
        method: "POST",
        url: msgUrl,
        headers,
        body,
      };
    }

    case "setwebhook":
    case "deletewebhook":
    case "getwebhookinfo":
      return null;

    default:
      return null;
  }
}

function convertReplyMarkup(markup: TgReplyMarkup): MaxInlineKeyboardAttachment | null {
  if (!markup || typeof markup !== "object") return null;
  const m = markup as {
    inline_keyboard?: unknown[][];
    keyboard?: unknown[][];
  };

  const mapButton = (btn: Record<string, unknown>): { type: "link" | "callback" | "request_contact" | "message"; text: string; url?: string; payload?: string } => {
    const text = String(btn.text ?? "");
    if (btn.url) return { type: "link", text, url: String(btn.url) };
    if (btn.callback_data) return { type: "callback", text, payload: String(btn.callback_data) };
    if (btn.request_contact) return { type: "request_contact", text };
    return { type: "message", text };
  };

  if (m.inline_keyboard) {
    const rows = (m.inline_keyboard as unknown[][])?.map((row) =>
      row.map((btn) => mapButton(btn as Record<string, unknown>))
    );
    return { type: "inline_keyboard", payload: { buttons: rows } };
  }

  if (m.keyboard) {
    const rows = (m.keyboard as unknown[][])?.map((row) =>
      row.map((btn) => mapButton(btn as Record<string, unknown>))
    );
    return { type: "inline_keyboard", payload: { buttons: rows } };
  }

  if ((m as { remove_keyboard?: boolean }).remove_keyboard) {
    return null;
  }

  return null;
}
