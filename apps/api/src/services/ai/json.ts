import { NotATransactionError } from "../../errors.js";

export const UNKNOWN_MODEL_RESPONSE = "Модель вернула непонятный ответ";

export function extractJson(text: string): unknown {
  const trimmed = text.trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    const match = trimmed.match(/\{[\s\S]*\}/);
    if (!match) throw new NotATransactionError(UNKNOWN_MODEL_RESPONSE);
    return JSON.parse(match[0]);
  }
}
