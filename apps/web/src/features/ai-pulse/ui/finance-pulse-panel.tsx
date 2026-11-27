import { formatMoney } from "@moneyflow/shared";
import type {
  FinancePulseCategory,
  FinancePulseResponse,
  FinancePulseVerdict,
} from "@moneyflow/shared";
import { AdvicePeriodHeader } from "@/features/advice/ui/advice-period-header";
import { GlassCard } from "@/shared/ui/glass-card";
import { cn } from "@/shared/lib/cn";

type Props = {
  pulse: FinancePulseResponse;
};

const verdictLabel: Record<FinancePulseVerdict, string> = {
  ok: "Нормально",
  tight: "Пойдет",
  bad: "Плохо",
};

const verdictClass: Record<FinancePulseVerdict, string> = {
  ok: "bg-emerald-50 text-emerald-700",
  tight: "bg-amber-50 text-amber-700",
  bad: "bg-red-50 text-danger",
};

function deltaText(value: number, currency: string) {
  const sign = value > 0 ? "+" : "";
  return `${sign}${formatMoney(value, currency)}`;
}

function CategoryRows({
  title,
  items,
  currency,
  emptyText,
}: {
  title: string;
  items: FinancePulseCategory[];
  currency: string;
  emptyText: string;
}) {
  return (
    <div className="space-y-1.5">
      <h3 className="text-xs font-semibold uppercase tracking-[0.12em] text-muted">
        {title}
      </h3>
      {items.length === 0 ? (
        <p className="text-sm text-muted">{emptyText}</p>
      ) : (
        <ul className="divide-y divide-border">
          {items.map((item) => (
            <li
              key={`${item.type}-${item.categoryName}`}
              className="flex items-baseline justify-between gap-3 py-2 text-sm first:pt-0 last:pb-0"
            >
              <div className="min-w-0">
                <div className="truncate font-medium text-foreground">
                  {item.categoryName}
                </div>
                <div className="text-xs text-muted">
                  {item.sharePct}% · vs прошлый:{" "}
                  {deltaText(item.delta, currency)}
                  {item.deltaPct != null
                    ? ` (${item.deltaPct > 0 ? "+" : ""}${item.deltaPct}%)`
                    : ""}
                </div>
              </div>
              <div className="shrink-0 font-display text-sm tabular-nums text-foreground">
                {formatMoney(item.total, currency)}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const metricCells = (
  metrics: FinancePulseResponse["metrics"],
  currency: string,
) => [
  {
    label: "Доход",
    value: formatMoney(metrics.periodIncome, currency),
    valueClass: "text-income",
    hint: deltaText(metrics.incomeDelta, currency),
  },
  {
    label: "Расход",
    value: formatMoney(metrics.periodExpense, currency),
    valueClass: "text-expense",
    hint: deltaText(metrics.expenseDelta, currency),
  },
  {
    label: "Разница",
    value: formatMoney(metrics.periodNet, currency),
    valueClass: metrics.periodNet >= 0 ? "text-emerald-700" : "text-danger",
    hint: `было ${formatMoney(metrics.previousNet, currency)}`,
  },
  {
    label: "В наличии",
    value: formatMoney(metrics.balance, currency),
    valueClass: "text-foreground",
  },
  {
    label: "Доля расходов",
    value:
      metrics.expenseRatioPct == null ? "—" : `${metrics.expenseRatioPct}%`,
    valueClass: "text-foreground",
    hint: "от дохода",
  },
  {
    label: "В день",
    value: formatMoney(metrics.dailyAverageExpense, currency),
    valueClass: "text-foreground",
    hint: "средний расход",
  },
];

export function FinancePulsePanel({ pulse }: Props) {
  const { metrics, currency } = pulse;

  return (
    <GlassCard className="space-y-4">
      <AdvicePeriodHeader
        title="Как дела"
        from={pulse.period.from}
        to={pulse.period.to}
        trailing={
          <span
            className={cn(
              "rounded-md px-2.5 py-1 text-xs font-semibold",
              verdictClass[pulse.verdict],
            )}
          >
            {verdictLabel[pulse.verdict]}
          </span>
        }
      />

      <div className="grid grid-cols-2 gap-x-4 gap-y-3 border-y border-border py-3 md:grid-cols-3 lg:grid-cols-6">
        {metricCells(metrics, currency).map((cell) => (
          <div key={cell.label}>
            <div className="text-[10px] uppercase tracking-[0.12em] text-muted">
              {cell.label}
            </div>
            <div
              className={cn(
                "mt-0.5 font-display text-base tabular-nums",
                cell.valueClass,
              )}
            >
              {cell.value}
            </div>
            {cell.hint ? (
              <div className="mt-0.5 text-[11px] text-muted">{cell.hint}</div>
            ) : null}
          </div>
        ))}
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <CategoryRows
          title="Топ расходов"
          items={pulse.topExpenseCategories}
          currency={currency}
          emptyText="Нет расходов за период"
        />
        <CategoryRows
          title="Топ доходов"
          items={pulse.topIncomeCategories}
          currency={currency}
          emptyText="Нет доходов за период"
        />
      </div>

      {pulse.growingCategories.length > 0 ? (
        <CategoryRows
          title="Что выросло"
          items={pulse.growingCategories}
          currency={currency}
          emptyText=""
        />
      ) : null}

      <p className="text-sm leading-relaxed text-foreground/80 whitespace-pre-line">
        {pulse.summary}
      </p>

      {pulse.highlights.length > 0 ? (
        <ul className="space-y-1 border-t border-border pt-3">
          {pulse.highlights.map((item, index) => (
            <li
              key={`${index}-${item.slice(0, 24)}`}
              className="text-sm text-foreground/80"
            >
              · {item}
            </li>
          ))}
        </ul>
      ) : null}

      <p className="text-xs text-muted">{pulse.disclaimer}</p>
    </GlassCard>
  );
}
