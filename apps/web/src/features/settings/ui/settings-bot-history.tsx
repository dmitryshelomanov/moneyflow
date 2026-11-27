import { Button } from "@/shared/ui/button";
import { Label } from "@/shared/ui/label";

export function SettingsBotHistory({
  isPending,
  error,
  doneMessage,
  onClear,
}: {
  isPending: boolean;
  error: string | null;
  doneMessage: string | null;
  onClear: () => void;
}) {
  return (
    <div className="space-y-2 rounded-lg border border-border bg-background p-3">
      <Label>История чата бота</Label>
      <p className="text-xs text-muted">
        Удаляет в Telegram все отслеженные сообщения вашего чата с ботом, кроме
        первого приветствия. Сообщения до появления этой функции бот удалить не
        сможет.
      </p>
      <Button variant="danger" disabled={isPending} onClick={onClear}>
        {isPending ? "Очищаем..." : "Очистить историю бота"}
      </Button>
      {error ? <p className="text-sm text-danger">{error}</p> : null}
      {doneMessage ? (
        <p className="text-sm text-accent">{doneMessage}</p>
      ) : null}
    </div>
  );
}
