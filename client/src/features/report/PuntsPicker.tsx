import { useState } from "react";
import type { LeagueCategory } from "@shared/domain";
import type { useSavePunts } from "@/api/punts-hooks";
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

/** Saving the punts, and where the last save stands. */
export type PuntsSave = ReturnType<typeof useSavePunts>;

interface PuntsFormProps {
  categories: readonly LeagueCategory[];
  punts: readonly string[] | null;
  onSave: (statIds: readonly string[]) => void;
  /** Where the last save stands. */
  saving: Pick<PuntsSave, "isPending" | "isError">;
}

/** The toggles and buttons; it mounts with each opening, so it starts from the saved punts. */
function PuntsForm({ categories, punts, onSave, saving }: PuntsFormProps) {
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
        Saved to your account for this team. Your agents use these too.
      </p>
      {saving.isError && (
        <p role="alert" className="text-xs text-destructive">
          Your punts weren&apos;t saved. They count until you leave this screen. Try again to keep
          them.
        </p>
      )}
      <div className="flex gap-2">
        <button
          type="button"
          className={cn(ACTION, "flex-1 border border-input")}
          disabled={saving.isPending}
          onClick={() => onSave([])}
        >
          No punts
        </button>
        <button
          type="button"
          className={cn(ACTION, "min-w-0 flex-[2] border-2 border-foreground")}
          disabled={names === "" || saving.isPending}
          onClick={() => onSave(puntedCategories(draft, categories).map(({ statId }) => statId))}
        >
          {names === "" ? "Pick a category" : `Punt ${names}`}
        </button>
      </div>
    </>
  );
}

interface PuntsPickerProps extends Pick<PuntsFormProps, "categories" | "punts"> {
  save: PuntsSave;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** "Your punts": a sheet on a phone, a centred dialog on wider screens. It closes once the punts are saved. */
export function PuntsPicker({ open, onOpenChange, save, ...form }: PuntsPickerProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="p-5" data-testid="punts-picker">
        <DialogTitle className="pr-10 text-base font-bold">Your punts</DialogTitle>
        <DialogDescription className="text-[0.8125rem] leading-normal text-muted-foreground">
          Categories you&apos;re giving up. They don&apos;t count when players are sorted.
        </DialogDescription>
        <PuntsForm
          {...form}
          saving={save}
          onSave={(statIds) => save.mutate(statIds, { onSuccess: () => onOpenChange(false) })}
        />
      </DialogContent>
    </Dialog>
  );
}
