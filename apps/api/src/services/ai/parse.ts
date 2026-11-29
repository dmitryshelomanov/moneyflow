import {
  MAX_PARSE_TRANSACTIONS,
  ParseBatchSchema,
  ParseRejectSchema,
  ParseResultSchema,
  type ParseBatch,
  type ParseResult,
} from "@moneyflow/shared";
import type OpenAI from "openai";
import { ZodError } from "zod";
import { env } from "../../env.js";
import { NotATransactionError } from "../../errors.js";
import { log } from "../../log.js";
import { getSettings } from "../settings.js";
import { createJsonCompletion, getAiModel, getClient } from "./client.js";
import { UNKNOWN_MODEL_RESPONSE, extractJson } from "./json.js";
import {
  DEFAULT_IMAGE_PROMPT,
  buildCsvImportSystemPrompt,
  buildSystemPrompt,
} from "./prompts.js";

export type ParseInputOptions = {
  text?: string;
  imageBase64?: string;
  imageMime?: string;
};

export type CsvImportInput = {
  headers: string[];
  rows: Array<Record<string, string>>;
  chunkIndex: number;
  promptExtension?: string;
};

const TEXT_FALLBACK_HELP =
  "Не смог разобрать сообщение. Пришли сумму текстом или фото чека.";
const IMAGE_FALLBACK_HELP =
  "На фото не видно чека или списка трат. Пришли квитанцию, скрин банка или напиши текстом.";
const NO_TRANSACTION_MESSAGE =
  "Не вижу сумму или тип операции. Это больше похоже на случайное сообщение, чем на трату.";

function normalizeModelPayload(raw: unknown): unknown {
  if (typeof raw !== "object" || !raw || !("ok" in raw)) {
    return raw;
  }

  const { ok: _ok, ...rest } = raw as Record<string, unknown>;
  return rest;
}

function normalizeItem(raw: unknown): ParseResult {
  const obj = normalizeModelPayload(raw);

  const parsed = ParseResultSchema.safeParse(obj);
  if (!parsed.success) {
    log.debug("ai", "item schema mismatch", parsed.error.flatten());
    throw new NotATransactionError(NO_TRANSACTION_MESSAGE);
  }
  return parsed.data;
}

function deriveBatchKind(
  rawKind: unknown,
  itemsCount: number,
  fallback: ParseBatch["kind"],
): ParseBatch["kind"] {
  const kindParse = ParseBatchSchema.shape.kind.safeParse(rawKind);
  if (kindParse.success) return kindParse.data;
  if (itemsCount > 1) return "list";
  return fallback;
}

function interpretParseJson(json: unknown): ParseBatch {
  const rejected = ParseRejectSchema.safeParse(json);
  if (rejected.success) {
    throw new NotATransactionError(rejected.data.reason);
  }

  if (typeof json !== "object" || !json) {
    throw new NotATransactionError(UNKNOWN_MODEL_RESPONSE);
  }

  const record = json as Record<string, unknown>;

  // New batch shape: { ok?, kind, transactions: [...] }
  if (Array.isArray(record.transactions)) {
    const received = record.transactions.length;
    const limited = record.transactions.slice(0, MAX_PARSE_TRANSACTIONS);
    if (received > limited.length) {
      log.warn("ai", "parse batch truncated", {
        received,
        kept: limited.length,
      });
    }
    const items = limited.map(normalizeItem);
    if (items.length === 0) {
      throw new NotATransactionError(NO_TRANSACTION_MESSAGE);
    }
    const kind = deriveBatchKind(record.kind, items.length, "single");
    return ParseBatchSchema.parse({ kind, transactions: items });
  }

  // Legacy single-op shape: { type, amount, ... }
  if ("amount" in record && "type" in record) {
    const item = normalizeItem(record);
    const kind = deriveBatchKind(record.kind, 1, "single");
    return { kind, transactions: [item] };
  }

  throw new NotATransactionError(NO_TRANSACTION_MESSAGE);
}

function buildUserContent(
  opts: ParseInputOptions,
): OpenAI.Chat.Completions.ChatCompletionContentPart[] {
  const userContent: OpenAI.Chat.Completions.ChatCompletionContentPart[] = [];

  if (opts.text?.trim()) {
    userContent.push({ type: "text", text: opts.text.trim() });
  } else {
    userContent.push({
      type: "text",
      text: DEFAULT_IMAGE_PROMPT,
    });
  }

  if (opts.imageBase64) {
    const mime =
      opts.imageMime === "image/png" || opts.imageMime === "image/webp"
        ? opts.imageMime
        : "image/jpeg";
    userContent.push({
      type: "image_url",
      image_url: {
        url: `data:${mime};base64,${opts.imageBase64}`,
      },
    });
  }

  return userContent;
}

