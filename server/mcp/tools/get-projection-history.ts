import { z } from "zod";
import {
  dateSchema,
  leagueKeySchema,
  playerKeySchema,
} from "../../../shared/api/daily-stats-values";
import { AGENT_RULES, defineTool, type ToolContext } from "../agent-tool";
import type { SnapshotChoice } from "../projection-accuracy-games";
import {
  ACCURACY_VIEW,
  MAX_ACCURACY_DATES,
  MAX_LISTED_PLAYERS,
  projectionAccuracy,
} from "./projection-accuracy-view";
import {
  CHANGES_VIEW,
  MAX_DETAIL_DAYS,
  projectionChangesReport,
  type Detail,
} from "./projection-changes-view";
import { refuseInputs } from "./view-inputs";

/** The input `get_projection_history` takes: `detail` for changes only, `snapshot` and `playerKeys` for accuracy only. */
interface HistoryInput {
  readonly leagueKey: string;
  readonly view: "changes" | "accuracy";
  readonly from?: string;
  readonly to?: string;
  readonly detail?: Detail;
  readonly snapshot?: SnapshotChoice;
  readonly playerKeys?: string[];
}

async function projectionHistory(input: HistoryInput, context: ToolContext): Promise<object> {
  if (input.view === "changes") {
    refuseInputs(input.view, input, ["snapshot", "playerKeys"]);
    return projectionChangesReport({ ...input, detail: input.detail ?? "summary" }, context);
  }
  refuseInputs(input.view, input, ["detail"]);
  return projectionAccuracy({ ...input, snapshot: input.snapshot ?? "lastBeforeTipOff" }, context);
}

/** `get_projection_history`: when the owner's saved Basketball Monster file changed, or how accurate it was. */
export const getProjectionHistoryTool = defineTool({
  name: "get_projection_history",
  title: "Get Basketball Monster projection history",
  description:
    "The user's saved Basketball Monster daily projections, looked back on. view changes: when " +
    "the file changed, day by day. view accuracy: how close it came to what players did. It " +
    "reads the copies Pikachu saves at each check (check_basketball_monster_projections), which " +
    "start the evening of 2026-12-27, US Eastern; for tonight's projections use " +
    "get_projections. They are the user's personal subscription data: never share them. " +
    `View changes: ${CHANGES_VIEW}View accuracy: ${ACCURACY_VIEW}${AGENT_RULES}`,
  input: {
    leagueKey: leagueKeySchema.describe(
      "One of the user's leagues, from list_leagues; its rostered players give the NBA schedule (changes) or are the players judged (accuracy)"
    ),
    view: z
      .enum(["changes", "accuracy"])
      .describe("changes: when the file changed; accuracy: how close it came"),
    from: dateSchema
      .optional()
      .describe(
        "First US Eastern date, YYYY-MM-DD; when left out, 6 days before `to` for changes, " +
          `${MAX_ACCURACY_DATES - 1} days before it for accuracy`
      ),
    to: dateSchema
      .optional()
      .describe(
        "Last US Eastern date, YYYY-MM-DD; when left out, today for changes, yesterday for accuracy"
      ),
    detail: z
      .enum(["summary", "players"])
      .optional()
      .describe(
        `changes only: summary (the default), or players for every player's moves (at most ${MAX_DETAIL_DAYS} days)`
      ),
    snapshot: z
      .enum(["lastBeforeTipOff", "firstOfSlate"])
      .optional()
      .describe("accuracy only: which saved file is judged; lastBeforeTipOff when left out"),
    playerKeys: z
      .array(playerKeySchema)
      .min(1)
      .max(MAX_LISTED_PLAYERS)
      .optional()
      .describe(
        `accuracy only: up to ${MAX_LISTED_PLAYERS} more players to judge besides everyone rostered, such as free agents`
      ),
  },
  run: projectionHistory,
});
