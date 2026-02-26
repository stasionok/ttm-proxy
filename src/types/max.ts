/**
 * Полные типы Max API
 * Документация: https://dev.max.ru/docs-api
 */

// --- Базовые объекты ---

export interface MaxUser {
  user_id?: number;
  first_name?: string;
  last_name?: string;
  username?: string | null;
  is_bot?: boolean;
  name?: string | null; // deprecated
  description?: string | null;
  avatar_url?: string;
  full_avatar_url?: string;
}

export interface MaxRecipient {
  user_id?: number;
  chat_id?: number;
}

// --- Сообщения и обновления ---

export type MaxTextFormat = "markdown" | "html";

export interface MaxInlineKeyboardButton {
  type: "link" | "callback" | "message" | "open_app" | "request_geo_location" | "request_contact";
  text: string;
  url?: string;
  payload?: string;
}

export interface MaxInlineKeyboardPayload {
  buttons: MaxInlineKeyboardButton[][];
}

export interface MaxInlineKeyboardAttachment {
  type: "inline_keyboard";
  payload: MaxInlineKeyboardPayload;
}

export interface MaxImageAttachment {
  type: "image";
  payload: { token: string };
}

export type MaxAttachmentRequest = MaxInlineKeyboardAttachment | MaxImageAttachment;

export interface MaxMessageBody {
  text?: string | null;
  attachments?: MaxAttachmentRequest[] | null;
}

export interface MaxLinkedMessage {
  text?: string;
  message_id?: number;
}

export interface MaxMessage {
  sender?: MaxUser;
  recipient?: MaxRecipient;
  timestamp?: number;
  link?: MaxLinkedMessage | null;
  body?: MaxMessageBody | null;
  stat?: unknown;
  url?: string | null;
}

export type MaxUpdateType = "message_created" | "message_callback";

/** Payload при нажатии callback-кнопки */
export interface MaxCallbackPayload {
  payload?: string;
  callback_id?: string;
}

export interface MaxUpdate {
  update_type: MaxUpdateType;
  timestamp: number;
  message?: MaxMessage;
  user_locale?: string | null;
  /** Данные callback при message_callback */
  callback?: MaxCallbackPayload;
}

// --- Вебхук (входящий payload) ---

export interface MaxWebhookPayload {
  update_type?: MaxUpdateType;
  timestamp?: number;
  message?: MaxMessage;
  user_locale?: string | null;
}

// --- Запросы API ---

export interface MaxNewMessageBody {
  text?: string | null;
  attachments?: MaxAttachmentRequest[] | null;
  link?: unknown;
  notify?: boolean;
  format?: MaxTextFormat;
}

export interface MaxSendMessageParams {
  user_id?: number;
  chat_id?: number;
  disable_link_preview?: boolean;
  body: MaxNewMessageBody;
}

export interface MaxGetUpdatesParams {
  limit?: number;
  timeout?: number;
  marker?: number | null;
  types?: string[] | null;
}

// --- Ответы API ---

export interface MaxMeResponse {
  user_id: number;
  first_name?: string;
  last_name?: string;
  username?: string | null;
  is_bot?: boolean;
  last_activity_time: number;
  name?: string | null;
  description?: string | null;
  avatar_url?: string;
  full_avatar_url?: string;
  commands?: unknown[];
}

export interface MaxMessageResponse {
  message?: MaxMessage;
}

export interface MaxUpdatesResponse {
  updates?: MaxUpdate[];
  marker?: number | null;
}

export interface MaxSubscription {
  url: string;
  types?: string[];
}

export interface MaxSubscriptionsResponse {
  subscriptions: MaxSubscription[];
}

// --- Ошибки ---

export interface MaxApiError {
  message?: string;
  code?: number;
}
