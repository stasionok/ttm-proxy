/**
 * Буфер обновлений для режима Max webhook + TG long poll.
 * Вебхуки от Max складываются сюда, getUpdates забирает.
 */

import type {TgUpdate} from "../types";

const buffer: TgUpdate[] = [];
let lastUpdateId = Math.floor(Date.now() / 1000);

let resolveWaiting: (() => void) | null = null;

export function pushUpdate(update: TgUpdate): void {
  lastUpdateId += 1;
  buffer.push({ ...update, update_id: lastUpdateId });
  if (resolveWaiting) {
    resolveWaiting();
    resolveWaiting = null;
  }
}

/** Ждёт появления обновлений в буфере или таймаут. Resolves сразу, если буфер не пуст. */
export function waitForUpdates(timeoutMs: number): Promise<void> {
  if (buffer.length > 0) return Promise.resolve();
  return new Promise((resolve) => {
    const t = setTimeout(() => {
      resolveWaiting = null;
      resolve();
    }, timeoutMs);
    resolveWaiting = () => {
      clearTimeout(t);
      resolve();
    };
  });
}

export function pullUpdates(offset?: number): TgUpdate[] {
  if (offset === undefined || offset <= 0) {
    const result = [...buffer];
    buffer.length = 0;
    return result;
  }
  const idx = buffer.findIndex((u) => u.update_id >= offset);
  if (idx < 0) {
    buffer.length = 0;
    return [];
  }
  return buffer.splice(idx);
}

export function getLastUpdateId(): number {
  return buffer.length > 0 ? buffer[buffer.length - 1].update_id : lastUpdateId;
}

/** Обновить lastUpdateId при присвоении update_id из Max (long poll) */
export function advanceLastUpdateId(maxAssignedId: number): void {
  if (maxAssignedId > lastUpdateId) lastUpdateId = maxAssignedId;
}
