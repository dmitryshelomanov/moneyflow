import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  formatMoney,
  type Category,
  type UpdateCategory,
} from "@moneyflow/shared";
import { useNavigate } from "react-router-dom";
import { categoryApi } from "@/entities/category/api/category-api";
import {
  CategoryIcon,
  ICON_OPTIONS,
  resolveCategoryIconName,
} from "@/entities/category/ui/category-icon";
import {
  categoryKeys,
  useCategoriesQuery,
} from "@/entities/category/model/queries";
import { statsApi } from "@/entities/stats/api/stats-api";
import { statsKeys } from "@/entities/stats/model/queries";
import { buildTransactionsQuery } from "@/features/dashboard/lib/dashboard-actions";
import { usePeriod } from "@/features/period/model/period-context";
import { getErrorMessage } from "@/shared/api/http";
import { cn } from "@/shared/lib/cn";
import { toIsoRange } from "@/shared/lib/date";
import { isCoarsePointer } from "@/shared/lib/pointer";
import { Button } from "@/shared/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/shared/ui/dialog";
import { GlassCard } from "@/shared/ui/glass-card";
import { Input } from "@/shared/ui/input";
import { Label } from "@/shared/ui/label";
import { QueryErrorCard } from "@/shared/ui/query-error-card";
import { Textarea } from "@/shared/ui/textarea";

type CategoryDraft = {
  name: string;
  icon: string;
  prompt: string;
};

type CategoryPeriodStat = {
  totalMinor: number;
  type: "income" | "expense" | null;
};

function emptyDraft(): CategoryDraft {
  return { name: "", icon: "Circle", prompt: "" };
}

function draftFromCategory(cat: Category): CategoryDraft {
  return {
    name: cat.name,
    icon: resolveCategoryIconName({
      icon: cat.icon,
      categoryName: cat.name,
    }),
    prompt: cat.prompt ?? "",
  };
}

