/**
 * Domain models and pure fantasy rules. No I/O, clock or framework imports.
 */

export type { CategoryEntry, CategoryValues, RatioParts, StatTotals } from "./categories";
export {
  categoryEntry,
  categoryParts,
  categoryTotal,
  categoryTotals,
  isPercentage,
  partsOfAll,
} from "./categories";

export type {
  CategoryDirection,
  CategoryMakeup,
  LeagueCategory,
  LeagueSettings,
  TeamRecord,
  TeamRow,
  WeekGames,
  MatchupPairing,
  Scope,
  TeamTable,
} from "./team-table";
export type {
  AddLimit,
  AddUsage,
  CapUsage,
  LeagueRules,
  RosterSlot,
  RosterSlotKind,
  TeamMoves,
  TradeReview,
  WaiverRules,
} from "./league-rules";
export { addUsage, capOf, rosterLimit } from "./league-rules";
export type {
  AddAllowance,
  AddBalance,
  AddBalances,
  AddLimitName,
  UnreadableBalanceReason,
} from "./add-allowance";
export { addAllowance, addBalances } from "./add-allowance";
export {
  percentage,
  competitionRanks,
  categoryRanks,
  scoringSupport,
  tableCompleteness,
} from "./fantasy-rules";
export type { CategoryRanks, ScoringSupport, TableCompleteness } from "./fantasy-rules";
export { compareCategories, opponentOf } from "./views";
export type { CategoryResult, CategoryComparison, Score, TotalsComparison } from "./views";
export type {
  Appearance,
  CountValue,
  Measured,
  MissingKind,
  MissingValue,
  StatLine,
  StatValue,
} from "./stat-value";
export {
  appearance,
  lineOf,
  lineWithGame,
  measured,
  missing,
  missingLine,
  statOf,
  sumLines,
} from "./stat-value";
export type { GameState, LiveProgress } from "./game-state";
export { isLive } from "./game-state";
export type { GamesPlayed, PeriodTotals, PlayerDay, VersusAverage } from "./daily-stats";
export {
  averageThreshold,
  countedGames,
  countedTotals,
  gamesPlayed,
  perGameAverages,
  versusAverage,
} from "./daily-stats";
export {
  addDays,
  datesFrom,
  daysBetween,
  easternStartOf,
  easternTimeOf,
  mondayOf,
  nbaDateOf,
} from "./nba-date";
export type { LoggedGame } from "./recent-form";
export { lastDays, MINUTES_STAT_ID, minutesPerGame, totalsFromGames } from "./recent-form";
export type { ClassTimers, DailyDataset, FreshnessClass, LiveSignal } from "./freshness";
export {
  backedOffInterval,
  followsLineup,
  FRESHNESS_POLICY,
  freshnessClass,
  freshnessOf,
  liveSignal,
  MAX_POLL_INTERVAL_MS,
  UNCONFIRMED_LIVE_WINDOW_MS,
} from "./freshness";
export type {
  Acquisition,
  DraftPick,
  DraftResults,
  MovePlace,
  PlayerMove,
  TeamMove,
} from "./acquisition";
export { latestAcquisition } from "./acquisition";
export type { ColumnPlayer } from "./matchup-day";
export { closestLostCategory, dayCallout, orderForCategory } from "./matchup-day";
export type { WeekBounds, WeekGroup, WeekPlayer } from "./matchup-week";
export {
  countedGamesLabel,
  elapsedDates,
  orderWeekPlayers,
  weekParts,
  weekPlayers,
  weekValue,
} from "./matchup-week";
export type { ScheduleContext, ScheduledGame, TeamSchedule, WeekDay } from "./nba-schedule";
export { localDateOf, NBA_TEAM_COUNT, scheduleByTeam, teamSchedule } from "./nba-schedule";
export type { ScheduleDay, TeamFilter } from "./schedule-filter";
export { needsSchedule, noTeamFits, teamFits } from "./schedule-filter";
export type { SeasonWeeks } from "./season-weeks";
export { seasonWeekScopes } from "./season-weeks";
export type { WeekOutcome, WeekStatus } from "./season-schedule";
export {
  allSeasonWeeks,
  isSeasonWeek,
  pairingFor,
  weekOutcome,
  weekStatus,
} from "./season-schedule";
export type {
  AllPlayRecord,
  AllPlayTable,
  LuckSteps,
  ScoringCategory,
  TeamCategoryValues,
} from "./all-play";
export {
  addRecords,
  luckSteps,
  officialWeekRecords,
  resultsPlayed,
  seasonAllPlay,
  weeklyAllPlay,
  winPercentage,
  winPercentageRanks,
} from "./all-play";
export type { PerGameCategory, TeamGamesValues } from "./per-game";
export { perGameValues, weeklyPerGameAllPlay } from "./per-game";
export type { CountedPeriod, LeagueWeek, SkippedWeek, TeamWeekValues } from "./skipped-weeks";
export {
  countedCategoryRanks,
  countedSeason,
  countedWeek,
  median,
  SKIPPED_WEEK_SHARE,
  isWeekInProgress,
  skippedTeams,
  weekSkips,
} from "./skipped-weeks";
export { officialRecords, seasonPeriod, teamValues, weekPeriod } from "./league-period";
export type { FilledPage, FillResult, ListPage, PageCursor } from "./page-fill";
export { FIRST_PAGE, fillPage, MAX_YAHOO_PAGES, PLAYER_PAGE_SIZE } from "./page-fill";
export { OTHERS_TEXT_MAX, othersText, visibleText } from "./others-text";
export { familyNameOf, normalizeNbaTeam, normalizePlayerName } from "./player-names";
export { addTotals, projectedTotals } from "./projected-totals";
export type { SlateDate, SlateMatchup, TeamGameDates } from "./slate-date";
export { slateDateOf } from "./slate-date";
export type {
  DiffLabel,
  DiffNews,
  Move,
  PlayerChange,
  ProjectionDiff,
  ProjectionPlayer,
  ProjectionRow,
  StatMover,
} from "./projection-diff";
export {
  biggestMovers,
  diffLabel,
  diffNews,
  diffProjections,
  hasPlayerNews,
  teamsTouched,
} from "./projection-diff";
export type {
  ChangeKind,
  CheckGap,
  CheckOutcome,
  GameTiming,
  ProjectionChange,
  SlateGame,
  TimelineCheck,
  TimelineSnapshot,
} from "./projection-timeline";
export { checkGaps, easternDayOf, projectionChanges, tipOffTimings } from "./projection-timeline";
export type { Baselines } from "./projection-baselines";
export { baselinesBefore, RECENT_GAMES } from "./projection-baselines";
export type {
  BaselineComparison,
  CategoryAccuracy,
  GamePrediction,
  JudgedGame,
  ProjectedGameLine,
  ProjectionAccuracy,
  SatOutGame,
  SatOutRate,
  StatAccuracy,
  UnprojectedGame,
  UnprojectedReason,
} from "./projection-accuracy";
export { judgeProjections, SMALL_SAMPLE_GAMES } from "./projection-accuracy";
export type {
  CategoryScale,
  CategoryScores,
  PickupRanking,
  PlayerPeriod,
  RankedPlayer,
  RankedStream,
  ScoringPool,
  StreamingWeek,
  UnrankedPlayer,
  UnrankedReason,
} from "./pickup-ranking";
export {
  bestFirst,
  holdScores,
  oneGameScore,
  playerScore,
  rankHolds,
  rankStreams,
  scoringPool,
  streamScores,
} from "./pickup-ranking";
export { REPORT_CUTOFFS, REPORT_RULES_VERSION } from "./report-cutoffs";
export type { Check, CheckResult } from "./report-check";
export { checked } from "./report-check";
export type {
  BlowoutNumbers,
  CauseFinding,
  CauseName,
  FoulsAndStart,
  FoulTroubleNumbers,
  MinutesTrendNumbers,
  NormalMinutes,
  ReportGame,
  RoleChangeNumbers,
} from "./report-minutes";
export {
  blowoutCheck,
  findCause,
  foulTroubleCheck,
  minutesOf,
  minutesTrendCheck,
  normalMinutes,
  previousGame,
  roleChangeCauseCheck,
  roleChangeCheck,
} from "./report-minutes";
export type {
  RotationFindings,
  RotationPlayer,
  StartedOn,
  TeammateOutNumbers,
} from "./report-rotations";
export { latestGameDate, rotationFindings, rotationOn, teammateOutCheck } from "./report-rotations";
export { shootingEfficiency } from "./shooting-efficiency";
export type { ComparedStat, Shade, UnusualGame } from "./unusual-game";
export { attemptsShownWith, recentBaseline, unusualGame } from "./unusual-game";
export type { ShootingForm } from "./hot-shooting";
export { isShootingHot } from "./hot-shooting";
export type { TopStat } from "./top-shares";
export { topShares } from "./top-shares";
export type { AheadGames, CategoryDiff, CountedGame, WeekDiff, WeekSide } from "./week-diff";
export { weekDiff } from "./week-diff";
export type { DatedGame } from "./report-day";
export { lastFinishedDay } from "./report-day";
export type { PlayerFindings, ReportedPlayer } from "./report-player";
export { playerFindings, reportLast14 } from "./report-player";
export type {
  CategoryInPlayNumbers,
  StarterPace,
  TeamPace,
  TeamPaceNumbers,
} from "./report-category";
export { categoryInPlayCheck, teamPerGame } from "./report-category";
export type { LineupPlayer, OpenSlots } from "./open-slots";
export type {
  BeforeAfter,
  TeamStatTotals,
  Trade,
  TradeCategory,
  TradeComparison,
  TradedPlayerScore,
  TradeEvaluation,
  TradeLeague,
  TradeOutcome,
  TradePeriod,
  TradeSide,
  TradeTeam,
  TradeUnknownReason,
} from "./trade-evaluation";
export { evaluateTrade, TRADE_RULES } from "./trade-evaluation";
export { mayPlay, openSlots, startersInOrder } from "./open-slots";
export type { LineupGamesPlayer, LineupWeek, WeekLock } from "./lineup-games";
export { gamesThatFit } from "./lineup-games";
export type { LineupDays, ProjectionGap, SnapshotPlayer, TeamSnapshot } from "./week-projection";
export type { CategoryForecast, ForecastGap, WeekForecast, WeekSnapshot } from "./win-forecast";
export { forecastWeek } from "./win-forecast";
export { addedTotals, forecastWith, gameStrengths, gameValue, winsAdded } from "./win-additions";
export type {
  GainByAdds,
  LeftOutPlayer,
  StreamCandidate,
  StreamingInput,
  StreamingOrder,
  StreamLeftOutReason,
  StreamPlan,
} from "./streaming-order";
export { planStreaming } from "./streaming-order";
