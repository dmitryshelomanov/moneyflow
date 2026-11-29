import { formatMoney, type ParseBatch } from "@moneyflow/shared";
import type { Bot, Context } from "grammy";
import {
  findCategoryName,
  formatBatchReply,
  formatErrorReply,
} from "../bot-messages.js";
import { consumeRateLimit } from "../lib/rate-limit.js";
import { log } from "../log.js";
import { parseSmart } from "../services/ai.js";
import { applyParseBatch } from "../services/apply-parse.js";
import {
  hasGreeting,
  recordBotChatMessage,
  type BotChatMessageKind,
} from "../services/bot-chat-history.js";
import {
  deleteTransaction,
  getBalance,
  getSettings,
  listCategories,
} from "../services/money.js";
import { buildStartGreetingText } from "./greeting.js";
import {
  downloadTelegramPhoto,
  inferPhotoRawText,
  photoFailureReply,
} from "./photo.js";
import { buildUndoKeyboard, consumeUndoBatch } from "./undo-store.js";

const html = { parse_mode: "HTML" as const };
const BOT_AI_WINDOW_MS = 60 * 60 * 1000;
const BOT_AI_MAX_REQUESTS = 40;

type SavedBatch = ReturnType<typeof applyParseBatch>;

function logSavedTransactions(
  message: "transactions saved" | "photo saved",
  result: SavedBatch,
  userId: number | undefined,
) {
  log.info("bot", message, {
    kind: result.kind,
    count: result.transactions.length,
    ids: result.transactions.map((t) => t.id),
    balance: result.balance,
    userId,
  });
}

function allowBotAi(userId: number): boolean {
  return consumeRateLimit(
    `bot-ai:tg:${userId}`,
    BOT_AI_WINDOW_MS,
    BOT_AI_MAX_REQUESTS,
  ).allowed;
}

function chatIdOf(ctx: Context): string | null {
  if (ctx.chat?.id == null) return null;
  return String(ctx.chat.id);
}

function trackOutbound(
  ctx: Context,
  messageId: number,
  kind: BotChatMessageKind = "other",
) {
  const chatId = chatIdOf(ctx);
  if (!chatId) return;
  recordBotChatMessage({ chatId, messageId, kind });
}

async function trackedReply(
  ctx: Context,
  text: string,
  other?: Parameters<Context["reply"]>[1],
  kind: BotChatMessageKind = "other",
) {
  const msg = await ctx.reply(text, other);
  trackOutbound(ctx, msg.message_id, kind);
  return msg;
}

async function replyWithSavedBatch(
  ctx: Context,
  batch: ParseBatch,
  result: SavedBatch,
) {
  const cats = listCategories();
  const kb = buildUndoKeyboard(result.transactions);
  await trackedReply(
    ctx,
    formatBatchReply({
      batch,
      transactions: result.transactions,
      balance: result.balance,
      currency: result.settings.currency,
      findCategory: (id) => findCategoryName(cats, id),
    }),
    { ...html, reply_markup: kb },
  );
}

