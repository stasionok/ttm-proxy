/**
 * Прокси-маршрут: принимает запросы в формате Telegram Bot API,
 * конвертирует и перенаправляет в Max API
 */

import { parseTgPath, tgToMaxRequest } from "../converters/tg-to-max";
import type { MaxRequest } from "../converters/tg-to-max";
import type { TgMethodParams } from "../types";
import {
  maxMeToTgResult,
  maxMessageToTgResult,
  maxUpdatesToTgResult,
} from "../converters/max-response-to-tg";
import { config } from "../config";
import { pullUpdates, getLastUpdateId, advanceLastUpdateId, waitForUpdates } from "../lib/update-buffer";
import { uploadImageToMax } from "../lib/max-upload";
import type { MaxMeResponse, MaxMessageResponse } from "../types";

export class ResponseException extends Error {
  constructor(
    public readonly status: number,
    public readonly description?: string,
    public readonly result?: unknown
  ) {
    super(description ?? "");
    this.name = "ResponseException";
  }
}

export class ApiProxyHandler {
  private req!: Request;
  private url!: URL;
  private parsed: { token: string; method: string } | null = null;
  private params: Record<string, unknown> = {};
  private method = "";
  private maxRequest: MaxRequest | null = null;
  private maxResponse: MaxMeResponse | null = null;
  private tgResult: Record<string, unknown> = {};
  private t0 = 0;

  /**
   * Основной пайплайн: parse → loadParams → prepare → execute → transformAnswer → send
   */
  async handle(req: Request): Promise<Response> {
    this.req = req;
    this.url = new URL(req.url);
    this.maxRequest = null;
    this.maxResponse = null;
    this.tgResult = {};

    await this.parse();
    await this.loadParams();
    this.checkEarlyReturn();
    await this.prepare();
    await this.execute();
    this.transformAnswer();
    return this.send();
  }

  private async parse(): Promise<void> {
    this.parsed = parseTgPath(this.url.pathname);
    if (!this.parsed) throw new ResponseException(400, "Invalid path");
    this.method = this.parsed.method.toLowerCase();
  }

  private async loadParams(): Promise<void> {
    this.params = {};
    if (this.req.method === "GET") {
      this.url.searchParams.forEach((v, k) => {
        try {
          this.params[k] = JSON.parse(v);
        } catch {
          this.params[k] = v;
        }
      });
    } else if (this.req.method === "POST") {
      const ct = this.req.headers.get("content-type") ?? "";
      if (ct.includes("application/json")) {
        this.params = (await this.req.json()) as Record<string, unknown>;
      } else if (ct.includes("application/x-www-form-urlencoded")) {
        const text = await this.req.text();
        const sp = new URLSearchParams(text);
        sp.forEach((v, k) => {
          try {
            this.params[k] = JSON.parse(v);
          } catch {
            this.params[k] = v;
          }
        });
      }
    }
  }

  private checkEarlyReturn(): void {
    if (this.method === "answercallbackquery") {
      throw new ResponseException(200);
    }
  }

  private async prepare(): Promise<void> {
    let sendPhotoOptions: { imageToken?: string } | undefined;

    if (this.method === "sendphoto") {
      const photo = this.params.photo as string;
      if (photo?.startsWith("http")) {
        const imageToken = await uploadImageToMax(photo);
        if (!imageToken) {
          console.warn("[Proxy] Не удалось загрузить изображение в Max:", photo.slice(0, 60));
        }
        sendPhotoOptions = { imageToken: imageToken ?? undefined };
      }
    }

    this.maxRequest = tgToMaxRequest(
      this.parsed!.method,
      this.params as TgMethodParams,
      config.MAX_BOT_TOKEN,
      sendPhotoOptions
    );

    if (this.method === "editmessagereplymarkup" && this.maxRequest?.body) {
      await this.mergeEditMessageAttachments();
    }

    if (!this.maxRequest && !this.isBufferPath()) {
      throw new ResponseException(400, `Method ${this.parsed!.method} is not supported by proxy`);
    }
  }

  private async mergeEditMessageAttachments(): Promise<void> {
    const messageId = this.params.message_id;
    if (messageId == null) return;

    const getRes = await fetch(
      `https://platform-api.max.ru/messages?message_ids=${encodeURIComponent(String(messageId))}`,
      { headers: { Authorization: config.MAX_BOT_TOKEN } }
    );
    if (!getRes.ok) {
      console.warn("[Proxy] editMessageReplyMarkup: не удалось получить сообщение");
      return;
    }

    const getData = (await getRes.json()) as {
      messages?: { body?: { text?: string; attachments?: unknown[] }; attachments?: unknown[] }[];
    };
    const msg = getData.messages?.[0];
    const existing = (msg?.body?.attachments ?? msg?.attachments ?? []) as { type?: string }[];
    const newKb = (this.maxRequest!.body as { attachments?: unknown[] })?.attachments?.[0];
    const keep = existing.filter((a) => a.type !== "inline_keyboard");
    const merged = newKb ? [...keep, newKb] : keep;

    this.maxRequest = {
      ...this.maxRequest!,
      body: {
        ...(this.maxRequest!.body as object),
        text: msg?.body?.text ?? (this.maxRequest!.body as { text?: string }).text,
        attachments: merged.length > 0 ? merged : undefined,
      },
    };
  }

  private isBufferPath(): boolean {
    return config.MAX_USE_WEBHOOK && this.method === "getupdates";
  }

  private async execute(): Promise<void> {
    if (this.isBufferPath()) {
      await this.executeBuffer();
      return;
    }
    await this.executeMax();
  }

