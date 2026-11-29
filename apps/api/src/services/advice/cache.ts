import { and, eq, gte, lte, sql } from "drizzle-orm";
import { createHash } from "node:crypto";
import type { z } from "zod";
import { db } from "../../db/client.js";
import { adviceCache, transactions } from "../../db/schema.js";
import { log } from "../../log.js";

export const DEFAULT_ADVICE_CACHE_TTL_SECONDS = 6 * 60 * 60;
export const DEFAULT_ADVICE_CACHE_USER_KEY = "default";

export function getAdviceCacheTtlMs() {
  const fromEnv = Number(process.env.ADVICE_CACHE_TTL_SECONDS ?? "");
  if (Number.isFinite(fromEnv) && fromEnv > 0) {
    return Math.round(fromEnv * 1000);
  }
  return DEFAULT_ADVICE_CACHE_TTL_SECONDS * 1000;
}

export function buildAdviceCacheKey(input: {
  userKey: string;
  from: string;
  to: string;
  maxTips: number;
  dataVersion: string;
}) {
  return createHash("sha256")
    .update(
      `${input.userKey}|${input.from}|${input.to}|${input.maxTips}|${input.dataVersion}`,
    )
    .digest("hex");
}

export function buildPulseCacheKey(input: {
  userKey: string;
  from: string;
  to: string;
  dataVersion: string;
}) {
  return createHash("sha256")
    .update(
      `pulse-v2|${input.userKey}|${input.from}|${input.to}|${input.dataVersion}`,
    )
    .digest("hex");
}

export function buildAdviceDataVersion(fromIso: string, toIso: string) {
  const snapshot = db
    .select({
      txCount: sql<number>`count(*)`,
      latestCreatedAt: sql<string | null>`max(${transactions.createdAt})`,
      latestOccurredAt: sql<string | null>`max(${transactions.occurredAt})`,
      signedTotal: sql<number>`coalesce(sum(case when ${transactions.type} = 'income' then ${transactions.amount} else -${transactions.amount} end), 0)`,
      noteLengthSum: sql<number>`coalesce(sum(length(coalesce(${transactions.note}, ''))), 0)`,
      categoryLengthSum: sql<number>`coalesce(sum(length(coalesce(${transactions.categoryId}, ''))), 0)`,
    })
    .from(transactions)
    .where(
      and(
        gte(transactions.occurredAt, fromIso),
        lte(transactions.occurredAt, toIso),
      ),
    )
    .get();

  return [
    snapshot?.txCount ?? 0,
    snapshot?.signedTotal ?? 0,
    snapshot?.noteLengthSum ?? 0,
    snapshot?.categoryLengthSum ?? 0,
    snapshot?.latestCreatedAt ?? "none",
    snapshot?.latestOccurredAt ?? "none",
  ].join(":");
}

export function maybeCleanupExpiredAdviceCache(nowIso: string) {
  if (Math.random() >= 0.1) return;
  db.delete(adviceCache).where(lte(adviceCache.expiresAt, nowIso)).run();
}

export function readTypedFromCache<T>(
  key: string,
  nowIso: string,
  schema: z.ZodType<T>,
  label: string,
): T | null {
  const cached = db
    .select()
    .from(adviceCache)
    .where(eq(adviceCache.key, key))
    .get();
  if (!cached) {
    log.debug("advice", `${label} cache=miss`);
    return null;
  }

  if (cached.expiresAt <= nowIso) {
    log.debug("advice", `${label} cache=expired`);
    db.delete(adviceCache).where(eq(adviceCache.key, key)).run();
    return null;
  }

  try {
    const parsedJson = JSON.parse(cached.payload);
    const parsed = schema.safeParse(parsedJson);
    if (!parsed.success) {
      log.debug("advice", `${label} cache=invalid_payload`);
      db.delete(adviceCache).where(eq(adviceCache.key, key)).run();
      return null;
    }
    log.debug("advice", `${label} cache=hit`);
    return parsed.data;
  } catch {
    log.debug("advice", `${label} cache=invalid_json`);
    db.delete(adviceCache).where(eq(adviceCache.key, key)).run();
    return null;
  }
}

export function writeTypedToCache(input: {
  key: string;
  userKey: string;
  from: string;
  to: string;
  maxTips: number | null;
  dataVersion: string;
  payload: unknown;
  nowIso: string;
}) {
  const expiresAt = new Date(
    new Date(input.nowIso).getTime() + getAdviceCacheTtlMs(),
  ).toISOString();

  db.insert(adviceCache)
    .values({
      key: input.key,
      userKey: input.userKey,
      from: input.from,
      to: input.to,
      maxTips: input.maxTips ?? 0,
      dataVersion: input.dataVersion,
      payload: JSON.stringify(input.payload),
      createdAt: input.nowIso,
      expiresAt,
    })
    .onConflictDoUpdate({
      target: adviceCache.key,
      set: {
        userKey: input.userKey,
        from: input.from,
        to: input.to,
        maxTips: input.maxTips ?? 0,
        dataVersion: input.dataVersion,
        payload: JSON.stringify(input.payload),
        createdAt: input.nowIso,
        expiresAt,
      },
    })
    .run();
}
