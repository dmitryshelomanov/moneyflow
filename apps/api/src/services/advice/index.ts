import {
  FinancePulseResponseSchema,
  SavingsAdviceResponseSchema,
  type FinancePulseResponse,
  type SavingsAdviceResponse,
} from "@moneyflow/shared";
import { listCategories } from "../categories.js";
import { getSettings } from "../settings.js";
import {
  getCategoryPareto,
  getSpendingHeatmap,
  getSummary,
  getTimeseries,
} from "../stats.js";
import { listTransactions } from "../transactions.js";
import { generateFinancePulse, generateSavingsAdvice } from "../ai.js";
import {
  DEFAULT_ADVICE_CACHE_USER_KEY,
  buildAdviceCacheKey,
  buildAdviceDataVersion,
  buildPulseCacheKey,
  maybeCleanupExpiredAdviceCache,
  readTypedFromCache,
  writeTypedToCache,
} from "./cache.js";
import {
  collectCategoryGrowth,
  collectLargeExpenses,
  collectNotePatterns,
  collectRecurringSpends,
  formatMajor,
  previousPeriodYmdRange,
  toIsoRange,
  toYmd,
  type LargeExpense,
} from "./facts.js";

type BuildSavingsAdviceInput = {
  from: string;
  to: string;
  maxTips: number;
  userKey?: string;
};

type BuildFinancePulseInput = {
  from: string;
  to: string;
  userKey?: string;
};

export async function buildSavingsAdvice(
  input: BuildSavingsAdviceInput,
): Promise<SavingsAdviceResponse> {
  const { fromIso, toIso } = toIsoRange(input.from, input.to);
  const previous = previousPeriodYmdRange(input.from, input.to);
  const previousRangeIso = toIsoRange(previous.from, previous.to);
  const nowIso = new Date().toISOString();
  maybeCleanupExpiredAdviceCache(nowIso);

  const dataVersion = buildAdviceDataVersion(previousRangeIso.fromIso, toIso);
  const userKey = input.userKey ?? DEFAULT_ADVICE_CACHE_USER_KEY;
  const cacheKey = buildAdviceCacheKey({
    userKey,
    from: input.from,
    to: input.to,
    maxTips: input.maxTips,
    dataVersion,
  });
  const cachedAdvice = readTypedFromCache(
    cacheKey,
    nowIso,
    SavingsAdviceResponseSchema,
    "savings",
  );
  if (cachedAdvice) return cachedAdvice;

  const [summary, previousSummary, expensePareto, expenseHeatmap, daySeries] =
    await Promise.all([
      getSummary(fromIso, toIso),
      getSummary(previousRangeIso.fromIso, previousRangeIso.toIso),
      getCategoryPareto(fromIso, toIso, "expense"),
      getSpendingHeatmap(fromIso, toIso, "expense"),
      getTimeseries(fromIso, toIso, "day"),
    ]);

  const settings = getSettings();
  const categories = listCategories();
  const categoryMap = new Map(categories.map((cat) => [cat.id, cat.name]));
  const rawExpenses = listTransactions({
    from: fromIso,
    to: toIso,
    type: "expense",
    limit: 600,
  });
  const expenses: LargeExpense[] = rawExpenses.map((tx) => ({
    occurredAt: toYmd(tx.occurredAt),
    note: tx.note?.trim() || "Без описания",
    categoryName: tx.categoryId
      ? (categoryMap.get(tx.categoryId) ?? "Без категории")
      : "Без категории",
    amount: tx.amount,
  }));
  const peakCell = expenseHeatmap.reduce((best, cell) => {
    if (!best) return cell;
    return cell.total > best.total ? cell : best;
  }, expenseHeatmap[0] ?? null);

  const totalDailyExpense = daySeries.reduce(
    (sum, point) => sum + point.expense,
    0,
  );
  const dailyAverageExpense =
    daySeries.length > 0 ? Math.round(totalDailyExpense / daySeries.length) : 0;
  const recurringSpends = collectRecurringSpends(expenses);
  const categoryGrowth = collectCategoryGrowth(summary, previousSummary);
  const largeExpenses = collectLargeExpenses(expenses, dailyAverageExpense);
  const notePatterns = collectNotePatterns(expenses);
  const recurringFacts = recurringSpends.map(
    (item) =>
      `${item.key}: ${item.count} операций, всего ${formatMajor(item.total, summary.currency)}, средний чек ${formatMajor(item.avgAmount, summary.currency)}`,
  );
  const growthFacts = categoryGrowth.map((item) => {
    const deltaText = formatMajor(item.delta, summary.currency);
    const pctText =
      item.deltaPct == null ? "новая категория" : `${item.deltaPct}%`;
    return `${item.categoryName}: рост на ${deltaText} (${pctText}) vs прошлый период`;
  });
  const largeExpenseFacts = largeExpenses.map(
    (item) =>
      `${item.occurredAt}: ${item.categoryName}, ${formatMajor(item.amount, summary.currency)}, note="${item.note}"`,
  );
  const patternFacts = notePatterns.map(
    (item) =>
      `${item.label}: ${item.count} операций на ${formatMajor(item.total, summary.currency)}`,
  );
  const preparedFacts = [
    `Расход за период: ${formatMajor(summary.periodExpense, summary.currency)}`,
    `Доход за период: ${formatMajor(summary.periodIncome, summary.currency)}`,
    `Средний расход в день: ${formatMajor(dailyAverageExpense, summary.currency)}`,
    ...recurringFacts,
    ...growthFacts,
    ...largeExpenseFacts,
    ...patternFacts,
  ].slice(0, 40);

  const advice = await generateSavingsAdvice({
    from: input.from,
    to: input.to,
    currency: summary.currency || settings.currency,
    maxTips: input.maxTips,
    periodIncome: summary.periodIncome,
    periodExpense: summary.periodExpense,
    balance: summary.balance,
    previousIncome: previousSummary.periodIncome,
    previousExpense: previousSummary.periodExpense,
    topCategories: expensePareto.slice(0, 8).map((item) => ({
      categoryName: item.categoryName,
      total: item.total,
      sharePct: item.sharePct,
    })),
    recurringSpends,
    categoryGrowth,
    largeExpenses,
    notePatterns,
    recentExpenses: expenses.slice(0, 30),
    preparedFacts,
    dailyAverageExpense,
    peakSpendHour: peakCell?.hour ?? null,
    peakSpendWeekday: peakCell?.weekday ?? null,
  });
  writeTypedToCache({
    key: cacheKey,
    userKey,
    from: input.from,
    to: input.to,
    maxTips: input.maxTips,
    dataVersion,
    payload: advice,
    nowIso,
  });
  return advice;
}

