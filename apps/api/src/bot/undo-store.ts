import { randomBytes } from "node:crypto";
import { InlineKeyboard } from "grammy";
import type { applyParseBatch } from "../services/apply-parse.js";

type SavedBatch = ReturnType<typeof applyParseBatch>;

/** Short-lived undo batches for multi-tx screenshots (callback_data is tiny). */
const undoBatches = new Map<string, { ids: string[]; expiresAt: number }>();

function registerUndoBatch(ids: string[]): string {
  const key = randomBytes(6).toString("hex");
  undoBatches.set(key, {
    ids,
    expiresAt: Date.now() + 24 * 60 * 60 * 1000,
  });
  // Opportunistic cleanup
  if (undoBatches.size > 200) {
    const now = Date.now();
    for (const [k, v] of undoBatches) {
      if (v.expiresAt < now) undoBatches.delete(k);
    }
  }
  return key;
}

export function consumeUndoBatch(key: string): string[] | null {
  const entry = undoBatches.get(key);
  if (!entry) return null;
  undoBatches.delete(key);
  if (entry.expiresAt < Date.now()) return null;
  return entry.ids;
}

export function buildUndoKeyboard(
  transactionsToUndo: SavedBatch["transactions"],
) {
  const kb = new InlineKeyboard();
  if (transactionsToUndo.length === 1) {
    kb.text("Отменить", `undo:${transactionsToUndo[0]!.id}`);
    return kb;
  }

  const key = registerUndoBatch(transactionsToUndo.map((t) => t.id));
  kb.text("Отменить все", `undobatch:${key}`);
  return kb;
}
