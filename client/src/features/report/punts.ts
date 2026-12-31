import { useState } from "react";
import { z } from "zod";
import type { LeagueCategory } from "@shared/domain";

const savedPuntsSchema = z.array(z.string());

/** One key per league, so each league keeps its own punts. */
const storageKey = (leagueKey: string) => `report-punts:${leagueKey}`;

/** The punts this browser remembers for a league, as stat ids; null when none were chosen or the saved value can't be read. */
export function readPunts(leagueKey: string): readonly string[] | null {
  const saved = localStorage.getItem(storageKey(leagueKey));
  if (saved === null) {
    return null;
  }
  try {
    return savedPuntsSchema.safeParse(JSON.parse(saved)).data ?? null;
  } catch {
    // Not JSON: the same as never having chosen, so the screen asks again.
    return null;
  }
}

/**
 * The league's punts and how to change them. They stay in this browser; the
 * server only gets them as part of a report request. Null until the user
 * chooses, which is not the same as punting nothing.
 */
export function usePunts(leagueKey: string) {
  const [punts, setPunts] = useState(() => readPunts(leagueKey));
  const save = (statIds: readonly string[]) => {
    localStorage.setItem(storageKey(leagueKey), JSON.stringify(statIds));
    setPunts(statIds);
  };
  return { punts, save } as const;
}

/** The listed punts in the league's own order. */
export function puntedCategories(
  punts: readonly string[],
  categories: readonly LeagueCategory[]
): LeagueCategory[] {
  return categories.filter(({ statId }) => punts.includes(statId));
}