export async function buildFinancePulse(
  input: BuildFinancePulseInput,
): Promise<FinancePulseResponse> {
  const { fromIso, toIso } = toIsoRange(input.from, input.to);
  const previous = previousPeriodYmdRange(input.from, input.to);
  const previousRangeIso = toIsoRange(previous.from, previous.to);
  const nowIso = new Date().toISOString();
  maybeCleanupExpiredAdviceCache(nowIso);

  const dataVersion = buildAdviceDataVersion(previousRangeIso.fromIso, toIso);
  const userKey = input.userKey ?? DEFAULT_ADVICE_CACHE_USER_KEY;
  const cacheKey = buildPulseCacheKey({
    userKey,
    from: input.from,
    to: input.to,
    dataVersion,
  });
  const cached = readTypedFromCache(
    cacheKey,
    nowIso,
    FinancePulseResponseSchema,
    "pulse",
  );
  if (cached) return cached;

  const [summary, previousSummary, daySeries] = await Promise.all([
    getSummary(fromIso, toIso),
    getSummary(previousRangeIso.fromIso, previousRangeIso.toIso),
    getTimeseries(fromIso, toIso, "day"),
  ]);

  const settings = getSettings();
  const currency = summary.currency || settings.currency;
  const periodNet = summary.periodIncome - summary.periodExpense;
  const previousNet =
    previousSummary.periodIncome - previousSummary.periodExpense;
  const expenseRatioPct =
    summary.periodIncome > 0
      ? Math.round((summary.periodExpense / summary.periodIncome) * 1000) / 10
      : null;
  const incomeDelta = summary.periodIncome - previousSummary.periodIncome;
  const expenseDelta = summary.periodExpense - previousSummary.periodExpense;
  const totalDailyExpense = daySeries.reduce(
    (sum, point) => sum + point.expense,
    0,
  );
  const dailyAverageExpense =
    daySeries.length > 0 ? Math.round(totalDailyExpense / daySeries.length) : 0;

  const previousExpenseMap = new Map(
    previousSummary.byCategory
      .filter((item) => item.type === "expense")
      .map((item) => [item.categoryName, item.total]),
  );
  const previousIncomeMap = new Map(
    previousSummary.byCategory
      .filter((item) => item.type === "income")
      .map((item) => [item.categoryName, item.total]),
  );

  const mapCategories = (
    type: "expense" | "income",
    previousMap: Map<string, number>,
    maxItems: number,
  ) => {
    const rows = summary.byCategory
      .filter((item) => item.type === type)
      .sort((a, b) => b.total - a.total);
    const grandTotal = rows.reduce((sum, item) => sum + item.total, 0);
    return rows.slice(0, maxItems).map((item) => {
      const previousTotal = previousMap.get(item.categoryName) ?? 0;
      const delta = item.total - previousTotal;
      const deltaPct =
        previousTotal > 0
          ? Math.round((delta / previousTotal) * 1000) / 10
          : null;
      const sharePct =
        grandTotal > 0 ? Math.round((item.total / grandTotal) * 1000) / 10 : 0;
      return {
        categoryName: item.categoryName,
        type,
        total: item.total,
        sharePct,
        previousTotal,
        delta,
        deltaPct,
      };
    });
  };

  const topExpenseCategories = mapCategories("expense", previousExpenseMap, 6);
  const topIncomeCategories = mapCategories("income", previousIncomeMap, 4);
  const growingCategories = summary.byCategory
    .filter((item) => item.type === "expense")
    .map((item) => {
      const previousTotal = previousExpenseMap.get(item.categoryName) ?? 0;
      const delta = item.total - previousTotal;
      const deltaPct =
        previousTotal > 0
          ? Math.round((delta / previousTotal) * 1000) / 10
          : null;
      const expenseTotal = summary.periodExpense;
      const sharePct =
        expenseTotal > 0
          ? Math.round((item.total / expenseTotal) * 1000) / 10
          : 0;
      return {
        categoryName: item.categoryName,
        type: "expense" as const,
        total: item.total,
        sharePct,
        previousTotal,
        delta,
        deltaPct,
      };
    })
    .filter((item) => item.delta > 0)
    .sort((a, b) => b.delta - a.delta)
    .slice(0, 4);

  const ai = await generateFinancePulse({
    from: input.from,
    to: input.to,
    currency,
    periodIncome: summary.periodIncome,
    periodExpense: summary.periodExpense,
    periodNet,
    balance: summary.balance,
    expenseRatioPct,
    previousIncome: previousSummary.periodIncome,
    previousExpense: previousSummary.periodExpense,
    previousNet,
    incomeDelta,
    expenseDelta,
    dailyAverageExpense,
    topExpenseCategories,
    topIncomeCategories,
    growingCategories,
  });

  const response: FinancePulseResponse = {
    period: { from: input.from, to: input.to },
    currency,
    metrics: {
      periodIncome: summary.periodIncome,
      periodExpense: summary.periodExpense,
      periodNet,
      balance: summary.balance,
      expenseRatioPct,
      previousIncome: previousSummary.periodIncome,
      previousExpense: previousSummary.periodExpense,
      previousNet,
      incomeDelta,
      expenseDelta,
      dailyAverageExpense,
    },
    topExpenseCategories,
    topIncomeCategories,
    growingCategories,
    verdict: ai.verdict,
    summary: ai.summary,
    highlights: ai.highlights,
    disclaimer: ai.disclaimer,
    model: ai.model,
    generatedAt: ai.generatedAt,
  };

  writeTypedToCache({
    key: cacheKey,
    userKey,
    from: input.from,
    to: input.to,
    maxTips: null,
    dataVersion,
    payload: response,
    nowIso,
  });

  return response;
}
