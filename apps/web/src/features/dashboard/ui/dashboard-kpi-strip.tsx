import { formatMoney } from "@moneyflow/shared";
import { GlassCard } from "@/shared/ui/glass-card";
import { cn } from "@/shared/lib/cn";

type SummaryLike = {
  balance: number;
  periodIncome: number;
  periodExpense: number;
  currency: string;
} | null;

const cells = [
  {
    key: "balance",
    label: "Баланс",
    accent: "bg-emerald-500",
    labelClass: "text-emerald-700",
    value: (s: NonNullable<SummaryLike>) =>
      formatMoney(s.balance, s.currency),
  },
  {
    key: "income",
    label: "Доход за период",
    accent: "bg-income",
    labelClass: "text-income",
    value: (s: NonNullable<SummaryLike>) =>
      formatMoney(s.periodIncome, s.currency),
  },
  {
    key: "expense",
    label: "Расход за период",
    accent: "bg-expense",
    labelClass: "text-expense",
    value: (s: NonNullable<SummaryLike>) =>
      formatMoney(s.periodExpense, s.currency),
  },
] as const;

export function DashboardKpiStrip({
  summary,
  ratio,
}: {
  summary: SummaryLike;
  ratio: number | null;
}) {
  return (
    <GlassCard className="p-0 md:p-0">
      <div className="grid grid-cols-2 divide-x divide-y divide-border md:grid-cols-4 md:divide-y-0">
        {cells.map((cell) => (
          <div key={cell.key} className="flex gap-2.5 px-3 py-3 md:px-4">
            <div
              className={cn(
                "w-[3px] shrink-0 self-stretch rounded-full",
                cell.accent,
              )}
            />
            <div className="min-w-0">
              <div
                className={cn(
                  "text-[10px] font-semibold uppercase tracking-[0.12em] md:text-xs",
                  cell.labelClass,
                )}
              >
                {cell.label}
              </div>
              <div className="mt-1 font-display text-lg leading-tight tabular-nums text-foreground md:text-2xl">
                {summary ? cell.value(summary) : "—"}
              </div>
            </div>
          </div>
        ))}
        <div className="flex gap-2.5 px-3 py-3 md:px-4">
          <div className="w-[3px] shrink-0 self-stretch rounded-full bg-muted" />
          <div className="min-w-0">
            <div className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted md:text-xs">
              Доля расходов
            </div>
            <div className="mt-1 font-display text-lg leading-tight tabular-nums text-foreground md:text-2xl">
              {ratio == null ? "—" : `${ratio}%`}
            </div>
            <div className="mt-0.5 text-[11px] text-muted">
              {ratio == null ? "нет дохода в периоде" : "от дохода за период"}
            </div>
          </div>
        </div>
      </div>
    </GlassCard>
  );
}
