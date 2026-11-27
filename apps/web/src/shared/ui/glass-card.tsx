import type { ReactNode } from "react";
import { cn } from "@/shared/lib/cn";

export function GlassCard({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      className={cn(
        "rounded-xl border border-border bg-surface p-3 md:p-4",
        className,
      )}
    >
      {children}
    </div>
  );
}
