import {
  FinancePulseVerdictSchema,
  SavingsAdviceTipSchema,
  type FinancePulseResponse,
  type FinancePulseVerdict,
  type SavingsAdviceImpact,
  type SavingsAdviceResponse,
} from "@moneyflow/shared";
import { z } from "zod";
import { log } from "../../log.js";
import { createJsonCompletion, getAiModel, getClient } from "./client.js";
import { extractJson } from "./json.js";
import {
  ADVICE_DISCLAIMER,
  PULSE_DISCLAIMER,
  buildAdviceSystemPrompt,
  buildPulseSystemPrompt,
} from "./prompts.js";

const AdviceModelSchema = z.object({
  tips: z.array(SavingsAdviceTipSchema).max(10),
  disclaimer: z.string().min(1).optional(),
});
const AdviceRawTipSchema = SavingsAdviceTipSchema.extend({
  factIds: z.array(z.string().min(1)).min(1).max(3),
});
const AdviceRawModelSchema = z.object({
  tips: z.array(AdviceRawTipSchema).max(10),
  disclaimer: z.string().min(1).optional(),
});

export type SavingsAdviceInput = {
  from: string;
  to: string;
  currency: string;
  maxTips: number;
  periodIncome: number;
  periodExpense: number;
  balance: number;
  previousIncome: number;
  previousExpense: number;
  topCategories: Array<{
    categoryName: string;
    total: number;
    sharePct: number;
  }>;
  recurringSpends: Array<{
    key: string;
    total: number;
    count: number;
    avgAmount: number;
  }>;
  categoryGrowth: Array<{
    categoryName: string;
    total: number;
    previousTotal: number;
    delta: number;
    deltaPct: number | null;
  }>;
  largeExpenses: Array<{
    occurredAt: string;
    note: string;
    categoryName: string;
    amount: number;
  }>;
  notePatterns: Array<{
    label: string;
    total: number;
    count: number;
  }>;
  recentExpenses: Array<{
    occurredAt: string;
    note: string;
    categoryName: string;
    amount: number;
  }>;
  preparedFacts: string[];
  dailyAverageExpense: number;
  peakSpendHour: number | null;
  peakSpendWeekday: number | null;
};

function impactRank(value: SavingsAdviceImpact) {
  if (value === "high") return 3;
  if (value === "medium") return 2;
  return 1;
}

