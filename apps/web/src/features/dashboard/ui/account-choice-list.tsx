import { Check } from "lucide-react";
import { cn } from "@/shared/lib/cn";

export function AccountChoiceList({
  accounts,
  selectedId,
  onSelect,
  includeAll = false,
}: {
  accounts: Array<{ id: string; name: string }>;
  selectedId: string;
  onSelect: (id: string) => void;
  includeAll?: boolean;
}) {
  const items = includeAll
    ? [{ id: "", name: "Все счета" }, ...accounts]
    : accounts;

  return (
    <div className="space-y-1">
      {items.map((account) => {
        const isActive = account.id === selectedId;
        return (
          <button
            key={account.id || "all"}
            type="button"
            className={cn(
              "flex w-full items-center justify-between rounded-lg border px-3 py-2 text-left text-sm transition",
              isActive
                ? "border-accent/30 bg-accent/10 text-foreground"
                : "border-transparent bg-transparent hover:bg-background",
            )}
            onClick={() => onSelect(account.id)}
          >
            <span className="font-medium">{account.name}</span>
            {isActive ? <Check className="h-4 w-4 text-accent" /> : null}
          </button>
        );
      })}
    </div>
  );
}
