import type { ParseBatch } from "@moneyflow/shared";
import { env } from "../env.js";
import { isSafeTelegramFilePath } from "../telegram-file.js";

export const MAX_TELEGRAM_PHOTO_BYTES = 8 * 1024 * 1024;

export async function downloadTelegramPhoto(filePath: string): Promise<Buffer> {
  if (!isSafeTelegramFilePath(filePath)) {
    throw new Error("Unsafe telegram file path");
  }

  const url = `https://api.telegram.org/file/bot${env.TELEGRAM_BOT_TOKEN}/${filePath}`;
  let response: Response;
  try {
    response = await fetch(url, {
      signal: AbortSignal.timeout(15_000),
      redirect: "error",
    });
  } catch {
    throw new Error("Failed to download photo");
  }
  if (!response.ok || !response.body) {
    throw new Error("Failed to download photo");
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > MAX_TELEGRAM_PHOTO_BYTES) {
        throw new Error("Photo is too large");
      }
      chunks.push(value);
    }
  } catch (err) {
    await reader.cancel().catch(() => undefined);
    if (err instanceof Error && err.message === "Photo is too large") throw err;
    throw new Error("Failed to download photo");
  }

  return Buffer.concat(chunks);
}

export function inferPhotoRawText(
  caption: string | undefined,
  kind: ParseBatch["kind"],
): string {
  if (caption) return caption;
  if (kind === "list") return "[bank list screenshot]";
  if (kind === "receipt") return "[receipt photo]";
  return "[photo]";
}

export function photoFailureReply(err: unknown): string | null {
  const message = err instanceof Error ? err.message : "";
  if (message === "Photo is too large") {
    return "Фото слишком большое. Пришли снимок поменьше или напиши текстом.";
  }
  if (
    message === "Failed to download photo" ||
    message === "Unsafe telegram file path"
  ) {
    return "Не удалось скачать фото. Пришли его ещё раз или напиши текстом.";
  }
  return null;
}