export function registerBotHandlers(bot: Bot) {
  bot.command("start", async (ctx) => {
    log.debug("bot", "/start", { userId: ctx.from?.id });
    const chatId = chatIdOf(ctx);
    const kind: BotChatMessageKind =
      chatId && hasGreeting(chatId) ? "other" : "greeting";
    await trackedReply(ctx, buildStartGreetingText(), html, kind);
  });

  bot.command("balance", async (ctx) => {
    const s = getSettings();
    const balance = getBalance();
    log.debug("bot", "/balance", { userId: ctx.from?.id, balance });
    await trackedReply(
      ctx,
      `Баланс: <b>${formatMoney(balance, s.currency)}</b>`,
      html,
    );
  });

  bot.command("today", async (ctx) => {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const { getSummary } = await import("../services/money.js");
    const summary = getSummary(start.toISOString());
    const s = getSettings();
    log.debug("bot", "/today", {
      userId: ctx.from?.id,
      income: summary.periodIncome,
      expense: summary.periodExpense,
    });
    await trackedReply(
      ctx,
      [
        "<b>Сегодня</b>",
        `Доход: <b>${formatMoney(summary.periodIncome, s.currency)}</b>`,
        `Расход: <b>${formatMoney(summary.periodExpense, s.currency)}</b>`,
        `Баланс: <b>${formatMoney(summary.balance, s.currency)}</b>`,
      ].join("\n"),
      html,
    );
  });

  bot.callbackQuery(/^undo:(.+)$/, async (ctx) => {
    const id = ctx.match![1];
    const ok = deleteTransaction(id);
    log.debug("bot", "undo", { transactionId: id, ok, userId: ctx.from?.id });
    await ctx.answerCallbackQuery({ text: ok ? "Отменено" : "Уже удалено" });
    if (ok) {
      const s = getSettings();
      await ctx.editMessageText(
        [
          "<b>Операция отменена</b>",
          `Баланс: <b>${formatMoney(getBalance(), s.currency)}</b>`,
        ].join("\n"),
        html,
      );
    }
  });

  bot.callbackQuery(/^undobatch:(.+)$/, async (ctx) => {
    const key = ctx.match![1];
    const ids = consumeUndoBatch(key);
    if (!ids) {
      await ctx.answerCallbackQuery({ text: "Уже удалено или устарело" });
      return;
    }
    let deleted = 0;
    for (const id of ids) {
      if (deleteTransaction(id)) deleted += 1;
    }
    log.debug("bot", "undo batch", {
      key,
      deleted,
      total: ids.length,
      userId: ctx.from?.id,
    });
    await ctx.answerCallbackQuery({
      text: deleted ? `Отменено: ${deleted}` : "Уже удалено",
    });
    const s = getSettings();
    await ctx.editMessageText(
      [
        `<b>Отменено операций: ${deleted}</b>`,
        `Баланс: <b>${formatMoney(getBalance(), s.currency)}</b>`,
      ].join("\n"),
      html,
    );
  });

  bot.on("message:text", async (ctx) => {
    const text = ctx.message.text;
    if (text.startsWith("/")) return;

    const userId = ctx.from?.id;

    if (!userId || !allowBotAi(userId)) {
      await trackedReply(ctx, "Слишком много запросов. Попробуй позже.", html);
      return;
    }

    log.info("bot", "text message", {
      userId: ctx.from?.id,
      textPreview: text.slice(0, 120),
    });
    await ctx.replyWithChatAction("typing");
    try {
      const batch = await parseSmart({ text });
      const result = applyParseBatch(batch, {
        source: "telegram",
        rawText: text,
      });
      logSavedTransactions("transactions saved", result, ctx.from?.id);
      await replyWithSavedBatch(ctx, batch, result);
    } catch (err) {
      log.error(
        "bot",
        "text parse failed",
        err instanceof Error ? err.message : err,
      );
      await trackedReply(ctx, formatErrorReply(err), html);
    }
  });

  bot.on("message:photo", async (ctx) => {
    const userId = ctx.from?.id;

    if (!userId || !allowBotAi(userId)) {
      await trackedReply(ctx, "Слишком много запросов. Попробуй позже.", html);
      return;
    }

    log.info("bot", "photo message", {
      userId,
      caption: ctx.message.caption?.slice(0, 80),
    });
    await ctx.replyWithChatAction("typing");
    const photos = ctx.message.photo;
    const best = photos[photos.length - 1];
    let buffer: Buffer | null = null;

    try {
      const file = await ctx.api.getFile(best.file_id);
      if (!file.file_path) throw new Error("Failed to download photo");
      buffer = await downloadTelegramPhoto(file.file_path);
      log.debug("bot", "photo downloaded", { bytes: buffer.length });
      const base64 = buffer.toString("base64");
      const caption = ctx.message.caption ?? undefined;

      const batch = await parseSmart({
        text: caption,
        imageBase64: base64,
        imageMime: "image/jpeg",
      });
      const rawText = inferPhotoRawText(caption, batch.kind);
      const result = applyParseBatch(batch, {
        source: "telegram",
        rawText,
      });
      logSavedTransactions("photo saved", result, ctx.from?.id);
      await replyWithSavedBatch(ctx, batch, result);
    } catch (err) {
      const safeReply = photoFailureReply(err);
      log.error(
        "bot",
        "photo parse failed",
        safeReply
          ? "photo download failed"
          : err instanceof Error
            ? err.message
            : err,
      );
      await trackedReply(ctx, safeReply ?? formatErrorReply(err), html);
    } finally {
      buffer = null;
      log.debug("bot", "photo buffer cleared");
    }
  });
}
