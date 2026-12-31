/** Whether a player shoots well above their season over the last 14 days (FAN-229): a fact about form, with no advice. */
import { allOf, known, type Condition } from "./report-check";

/** Points per shooting attempt over a period, and the games behind it. */
export interface ShootingForm {
  readonly gamesPlayed: number;
  readonly shootingEfficiency: number | null;
}

/** The gain and the fewest games that count; both were tested in FAN-219. */
const HOT = { gain: 0.03, minGames: 4 } as const;

/** Null when it can't be told. */
export function isShootingHot(season: ShootingForm, last14: ShootingForm): Condition {
  return allOf([
    last14.gamesPlayed >= HOT.minGames,
    // The tolerance keeps float noise from deciding a gain exactly at the cut-off.
    known(
      last14.shootingEfficiency,
      season.shootingEfficiency,
      (now, usual) => now - usual >= HOT.gain - 1e-9
    ),
  ]);
}
