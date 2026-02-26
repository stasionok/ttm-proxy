/**
 * Загрузка файлов в Max API
 * POST /uploads?type=image → получить URL → загрузить файл → получить token
 */

import { config } from "../config";

const MAX_API = "https://platform-api.max.ru";

/**
 * Скачивает изображение по URL, загружает в Max и возвращает token для вложения.
 */
export async function uploadImageToMax(imageUrl: string): Promise<string | null> {
  try {
    const imageRes = await fetch(imageUrl);
    if (!imageRes.ok) {
      console.warn("[Max upload] Ошибка загрузки изображения:", imageRes.status, imageUrl.slice(0, 50));
      return null;
    }

    const imageBytes = await imageRes.arrayBuffer();
    const contentType = imageRes.headers.get("content-type") || "image/jpeg";

    const initRes = await fetch(`${MAX_API}/uploads?type=image`, {
      method: "POST",
      headers: { Authorization: config.MAX_BOT_TOKEN },
    });
    if (!initRes.ok) {
      const err = await initRes.text();
      console.warn("[Max upload] Ошибка /uploads:", initRes.status, err.slice(0, 100));
      return null;
    }

    const initData = (await initRes.json()) as Record<string, unknown>;
    const uploadUrl =
      (initData.upload_url as string) ??
      (initData.url as string) ??
      ((initData as { data?: { upload_url?: string } }).data?.upload_url as string);
    if (!uploadUrl || typeof uploadUrl !== "string") {
      console.warn("[Max upload] Нет url в ответе /uploads:", JSON.stringify(initData).slice(0, 200));
      return null;
    }

    const formData = new FormData();
    const blob = new Blob([imageBytes], { type: contentType });
    formData.append("data", blob, "image.jpg");

    const uploadRes = await fetch(uploadUrl, {
      method: "POST",
      headers: { Authorization: config.MAX_BOT_TOKEN },
      body: formData,
    });
    if (!uploadRes.ok) {
      const err = await uploadRes.text();
      console.warn("[Max upload] Ошибка загрузки файла:", uploadRes.status, err.slice(0, 100));
      return null;
    }

    const uploadResult = (await uploadRes.json()) as Record<string, unknown>;

    let token: string | undefined;

    if (uploadResult.token) {
      token = uploadResult.token as string;
    } else if (uploadResult.photos && typeof uploadResult.photos === "object") {
      const photos = uploadResult.photos as Record<string, { token?: string }>;
      const first = Object.values(photos)[0];
      token = first?.token;
    } else {
      token =
        (uploadResult.image_token as string) ??
        ((uploadResult as { data?: { token?: string } }).data?.token as string);
    }

    if (!token) {
      console.warn("[Max upload] Ответ без token:", JSON.stringify(uploadResult).slice(0, 150));
      return null;
    }
    // Max требует паузу после загрузки — иначе attachment.not.ready
    await new Promise((r) => setTimeout(r, 1500));
    return token;
  } catch (err) {
    console.warn("[Max upload] Исключение:", err instanceof Error ? err.message : String(err));
    return null;
  }
}
