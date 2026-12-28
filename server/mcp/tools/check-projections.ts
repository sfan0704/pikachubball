import type { AgentCheckResult, AgentProjectionCheck } from "../../services/agent-projection-check";
import { AGENT_CHECK_MIN_GAP_MS } from "../../services/agent-projection-check";
import { defineTool } from "../agent-tool";

/** What each recorded outcome is called in the tool's answer. */
const RESULT_NAMES = {
  saved: "changed",
  unchanged: "unchanged",
  link_rejected: "link-rejected",
  unavailable: "unavailable",
  format_rejected: "format-changed",
} as const;

function answer(result: AgentCheckResult) {
  if (!result.ran) {
    return { result: result.outcome, retryAfterSeconds: result.retryAfterSeconds };
  }
  return { result: RESULT_NAMES[result.outcome], checkedAt: result.checkedAt };
}

/**
 * `check_basketball_monster_projections`: the owner's agent asks Pikachu to fetch their Basketball
 * Monster daily file now and keep a copy if it changed (FAN-192). The only tool
 * that saves anything, and only to the owner's own projection history.
 */
export function checkProjectionsTool(check: Pick<AgentProjectionCheck, "run">) {
  return defineTool({
    name: "check_basketball_monster_projections",
    title: "Check for new Basketball Monster projections",
    savesData: true,
    description:
      "Fetches the user's Basketball Monster daily projections file now and saves a private " +
      "copy in Pikachu's projection history if it changed since the last copy; returns no " +
      "projection data. Meant to run on a schedule (every 30 minutes). result is changed, " +
      "unchanged, checked-recently (another check ran in the last " +
      `${AGENT_CHECK_MIN_GAP_MS / 60_000} minutes; nothing was fetched, try after ` +
      "retryAfterSeconds), unavailable (Basketball Monster didn't answer; the next run retries), " +
      "link-rejected (tell the user to update their projections link in Pikachu) or " +
      "format-changed (tell the user Pikachu needs an update). It changes nothing in Yahoo, " +
      "Basketball Monster or the user's leagues.",
    input: {},
    async run() {
      return answer(await check.run());
    },
  });
}
