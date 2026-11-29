import { getSummary } from "../stats.js";

export type SpendGroup = {
  key: string;
  total: number;
  count: number;
  avgAmount: number;
};

export type CategoryGrowth = {
  categoryName: string;
  total: number;
  previousTotal: number;
  delta: number;
  deltaPct: number | null;
};

export type LargeExpense = {
  occurredAt: string;
  note: string;
  categoryName: string;
  amount: number;
};

export type PatternBucket = {
  label: string;
  total: number;
  count: number;
};

export function formatMajor(amountMinor: number, currency = "RUB") {
  return new Intl.NumberFormat("ru-RU", {
    style: "currency",
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amountMinor / 100);
}

export function toIsoRange(fromYmd: string, toYmd: string) {
  const from = new Date(fromYmd);
  const to = new Date(toYmd);
  to.setHours(23, 59, 59, 999);
  return { fromIso: from.toISOString(), toIso: to.toISOString() };
}

export function previousPeriodYmdRange(fromYmd: string, toYmd: string) {
  const oneDayMs = 24 * 60 * 60 * 1000;
  const from = new Date(fromYmd);
  const to = new Date(toYmd);
  from.setHours(0, 0, 0, 0);
  to.setHours(0, 0, 0, 0);

  const spanDays = Math.max(
    1,
    Math.floor((to.getTime() - from.getTime()) / oneDayMs) + 1,
  );
  const prevTo = new Date(from.getTime() - oneDayMs);
  const prevFrom = new Date(prevTo.getTime() - (spanDays - 1) * oneDayMs);
  return {
    from: prevFrom.toISOString().slice(0, 10),
    to: prevTo.toISOString().slice(0, 10),
  };
}

export function toYmd(iso: string) {
  return iso.slice(0, 10);
}

function normalizeSpendKey(note: string, categoryName: string) {
  const trimmed = note.trim().toLowerCase();
  const cleaned = trimmed
    .replace(/\d+/g, "")
    .replace(/[^\p{L}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (cleaned.length >= 3) return cleaned;
  return categoryName.toLowerCase();
}

export function collectRecurringSpends(
  expenses: LargeExpense[],
  maxItems = 8,
): SpendGroup[] {
  const grouped = new Map<string, { total: number; count: number }>();
  for (const item of expenses) {
    const key = normalizeSpendKey(item.note, item.categoryName);
    const current = grouped.get(key) ?? { total: 0, count: 0 };
    current.total += item.amount;
    current.count += 1;
    grouped.set(key, current);
  }
  return [...grouped.entries()]
    .map(([key, value]) => ({
      key,
      total: value.total,
      count: value.count,
      avgAmount: Math.round(value.total / value.count),
    }))
    .filter((item) => item.count >= 3)
    .sort((a, b) => b.total - a.total)
    .slice(0, maxItems);
}

export function collectCategoryGrowth(
  currentSummary: ReturnType<typeof getSummary>,
  previousSummary: ReturnType<typeof getSummary>,
  maxItems = 6,
): CategoryGrowth[] {
  const previousMap = new Map(
    previousSummary.byCategory
      .filter((item) => item.type === "expense")
      .map((item) => [item.categoryName, item.total]),
  );

  return currentSummary.byCategory
    .filter((item) => item.type === "expense")
    .map((item) => {
      const previousTotal = previousMap.get(item.categoryName) ?? 0;
      const delta = item.total - previousTotal;
      const deltaPct =
        previousTotal > 0
          ? Math.round((delta / previousTotal) * 1000) / 10
          : null;
      return {
        categoryName: item.categoryName,
        total: item.total,
        previousTotal,
        delta,
        deltaPct,
      };
    })
    .filter((item) => item.delta > 0)
    .sort((a, b) => b.delta - a.delta)
    .slice(0, maxItems);
}

export function collectLargeExpenses(
  expenses: LargeExpense[],
  dailyAverageExpense: number,
  maxItems = 6,
): LargeExpense[] {
  const threshold = Math.max(
    Math.round(dailyAverageExpense * 1.2),
    Math.round(dailyAverageExpense + 50_000),
    80_000,
  );
  return expenses
    .filter((item) => item.amount >= threshold)
    .sort((a, b) => b.amount - a.amount)
    .slice(0, maxItems);
}

export function collectNotePatterns(expenses: LargeExpense[]): PatternBucket[] {
  const patterns = [
    {
      label: "Подписки",
      regex: /подпис|subscription|apple|google|yandex plus/i,
    },
    {
      label: "Доставка еды",
      regex: /delivery|достав|samokat|яндекс еда|dostaevsky/i,
    },
    { label: "Такси", regex: /taxi|такси|uber|yandex go|bolt/i },
    { label: "Кофе и перекус", regex: /coffee|кофе|cafe|бургер|шаурм|snack/i },
    { label: "Маркетплейсы", regex: /ozon|wildberries|wb|market|ali|amazon/i },
  ];

  return patterns
    .map(({ label, regex }) => {
      const matched = expenses.filter((item) => regex.test(item.note));
      return {
        label,
        total: matched.reduce((sum, item) => sum + item.amount, 0),
        count: matched.length,
      };
    })
    .filter((item) => item.count > 0)
    .sort((a, b) => b.total - a.total);
}
