import { useState } from "react";
import type { LeagueCategory } from "@shared/domain";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { categoryLabel } from "@/features/league/categories";
import { cn } from "@/lib/utils";
import { puntedCategories } from "./punts";

/** The punted categories by name: "FG%, TO". */
export function puntNames(punts: readonly string[], categories: readonly LeagueCategory[]): string {
  return puntedCategories(punts, categories).map(categoryLabel).join(", ");
}

const ACTION =
  "min-h-11 rounded-[10px] bg-background px-3 text-[0.8125rem] font-semibold focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60";

interface PuntsFormProps {
  categories: readonly LeagueCategory[];
  punts: readonly string[] | null;
  onSave: (statIds: readonly string[]) => void;
}

/** The toggles and buttons; it mounts with each opening, so it starts from the saved punts. */
function PuntsForm({ categories, punts, onSave }: PuntsFormProps) {
  const [draft, setDraft] = useState<readonly string[]>(punts ?? []);
  const toggle = (statId: string) =>
    setDraft((now) =>
      now.includes(statId) ? now.filter((other) => other !== statId) : [...now, statId]
    );
  const names = puntNames(draft, categories);
  return (
    <>
      <div className="grid grid-cols-3 gap-2" role="group" aria-label="Categories to punt">
        {categories.map((category) => {
          const on = draft.includes(category.statId);
          return (
            <button
              key={category.statId}
              type="button"
              aria-pressed={on}
              onClick={() => toggle(category.statId)}
              className={cn(
                ACTION,
                on
                  ? "border-2 border-foreground bg-muted"
                  : "border border-input text-foreground/80"
              )}
            >
              {categoryLabel(category)}
            </button>
          );
        })}
      </div>
      <p className="text-xs text-muted-foreground">
        Remembered on this device, for this league only.
      </p>
      <div className="flex gap-2">
        <button
          type="button"
          className={cn(ACTION, "flex-1 border border-input")}
          onClick={() => onSave([])}
        >
          No punts
        </button>
        <button
          type="button"
          className={cn(ACTION, "min-w-0 flex-[2] border-2 border-foreground")}
          disabled={names === ""}
          onClick={() => onSave(puntedCategories(draft, categories).map(({ statId }) => statId))}
        >
          {names === "" ? "Pick a category" : `Punt ${names}`}
        </button>
      </div>
    </>
  );
}

interface PuntsPickerProps extends PuntsFormProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** "Your punts": a sheet on a phone, a centred dialog on wider screens. */
export function PuntsPicker({ open, onOpenChange, onSave, ...form }: PuntsPickerProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="p-5" data-testid="punts-picker">
        <DialogTitle className="pr-10 text-base font-bold">Your punts</DialogTitle>
        <DialogDescription className="text-[0.8125rem] leading-normal text-muted-foreground">
          Categories you&apos;re giving up. They don&apos;t count when players are ranked.
        </DialogDescription>
        <PuntsForm
          {...form}
          onSave={(statIds) => {
            onSave(statIds);
            onOpenChange(false);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}
