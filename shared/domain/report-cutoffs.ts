/**
 * Every cut-off the daily report's rules use (FAN-220), and the version of the
 * rules, in one place so a cut-off changes in one line. Raise the version with
 * any change here or in a rule, so two reports that differ show whether the
 * rules or the data changed. The numbers were tested on this season's games
 * (FAN-219, and FAN-227 for a teammate out).
 */
export const REPORT_RULES_VERSION = 6;

export const REPORT_CUTOFFS = {
  /** Blowout: a final margin of at least this many points. */
  blowoutMargin: 20,
  /** Foul trouble: at least this many personal fouls. */
  foulTroubleFouls: 5,
  /**
   * Blowout and foul trouble: at least this many minutes under the player's
   * normal. A role change is a cause at this many either way (FAN-240).
   */
  shortMinutes: 4,
  /** Normal minutes: the median of up to this many earlier close games. */
  normalMinutesGames: 10,
  /** Normal minutes need at least this many earlier close games. */
  normalMinutesMinGames: 3,
  /** Minutes trend: this many close games in a row, all on the same side of the earlier median. */
  trendGames: 3,
  /** Minutes trend: each of them at least this many minutes from the earlier median. */
  trendMinutes: 4,
  /**
   * Teammate out: the absent teammate's normal minutes are at least this many,
   * so only a regular's absence counts.
   */
  regularMinutes: 24,
  /** Sell-high and drop: a player needs at least this many games in the last 14 days. */
  recentMinGames: 4,
  /** Sell-high: categories well above season less those well below, at least. */
  sellHighNetCategories: 3,
  /** Sell-high: minutes per game are flat when less than this far from season. */
  sellHighFlatMinutes: 4,
  /** Sell-high: points per shooting attempt up by at least this much. */
  sellHighShootingGain: 0.03,
  /** Sell-high: at least this share of the categories well above season come from scoring. */
  sellHighScoringShare: 0.5,
  /** Drop: at least this many free agents score higher. */
  dropBetterFreeAgents: 5,
  /**
   * Pickup rankings: a free agent needs at least this many games this season,
   * so one big night can't top the list. FAN-219 didn't test it.
   */
  pickupMinGames: 4,
  /** Swap comparison: how many of the weakest players who can be dropped it tries (FAN-235). */
  swapDrops: 3,
  /** Swap comparison: how many pickups it lists, by their best swap (FAN-235). */
  swapPickups: 5,
  /**
   * Swap comparison: a swap beats keeping the add when it adds at least this
   * much, in the streaming score's unit. That is a little less than one game
   * from a top pickup, so an add is never spent on a rounding-size gain. Set
   * from the saved test reports, not tested on results (FAN-235).
   */
  swapMinGain: 1,
  /** Category in play: a percentage stays open while the gap at pace is at most this. */
  inPlayPercentageGap: 0.05,
} as const;