  private async executeBuffer(): Promise<void> {
    const offset = (this.params.offset as number) ?? 0;
    const timeoutSec = (this.params as { timeout?: number }).timeout ?? 30;
    const limit = (this.params.limit as number) ?? 100;

    this.t0 = Date.now();
    console.log("[Proxy] getUpdates (буфер), offset=" + offset + " timeout=" + timeoutSec + "s,", new Date().toISOString());

    await waitForUpdates(timeoutSec * 1000);

    const buffered = pullUpdates(offset > 0 ? offset : undefined);
    const filtered = offset > 0 ? buffered.filter((u) => (u as { update_id: number }).update_id >= offset) : buffered;
    const result = filtered.slice(0, limit);

    const elapsed = Date.now() - this.t0;
    if (result.length > 0) {
      const hasContact = result.some((u) => (u as { message?: { contact?: unknown } }).message?.contact != null);
      const hasCallback = result.some((u) => (u as { callback_query?: unknown }).callback_query != null);
      console.log("[Proxy] getUpdates (буфер) ответ за", elapsed, "ms, обновлений:", result.length, "contact:", hasContact, "callback:", hasCallback);
    } else {
      console.log("[Proxy] getUpdates (буфер) ответ за", elapsed, "ms, пусто");
    }

    this.tgResult = { ok: true, result };
  }

  private async executeMax(): Promise<void> {
    const mr = this.maxRequest!;
    const opts: RequestInit = { method: mr.method, headers: mr.headers };
    if (mr.body && mr.method !== "GET") opts.body = JSON.stringify(mr.body);

    this.t0 = Date.now();
    if (this.method === "getupdates") {
      console.log("[Proxy] getUpdates long poll, offset=" + (this.params.offset ?? 0) + " timeout=" + (this.params.timeout ?? 30) + ",", new Date().toISOString());
    }
    if (this.method === "sendmessage" || this.method === "sendphoto") {
      console.log("[Proxy] Отправка в Max:", new Date().toISOString(), this.parsed!.method, mr.url);
    }

    const res = await fetch(mr.url, opts);
    const data = (await res.json()) as MaxMeResponse;
    const elapsed = Date.now() - this.t0;

    if (this.method === "getupdates") {
      const upd = (data as { updates?: unknown[] }).updates ?? [];
      console.log("[Proxy] getUpdates ответ за", elapsed, "ms, обновлений от Max:", upd.length);
    }
    if (this.method === "sendmessage" || this.method === "sendphoto") {
      console.log("[Proxy] Max ответ за", elapsed, "ms, status:", res.status);
    }

    if (!res.ok) {
      const desc = (data as { message?: string }).message ?? "Max API error";
      if ((data as { code?: string }).code) {
        console.warn("[Proxy] Max API error:", (data as { code?: string }).code, desc);
      }
      throw new ResponseException(res.status, desc);
    }

    this.maxResponse = data;
  }

  private transformAnswer(): void {
    if (Object.keys(this.tgResult).length > 0) return; // уже задан (buffer, earlyReturn)

    const data = this.maxResponse!;

    switch (this.method) {
      case "getme":
        this.tgResult = maxMeToTgResult(data);
        break;
      case "getupdates": {
        const rawUpdates = (data as { updates?: unknown[] }).updates ?? [];
        if (rawUpdates.length > 0) {
          console.log("[Proxy] Получены обновления от Max:", rawUpdates.length, JSON.stringify(rawUpdates, null, 2));
        }
        const fromMax = maxUpdatesToTgResult(data as Parameters<typeof maxUpdatesToTgResult>[0]);
        const maxUpdates = (fromMax.result as Array<{ update_id: number }>) ?? [];
        const offset = (this.params.offset as number) ?? 0;
        const limit = (this.params.limit as number) ?? 100;
        const buffered = pullUpdates(offset > 0 ? offset : undefined);
        const maxBufferedId = buffered.length ? Math.max(...buffered.map((u) => (u as { update_id: number }).update_id)) : 0;
        const baseId = Math.max(getLastUpdateId(), maxBufferedId);
        for (let i = 0; i < maxUpdates.length; i++) {
          maxUpdates[i].update_id = baseId + i + 1;
        }
        if (maxUpdates.length > 0) {
          advanceLastUpdateId(baseId + maxUpdates.length);
        }
        const merged = [...buffered, ...maxUpdates];
        const filtered = offset > 0 ? merged.filter((u) => (u as { update_id: number }).update_id >= offset) : merged;
        const result = filtered.slice(0, limit);
        if (result.length > 0) {
          const hasContact = result.some((u) => (u as { message?: { contact?: unknown } }).message?.contact != null);
          const hasCallback = result.some((u) => (u as { callback_query?: unknown }).callback_query != null);
          console.log("[Proxy] Отправка в demo:", result.length, "обновлений, contact:", hasContact, "callback:", hasCallback);
        }
        this.tgResult = { ok: true, result };
        break;
      }
      case "sendmessage":
      case "sendphoto":
      case "editmessagereplymarkup":
        this.tgResult = maxMessageToTgResult(data as MaxMessageResponse);
        break;
      default:
        this.tgResult = { ok: true, result: data };
    }
  }

  private send(): Response {
    return Response.json(this.tgResult);
  }
}

export const apiProxyHandler = async (req: Request): Promise<Response> => {
  try {
    const handler = new ApiProxyHandler();
    return await handler.handle(req);
  } catch (err) {
    if (err instanceof ResponseException) {
      const body = err.status === 200
        ? (err.result !== undefined ? { ok: true, result: err.result } : { ok: true })
        : { ok: false, description: err.description ?? "Error" };
      return Response.json(body, { status: err.status, headers: { "Content-Type": "application/json" } });
    }
    return Response.json({ ok: false, description: String(err) }, { status: 502 });
  }
};