export function CategoriesPage() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { period } = usePeriod();
  const { from, to } = period;
  const { fromIso, toIso } = useMemo(() => toIsoRange(from, to), [from, to]);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<CategoryDraft>(emptyDraft);
  const [form, setForm] = useState(emptyDraft);
  const [mutationError, setMutationError] = useState<string | null>(null);

  const categoriesQuery = useCategoriesQuery();
  const summaryQuery = useQuery({
    queryKey: [...statsKeys.dashboardRoot, "category-totals", fromIso, toIso],
    queryFn: () => statsApi.summary(fromIso, toIso),
  });

  const createCategoryMutation = useMutation({
    mutationFn: categoryApi.createCategory,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: categoryKeys.all });
      await queryClient.invalidateQueries({
        queryKey: statsKeys.dashboardRoot,
      });
    },
  });
  const deleteCategoryMutation = useMutation({
    mutationFn: categoryApi.deleteCategory,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: categoryKeys.all });
      await queryClient.invalidateQueries({
        queryKey: statsKeys.dashboardRoot,
      });
    },
  });
  const updateCategoryMutation = useMutation({
    mutationFn: ({ id, body }: { id: string; body: UpdateCategory }) =>
      categoryApi.updateCategory(id, body),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: categoryKeys.all });
      await queryClient.invalidateQueries({
        queryKey: statsKeys.dashboardRoot,
      });
    },
  });

  const items: Category[] = categoriesQuery.data ?? [];
  const selected = items.find((cat) => cat.id === selectedId) ?? null;
  const currency = summaryQuery.data?.currency ?? "RUB";

  const statsByCategoryId = useMemo(() => {
    const map = new Map<string, CategoryPeriodStat>();
    for (const row of summaryQuery.data?.byCategory ?? []) {
      if (!row.categoryId) continue;
      const prev = map.get(row.categoryId);
      if (!prev) {
        map.set(row.categoryId, { totalMinor: row.total, type: row.type });
        continue;
      }
      map.set(row.categoryId, {
        totalMinor: prev.totalMinor + row.total,
        type: prev.type === row.type ? prev.type : null,
      });
    }
    return map;
  }, [summaryQuery.data?.byCategory]);

  function openCategory(cat: Category) {
    setSelectedId(cat.id);
    setEditDraft(draftFromCategory(cat));
    setMutationError(null);
  }

  function closeCategory() {
    setSelectedId(null);
    setEditDraft(emptyDraft());
    setMutationError(null);
  }

  function openCategoryTransactions(cat: Category) {
    const stat = statsByCategoryId.get(cat.id);
    closeCategory();
    navigate(
      buildTransactionsQuery({
        from,
        to,
        categoryId: cat.id,
        type: stat?.type ?? undefined,
      }),
    );
  }

  async function saveCategory() {
    if (!selected) return;
    const nextName = editDraft.name.trim();
    if (!nextName) {
      setMutationError("Введите название");
      return;
    }
    const nextIcon = resolveCategoryIconName({
      icon: editDraft.icon,
      categoryName: nextName,
    });
    const nextPrompt = editDraft.prompt.trim() || null;
    const body: UpdateCategory = {};
    if (nextName !== selected.name) body.name = nextName;
    if (nextIcon !== (selected.icon ?? "Circle")) body.icon = nextIcon;
    if (nextPrompt !== (selected.prompt ?? null)) body.prompt = nextPrompt;

    setMutationError(null);
    if (Object.keys(body).length === 0) {
      closeCategory();
      return;
    }
    try {
      await updateCategoryMutation.mutateAsync({ id: selected.id, body });
      closeCategory();
    } catch (error) {
      setMutationError(
        getErrorMessage(error, "Не удалось сохранить категорию"),
      );
    }
  }

  return (
    <div className="space-y-4">
      <GlassCard className="space-y-3">
        <h2 className="font-display text-lg">Новая категория</h2>
        <div>
          <Label>Название</Label>
          <Input
            className="mt-1"
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
          />
        </div>
        <div>
          <Label>Иконка</Label>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {ICON_OPTIONS.map((icon) => (
              <button
                key={icon}
                type="button"
                onClick={() => setForm({ ...form, icon })}
                className={`flex h-9 w-9 items-center justify-center rounded-lg border ${
                  form.icon === icon
                    ? "border-accent/40 bg-accent/10 text-accent"
                    : "border-border bg-surface text-muted hover:text-foreground"
                }`}
              >
                <CategoryIcon name={icon} className="h-4 w-4" />
              </button>
            ))}
          </div>
        </div>
        <div>
          <Label>Промпт (опционально)</Label>
          <Textarea
            className="mt-1"
            placeholder="Например: сюда только кофе и выпечка из кафе"
            value={form.prompt}
            onChange={(e) => setForm({ ...form, prompt: e.target.value })}
          />
        </div>
        <Button
          disabled={createCategoryMutation.isPending}
          onClick={async () => {
            if (!form.name.trim()) return;
            setMutationError(null);
            try {
              await createCategoryMutation.mutateAsync({
                name: form.name.trim(),
                icon: resolveCategoryIconName({
                  icon: form.icon,
                  categoryName: form.name,
                }),
                prompt: form.prompt || null,
              });
              setForm(emptyDraft());
            } catch (error) {
              setMutationError(
                getErrorMessage(error, "Не удалось создать категорию"),
              );
            }
          }}
        >
          Создать
        </Button>
        {mutationError && !selected && (
          <p className="text-sm text-danger">{mutationError}</p>
        )}
      </GlassCard>

      {categoriesQuery.isPending && (
        <GlassCard>
          <p className="text-sm text-muted">Загрузка категорий...</p>
        </GlassCard>
      )}
      {categoriesQuery.isError && (
        <QueryErrorCard
          message={getErrorMessage(
            categoriesQuery.error,
            "Не удалось загрузить категории",
          )}
          onRetry={() => void categoriesQuery.refetch()}
        />
      )}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
        {items.map((cat) => {
          const stat = statsByCategoryId.get(cat.id);
          return (
            <button
              key={cat.id}
              type="button"
              onClick={() => openCategory(cat)}
              className={cn(
                "flex items-center gap-3 rounded-xl border border-border bg-surface p-2.5 text-left transition",
                "hover:bg-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40",
                selectedId === cat.id && "border-accent/40 bg-accent/5",
              )}
            >
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-background text-muted">
                <CategoryIcon
                  name={resolveCategoryIconName({
                    icon: cat.icon,
                    categoryName: cat.name,
                  })}
                  className="h-4 w-4"
                />
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium text-foreground">
                  {cat.name}
                </div>
                <div className="mt-0.5 truncate text-xs text-muted">
                  {stat
                    ? formatMoney(stat.totalMinor, currency)
                    : "Нет операций"}
                </div>
              </div>
            </button>
          );
        })}
      </div>

      <Dialog
        open={selected !== null}
        onOpenChange={(open) => {
          if (!open) closeCategory();
        }}
      >
        <DialogContent>
          {selected ? (
            <>
              <DialogHeader>
                <DialogTitle>Категория</DialogTitle>
                <DialogDescription>
                  Название, иконка и промпт для AI-категоризации
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-3">
                <div>
                  <Label htmlFor="category-name">Название</Label>
                  <Input
                    id="category-name"
                    className="mt-1"
                    autoFocus={!isCoarsePointer()}
                    value={editDraft.name}
                    onChange={(e) =>
                      setEditDraft((prev) => ({
                        ...prev,
                        name: e.target.value,
                      }))
                    }
                  />
                </div>
                <div>
                  <Label>Иконка</Label>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {ICON_OPTIONS.map((icon) => (
                      <button
                        key={icon}
                        type="button"
                        onClick={() =>
                          setEditDraft((prev) => ({ ...prev, icon }))
                        }
                        className={`flex h-9 w-9 items-center justify-center rounded-lg border ${
                          editDraft.icon === icon
                            ? "border-accent/40 bg-accent/10 text-accent"
                            : "border-border bg-surface text-muted hover:text-foreground"
                        }`}
                      >
                        <CategoryIcon name={icon} className="h-4 w-4" />
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <Label htmlFor="category-prompt">Промпт категории</Label>
                  <Textarea
                    id="category-prompt"
                    className="mt-1"
                    placeholder="Например: аптека, лекарства, БАДы"
                    value={editDraft.prompt}
                    onChange={(e) =>
                      setEditDraft((prev) => ({
                        ...prev,
                        prompt: e.target.value,
                      }))
                    }
                  />
                </div>
                {mutationError ? (
                  <p className="text-sm text-danger">{mutationError}</p>
                ) : null}
              </div>

              <DialogFooter className="flex-wrap gap-2 sm:justify-between">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => openCategoryTransactions(selected)}
                >
                  Операции
                </Button>
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="danger"
                    size="sm"
                    disabled={deleteCategoryMutation.isPending}
                    onClick={async () => {
                      if (
                        !window.confirm(`Удалить категорию «${selected.name}»?`)
                      )
                        return;
                      setMutationError(null);
                      try {
                        await deleteCategoryMutation.mutateAsync(selected.id);
                        closeCategory();
                      } catch (error) {
                        setMutationError(
                          getErrorMessage(
                            error,
                            "Не удалось удалить категорию",
                          ),
                        );
                      }
                    }}
                  >
                    Удалить
                  </Button>
                  <Button
                    disabled={updateCategoryMutation.isPending}
                    onClick={() => void saveCategory()}
                  >
                    Сохранить
                  </Button>
                </div>
              </DialogFooter>
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