export async function parseTransactionInput(
  opts: ParseInputOptions,
): Promise<ParseBatch> {
  const client = getClient();
  const model = getAiModel();
  const userContent = buildUserContent(opts);
  const started = Date.now();

  log.debug("ai", "parse start", {
    model,
    hasText: Boolean(opts.text?.trim()),
    hasImage: Boolean(opts.imageBase64),
    textPreview: opts.text?.trim().slice(0, 120),
    imageBytes: opts.imageBase64
      ? Math.round((opts.imageBase64.length * 3) / 4)
      : 0,
  });

  const completion = await createJsonCompletion({
    client,
    model,
    temperature: 0.1,
    messages: [
      { role: "system", content: buildSystemPrompt() },
      { role: "user", content: userContent },
    ],
  });

  const content = completion.choices[0]?.message?.content;
  if (!content) throw new NotATransactionError("Пустой ответ от модели");
  const json = extractJson(content);
  const parsed = interpretParseJson(json);
  log.debug("ai", "parse ok", {
    ms: Date.now() - started,
    kind: parsed.kind,
    count: parsed.transactions.length,
    amounts: parsed.transactions.map((t) => t.amount),
    usage: completion.usage,
  });
  return parsed;
}

/** Fallback local parser when AI is unavailable (dev / offline). */
export function parseTransactionLocal(text: string): ParseBatch {
  log.debug("ai", "local fallback parse", { textPreview: text.slice(0, 120) });
  const s = getSettings();
  const lower = text.toLowerCase();
  const amountMatch = text.replace(",", ".").match(/(\d+(?:\.\d{1,2})?)/);
  if (!amountMatch) {
    throw new NotATransactionError(
      "В тексте нет суммы. Напиши, например: «кофе 350».",
    );
  }
  const amount = Number(amountMatch[1]);
  const isIncome =
    /зарплат|доход|получил|перевод мне|фриланс|аванс|income/.test(lower) ||
    /^[+]/.test(text.trim());

  let occurredAt = new Date();
  if (/вчера/.test(lower)) {
    occurredAt = new Date(Date.now() - 86400000);
  }

  const note =
    text.replace(amountMatch[0], "").trim() || (isIncome ? "Доход" : "Трата");

  return {
    kind: "single",
    transactions: [
      {
        type: isIncome ? "income" : "expense",
        amount,
        currency: s.currency,
        occurredAt: occurredAt.toISOString(),
        note,
        accountHint: null,
        accountConfidence: 0.4,
        categoryName: null,
        createCategory: {
          name: isIncome ? "Доход" : "Прочее",
          icon: isIncome ? "Wallet" : "Circle",
        },
        confidence: 0.4,
      },
    ],
  };
}

function fallbackToLocalTextParse(
  opts: ParseInputOptions,
  originalError: unknown,
) {
  if (!opts.text) return null;

  try {
    return parseTransactionLocal(opts.text);
  } catch (localErr) {
    if (localErr instanceof NotATransactionError) throw localErr;
    if (originalError instanceof ZodError) {
      throw new NotATransactionError(TEXT_FALLBACK_HELP);
    }
    throw originalError;
  }
}

export async function parseSmart(opts: ParseInputOptions): Promise<ParseBatch> {
  if (env.ROUTERAI_API_KEY) {
    try {
      return await parseTransactionInput(opts);
    } catch (err) {
      if (err instanceof NotATransactionError) throw err;
      log.error(
        "ai",
        "parse failed, falling back",
        err instanceof Error ? err.message : err,
      );

      const localParsed = fallbackToLocalTextParse(opts, err);
      if (localParsed) {
        return localParsed;
      }

      if (err instanceof ZodError) {
        throw new NotATransactionError(IMAGE_FALLBACK_HELP);
      }
      throw err;
    }
  }
  log.warn("ai", "ROUTERAI_API_KEY missing, using local parser");
  if (opts.text) return parseTransactionLocal(opts.text);
  throw new NotATransactionError(
    "Для разбора фото нужен ROUTERAI_API_KEY. Пока можешь писать текстом.",
  );
}

export async function parseCsvRowsWithAi(
  input: CsvImportInput,
): Promise<ParseBatch> {
  const client = getClient();
  const model = getAiModel();
  const started = Date.now();

  log.debug("ai", "csv import parse start", {
    model,
    chunkIndex: input.chunkIndex,
    headers: input.headers.length,
    rows: input.rows.length,
  });

  const completion = await createJsonCompletion({
    client,
    model,
    temperature: 0.1,
    messages: [
      {
        role: "system",
        content: buildCsvImportSystemPrompt(input.promptExtension),
      },
      {
        role: "user",
        content: JSON.stringify({
          chunkIndex: input.chunkIndex,
          headers: input.headers,
          rows: input.rows,
        }),
      },
    ],
  });

  const content = completion.choices[0]?.message?.content;
  if (!content) {
    throw new Error("Пустой ответ от модели при импорте CSV");
  }

  const json = extractJson(content);
  const parsed = interpretParseJson(json);
  log.debug("ai", "csv import parse ok", {
    ms: Date.now() - started,
    chunkIndex: input.chunkIndex,
    count: parsed.transactions.length,
    usage: completion.usage,
  });
  return parsed;
}