function formatMajor(amountMinor: number, currency: string) {
  return new Intl.NumberFormat("ru-RU", {
    style: "currency",
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amountMinor / 100);
}

function extractMoneyTokens(text: string): string[] {
  const matches = text.match(/\d[\d\s]*,\d{2}\s*₽/g);
  if (!matches) return [];
  return matches.map((token) => token.replace(/\s+/g, " ").trim());
}

function parseRubTokenToMinor(token: string): number | null {
  const cleaned = token.replace(/[^\d,]/g, "").replace(/\s+/g, "");
  if (!cleaned.includes(",")) return null;
  const normalized = cleaned.replace(",", ".");
  const value = Number(normalized);
  if (!Number.isFinite(value) || value < 0) return null;
  return Math.round(value * 100);
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function buildAdviceDetailsFromFacts(facts: string[]) {
  const items = facts.map((fact) => `<li>${escapeHtml(fact)}</li>`).join("");
  return `<p>Подтверждено данными за период:</p><ul>${items}</ul>`;
}

export async function generateSavingsAdvice(
  input: SavingsAdviceInput,
): Promise<SavingsAdviceResponse> {
  const client = getClient();
  const model = getAiModel();
  const started = Date.now();

  log.debug("ai", "savings advice start", {
    model,
    period: `${input.from}..${input.to}`,
    maxTips: input.maxTips,
  });

  const preparedFacts = input.preparedFacts.map((text, index) => ({
    id: `F${index + 1}`,
    text,
  }));
  const factById = new Map(preparedFacts.map((item) => [item.id, item.text]));

  const completion = await createJsonCompletion({
    client,
    model,
    temperature: 0.2,
    messages: [
      {
        role: "system",
        content: buildAdviceSystemPrompt(input.currency, input.maxTips),
      },
      {
        role: "user",
        content: JSON.stringify({
          period: { from: input.from, to: input.to },
          metrics: {
            currency: input.currency,
            income: input.periodIncome,
            expense: input.periodExpense,
            balance: input.balance,
            previousIncome: input.previousIncome,
            previousExpense: input.previousExpense,
            dailyAverageExpense: input.dailyAverageExpense,
          },
          spendingPatterns: {
            topCategories: input.topCategories,
            peakSpendHour: input.peakSpendHour,
            peakSpendWeekday: input.peakSpendWeekday,
            recurringSpends: input.recurringSpends,
            categoryGrowth: input.categoryGrowth,
            largeExpenses: input.largeExpenses,
            notePatterns: input.notePatterns,
            recentExpenses: input.recentExpenses,
          },
          preparedFacts,
        }),
      },
    ],
  });

  const content = completion.choices[0]?.message?.content;
  if (!content) {
    throw new Error("Пустой ответ от модели");
  }

  const json = extractJson(content);
  const parsed = AdviceRawModelSchema.parse(json);
  const normalizedTips = parsed.tips.slice(0, input.maxTips).map((tip) => {
    const linkedFacts = tip.factIds
      .map((id) => factById.get(id))
      .filter((value): value is string => Boolean(value));
    if (linkedFacts.length === 0) return null;

    const allowedMoneyTokens = new Set(
      linkedFacts.flatMap((fact) => extractMoneyTokens(fact)),
    );
    const tipText = `${tip.rationale}\n${tip.detailsHtml ?? ""}`;
    const tipMoneyTokens = extractMoneyTokens(tipText);
    const hasUnverifiedMoney = tipMoneyTokens.some(
      (token) => !allowedMoneyTokens.has(token),
    );
    if (hasUnverifiedMoney) {
      log.debug("ai", "tip dropped: unverified money token", {
        title: tip.title,
        tipMoneyTokens,
        allowedMoneyTokens: [...allowedMoneyTokens],
      });
      return null;
    }

    const allowedSavingsMinor = new Set(
      [...allowedMoneyTokens]
        .map(parseRubTokenToMinor)
        .filter((value): value is number => value != null),
    );
    let estimatedSaving = tip.estimatedSaving;
    if (
      estimatedSaving != null &&
      (!allowedSavingsMinor.has(estimatedSaving) ||
        estimatedSaving > input.periodExpense)
    ) {
      estimatedSaving = null;
    }

    return {
      title: tip.title,
      rationale: tip.rationale,
      detailsHtml: buildAdviceDetailsFromFacts(linkedFacts),
      category: tip.category,
      impact: tip.impact,
      estimatedSaving,
      estimatedSavingFormatted:
        estimatedSaving == null
          ? null
          : formatMajor(estimatedSaving, input.currency),
    };
  });
  const tips = normalizedTips
    .filter(
      (tip): tip is Exclude<(typeof normalizedTips)[number], null> =>
        tip !== null,
    )
    .sort((a, b) => impactRank(b.impact) - impactRank(a.impact));
  const safeTips = AdviceModelSchema.shape.tips.parse(tips);

  const response: SavingsAdviceResponse = {
    period: { from: input.from, to: input.to },
    currency: input.currency,
    tips: safeTips,
    disclaimer: parsed.disclaimer ?? ADVICE_DISCLAIMER,
    model,
    generatedAt: new Date().toISOString(),
  };

  log.debug("ai", "savings advice ok", {
    ms: Date.now() - started,
    tips: response.tips.length,
    usage: completion.usage,
  });

  return response;
}

const PulseRawModelSchema = z.object({
  verdict: FinancePulseVerdictSchema,
  summary: z.string().min(1).max(2200),
  highlights: z.array(z.string().min(1).max(280)).max(6).optional(),
  disclaimer: z.string().min(1).optional(),
});

type FinancePulseCategoryInput = {
  categoryName: string;
  type: "expense" | "income";
  total: number;
  sharePct: number;
  previousTotal: number;
  delta: number;
  deltaPct: number | null;
};

export type FinancePulseInput = {
  from: string;
  to: string;
  currency: string;
  periodIncome: number;
  periodExpense: number;
  periodNet: number;
  balance: number;
  expenseRatioPct: number | null;
  previousIncome: number;
  previousExpense: number;
  previousNet: number;
  incomeDelta: number;
  expenseDelta: number;
  dailyAverageExpense: number;
  topExpenseCategories: FinancePulseCategoryInput[];
  topIncomeCategories: FinancePulseCategoryInput[];
  growingCategories: FinancePulseCategoryInput[];
};

export async function generateFinancePulse(
  input: FinancePulseInput,
): Promise<
  Pick<
    FinancePulseResponse,
    | "verdict"
    | "summary"
    | "highlights"
    | "disclaimer"
    | "model"
    | "generatedAt"
  >
> {
  const client = getClient();
  const model = getAiModel();
  const started = Date.now();

  log.debug("ai", "finance pulse start", {
    model,
    period: `${input.from}..${input.to}`,
    expenseCategories: input.topExpenseCategories.length,
  });

  const mapCategory = (item: FinancePulseCategoryInput) => ({
    ...item,
    totalFormatted: formatMajor(item.total, input.currency),
    previousTotalFormatted: formatMajor(item.previousTotal, input.currency),
    deltaFormatted: formatMajor(item.delta, input.currency),
  });

  const completion = await createJsonCompletion({
    client,
    model,
    temperature: 0.35,
    messages: [
      {
        role: "system",
        content: buildPulseSystemPrompt(input.currency),
      },
      {
        role: "user",
        content: JSON.stringify({
          period: { from: input.from, to: input.to },
          metrics: {
            currency: input.currency,
            income: input.periodIncome,
            expense: input.periodExpense,
            net: input.periodNet,
            balance: input.balance,
            expenseRatioPct: input.expenseRatioPct,
            previousIncome: input.previousIncome,
            previousExpense: input.previousExpense,
            previousNet: input.previousNet,
            incomeDelta: input.incomeDelta,
            expenseDelta: input.expenseDelta,
            dailyAverageExpense: input.dailyAverageExpense,
            incomeFormatted: formatMajor(input.periodIncome, input.currency),
            expenseFormatted: formatMajor(input.periodExpense, input.currency),
            netFormatted: formatMajor(input.periodNet, input.currency),
            balanceFormatted: formatMajor(input.balance, input.currency),
            previousIncomeFormatted: formatMajor(
              input.previousIncome,
              input.currency,
            ),
            previousExpenseFormatted: formatMajor(
              input.previousExpense,
              input.currency,
            ),
            incomeDeltaFormatted: formatMajor(
              input.incomeDelta,
              input.currency,
            ),
            expenseDeltaFormatted: formatMajor(
              input.expenseDelta,
              input.currency,
            ),
            dailyAverageExpenseFormatted: formatMajor(
              input.dailyAverageExpense,
              input.currency,
            ),
          },
          topExpenseCategories: input.topExpenseCategories.map(mapCategory),
          topIncomeCategories: input.topIncomeCategories.map(mapCategory),
          growingCategories: input.growingCategories.map(mapCategory),
        }),
      },
    ],
  });

  const content = completion.choices[0]?.message?.content;
  if (!content) {
    throw new Error("Пустой ответ от модели");
  }

  const json = extractJson(content);
  const parsed = PulseRawModelSchema.parse(json);
  const verdict: FinancePulseVerdict = parsed.verdict;
  const highlights = (parsed.highlights ?? [])
    .map((item) => item.trim())
    .filter(Boolean)
    .slice(0, 6);

  log.debug("ai", "finance pulse ok", {
    ms: Date.now() - started,
    verdict,
    highlights: highlights.length,
    usage: completion.usage,
  });

  return {
    verdict,
    summary: parsed.summary.trim(),
    highlights,
    disclaimer: parsed.disclaimer ?? PULSE_DISCLAIMER,
    model,
    generatedAt: new Date().toISOString(),
  };
}
