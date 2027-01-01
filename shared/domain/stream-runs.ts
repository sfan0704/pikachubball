/**
 * Splitting the nights left between players, one at a time (FAN-251): with each
 * player's value for a game held still, the most one roster spot can collect
 * with a number of adds, found exactly.
 */

/** One player's turn in the spot, from a night up to but not including another (indexes into the nights). */
export interface Run {
  readonly player: number;
  readonly from: number;
  readonly to: number;
}

/** The best single run between any two nights, and the best total from each night on by number of adds. */
export interface RunTable {
  readonly nights: number;
  readonly worth: readonly (readonly number[])[];
  readonly player: readonly (readonly number[])[];
  /** `total[adds][from]`; never below 0, because the spot can stay empty. */
  readonly total: readonly (readonly number[])[];
}

/** Differences smaller than this are float noise. */
const NOISE = 1e-12;

/** How many of a player's nights come before each night, with the total at the end. */
export function countBefore(plays: readonly boolean[]): number[] {
  const counts = [0];
  for (const one of plays) {
    counts.push(counts[counts.length - 1] + Number(one));
  }
  return counts;
}

/** Fills the best run for each pair of nights; on a tie the earlier player stays. */
function bestRuns(
  values: readonly number[],
  counts: readonly (readonly number[])[],
  nights: number
) {
  const worth = Array.from({ length: nights }, () => new Array<number>(nights + 1).fill(0));
  const player = Array.from({ length: nights }, () => new Array<number>(nights + 1).fill(-1));
  values.forEach((value, index) => {
    if (value <= 0) {
      return;
    }
    const count = counts[index];
    for (let from = 0; from < nights; from += 1) {
      for (let to = from + 1; to <= nights; to += 1) {
        const own = value * (count[to] - count[from]);
        if (own > worth[from][to]) {
          worth[from][to] = own;
          player[from][to] = index;
        }
      }
    }
  });
  return { worth, player };
}

/**
 * The table for these values of one game per player. `counts` is `countBefore`
 * for each player. A player worth nothing or less never follows anyone.
 */
export function runTable(
  values: readonly number[],
  counts: readonly (readonly number[])[],
  nights: number,
  adds: number
): RunTable {
  const { worth, player } = bestRuns(values, counts, nights);
  const total = [new Array<number>(nights + 1).fill(0)];
  for (let used = 1; used <= adds; used += 1) {
    const row = new Array<number>(nights + 1).fill(0);
    for (let from = nights - 1; from >= 0; from -= 1) {
      let best = row[from + 1];
      for (let to = from + 1; to <= nights; to += 1) {
        best = Math.max(best, worth[from][to] + total[used - 1][to]);
      }
      row[from] = best;
    }
    total.push(row);
  }
  return { nights, worth, player, total };
}

/** The next run of the best split from a night on with this many adds; null when nobody adds anything. */
export function nextRun(
  { nights, worth, player, total }: RunTable,
  adds: number,
  start: number
): Run | null {
  let from = start;
  // A night the split doesn't need is skipped, so a run starts on a game.
  while (from < nights && total[adds][from] - total[adds][from + 1] <= NOISE) {
    from += 1;
  }
  if (from >= nights) {
    return null;
  }
  let to = from + 1;
  const split = (end: number) => worth[from][end] + total[adds - 1][end];
  for (let end = from + 2; end <= nights; end += 1) {
    if (split(end) > split(to) + NOISE) {
      to = end;
    }
  }
  return { player: player[from][to], from, to };
}

/**
 * The best run for one player if they are added first, with `adds` counting
 * them too. It starts on one of their own nights, and is given even when it
 * costs something, because the question is what adding them would do.
 */
export function firstRun(
  { nights, total }: RunTable,
  player: { readonly index: number; readonly value: number; readonly counts: readonly number[] },
  adds: number
): Run | null {
  const { counts, value, index } = player;
  let best = -Infinity;
  let run: Run | null = null;
  for (let from = 0; from < nights; from += 1) {
    if (counts[from + 1] > counts[from]) {
      for (let to = from + 1; to <= nights; to += 1) {
        const worth = value * (counts[to] - counts[from]) + total[adds - 1][to];
        if (worth > best + NOISE) {
          best = worth;
          run = { player: index, from, to };
        }
      }
    }
  }
  return run;
}
