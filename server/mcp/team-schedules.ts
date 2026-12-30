/** Each NBA team's games this scoring week, for tools that weigh games left. */
import { scheduleByTeam, type TeamSchedule } from "../../shared/domain";
import { getSchedule, getWeeks, type DailyStatsAccess } from "../services/daily-stats-service";

/** Each NBA team's games this scoring week, tonight and tomorrow; empty outside a scoring week. */
export async function teamSchedules(access: DailyStatsAccess, leagueKey: string, today: string) {
  const [schedule, weeks] = await Promise.all([
    getSchedule(access, leagueKey),
    getWeeks(access, leagueKey),
  ]);
  const week = weeks.weeks.find(({ start, end }) => start <= today && today <= end);
  const byTeam: ReadonlyMap<string, TeamSchedule> = week
    ? scheduleByTeam(schedule.teams, {
        now: access.clock.now(),
        timeZone: "America/New_York",
        week,
      })
    : new Map();
  return { byTeam, fetchedAt: [schedule.fetchedAt, weeks.fetchedAt] };
}
