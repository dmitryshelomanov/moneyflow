import { Bot } from "grammy";
import { env } from "../env.js";
import { log } from "../log.js";
import { isTelegramAllowed } from "../telegram-acl.js";
import { recordBotChatMessage } from "../services/bot-chat-history.js";
import { registerBotHandlers } from "./handlers.js";

const html = { parse_mode: "HTML" as const };

export function createBot() {
  if (!env.TELEGRAM_BOT_TOKEN) {
    log.warn("bot", "TELEGRAM_BOT_TOKEN not set — bot disabled");
    return null;
  }

  const bot = new Bot(env.TELEGRAM_BOT_TOKEN);

  bot.use(async (ctx, next) => {
    if (ctx.chat?.type !== "private") return;
    await next();
  });

  bot.use(async (ctx, next) => {
    const id = ctx.from?.id;
    if (!id || !isTelegramAllowed(id)) {
      log.warn("bot", "rejected user", { id, username: ctx.from?.username });
      if (ctx.message) {
        await ctx.reply("Доступ закрыт.", html);
      }
      return;
    }
    await next();
  });

  bot.use(async (ctx, next) => {
    if (ctx.message && ctx.chat) {
      recordBotChatMessage({
        chatId: String(ctx.chat.id),
        messageId: ctx.message.message_id,
        kind: "other",
      });
    }
    await next();
  });

  registerBotHandlers(bot);

  return bot;
}

export async function startBot() {
  const bot = createBot();
  if (!bot) return null;
  bot.start({
    onStart: (info) => log.info("bot", `started @${info.username} (polling)`),
  });
  return bot;
}
