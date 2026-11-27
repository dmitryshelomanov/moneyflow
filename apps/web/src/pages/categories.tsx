import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { Category } from "@moneyflow/shared";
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
import { getErrorMessage } from "@/shared/api/http";
import { cn } from "@/shared/lib/cn";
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

export function CategoriesPage() {
  const queryClient = useQueryClient();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [promptDraft, setPromptDraft] = useState("");
  const [form, setForm] = useState({
    name: "",
    icon: "Circle",
    prompt: "",
  });
  const [mutationError, setMutationError] = useState<string | null>(null);

  const categoriesQuery = useCategoriesQuery();

  const createCategoryMutation = useMutation({
    mutationFn: categoryApi.createCategory,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: categoryKeys.all });
    },
  });
  const deleteCategoryMutation = useMutation({
    mutationFn: categoryApi.deleteCategory,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: categoryKeys.all });
    },
  });
  const updateCategoryMutation = useMutation({
    mutationFn: ({ id, prompt }: { id: string; prompt: string | null }) =>
      categoryApi.updateCategory(id, { prompt }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: categoryKeys.all });
    },
  });
  const items: Category[] = categoriesQuery.data ?? [];
  const selected = items.find((cat) => cat.id === selectedId) ?? null;

  function openCategory(cat: Category) {
    setSelectedId(cat.id);
    setPromptDraft(cat.prompt ?? "");
  }

  function closeCategory() {
    setSelectedId(null);
    setPromptDraft("");
  }

  async function savePrompt() {
    if (!selected) return;
    const nextPrompt = promptDraft.trim() || null;
    const currentPrompt = selected.prompt ?? null;
    setMutationError(null);
    if (nextPrompt !== currentPrompt) {
      try {
        await updateCategoryMutation.mutateAsync({
          id: selected.id,
          prompt: nextPrompt,
        });
      } catch (error) {
        setMutationError(
          getErrorMessage(error, "Не удалось сохранить категорию"),
        );
        return;
      }
    }
    closeCategory();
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
              setForm({ name: "", icon: "Circle", prompt: "" });
            } catch (error) {
              setMutationError(
                getErrorMessage(error, "Не удалось создать категорию"),
              );
            }
          }}
        >
          Создать
        </Button>
        {mutationError && (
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
          const hasPrompt = Boolean(cat.prompt?.trim());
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
                  {hasPrompt ? "Промпт задан" : "Без промпта"}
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
                <div className="flex items-center gap-3">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-background text-muted">
                    <CategoryIcon
                      name={resolveCategoryIconName({
                        icon: selected.icon,
                        categoryName: selected.name,
                      })}
                      className="h-4 w-4"
                    />
                  </div>
                  <div>
                    <DialogTitle>{selected.name}</DialogTitle>
                    <DialogDescription>
                      Промпт помогает точнее относить операции к категории
                    </DialogDescription>
                  </div>
                </div>
              </DialogHeader>

              <div>
                <Label htmlFor="category-prompt">Промпт категории</Label>
                <Textarea
                  id="category-prompt"
                  className="mt-1"
                  autoFocus={!isCoarsePointer()}
                  placeholder="Например: аптека, лекарства, БАДы"
                  value={promptDraft}
                  onChange={(e) => setPromptDraft(e.target.value)}
                />
              </div>

              <DialogFooter>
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
                        getErrorMessage(error, "Не удалось удалить категорию"),
                      );
                    }
                  }}
                >
                  Удалить
                </Button>
                <Button
                  disabled={updateCategoryMutation.isPending}
                  onClick={() => void savePrompt()}
                >
                  Сохранить
                </Button>
              </DialogFooter>
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
