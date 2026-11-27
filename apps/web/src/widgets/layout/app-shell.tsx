import { useState } from "react";
import { NavLink, Outlet } from "react-router-dom";
import {
  LayoutDashboard,
  ListOrdered,
  Menu,
  Settings2,
  Tags,
} from "lucide-react";
import { useAuth } from "@/features/auth/model/auth-context";
import { Button } from "@/shared/ui/button";
import {
  Sheet,
  SheetContent,
  SheetTitle,
  SheetTrigger,
} from "@/shared/ui/sheet";
import { cn } from "@/shared/lib/cn";

const links = [
  { to: "/", label: "Обзор", icon: LayoutDashboard, end: true },
  { to: "/transactions", label: "Операции", icon: ListOrdered },
  { to: "/categories", label: "Категории", icon: Tags },
  { to: "/settings", label: "Настройки", icon: Settings2 },
];

function NavItems({
  onNavigate,
  className,
}: {
  onNavigate?: () => void;
  className?: string;
}) {
  return (
    <nav className={cn("flex gap-1", className)}>
      {links.map(({ to, label, icon: Icon, end }) => (
        <NavLink
          key={to}
          to={to}
          end={end}
          onClick={onNavigate}
          className={({ isActive }) =>
            cn(
              "inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors",
              isActive
                ? "bg-accent/10 text-accent"
                : "text-muted hover:bg-background hover:text-foreground",
            )
          }
        >
          <Icon className="h-4 w-4" />
          {label}
        </NavLink>
      ))}
    </nav>
  );
}

export function AppShell() {
  const { user, logout } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <div className="min-h-screen bg-background">
      <div className="mx-auto flex min-h-screen max-w-6xl flex-col gap-3 px-3 py-3 md:px-6 md:py-4">
        <header className="flex items-center justify-between gap-3 rounded-xl border border-border bg-surface px-3 py-2.5 md:px-4">
          <div className="min-w-0">
            <div className="font-display text-lg tracking-tight text-foreground md:text-xl">
              MoneyFlow
            </div>
            <div className="truncate text-xs text-muted md:text-sm">
              {user?.name}
            </div>
          </div>

          <div className="hidden items-center gap-2 md:flex">
            <NavItems className="flex-wrap" />
            <Button variant="ghost" size="sm" onClick={() => void logout()}>
              Выйти
            </Button>
          </div>

          <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
            <SheetTrigger asChild>
              <Button
                variant="secondary"
                size="icon"
                className="shrink-0 md:hidden"
                aria-label="Меню"
              >
                <Menu className="h-5 w-5" />
              </Button>
            </SheetTrigger>
            <SheetContent className="md:hidden">
              <SheetTitle className="sr-only">Меню</SheetTitle>
              <NavItems
                className="flex-col"
                onNavigate={() => setMenuOpen(false)}
              />
              <Button
                variant="ghost"
                size="sm"
                className="mt-2 w-full"
                onClick={() => {
                  setMenuOpen(false);
                  void logout();
                }}
              >
                Выйти
              </Button>
            </SheetContent>
          </Sheet>
        </header>
        <main className="flex-1 pb-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
