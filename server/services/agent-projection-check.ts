import type {
  CollectorResult,
  ProjectionCheckClaims,
  ProjectionCollector,
} from "./projection-collector";

/** The least time between two checks the owner's agent starts, across every server instance. */
export const AGENT_CHECK_MIN_GAP_MS = 5 * 60_000;

/** What an agent-started check found; `checked-recently` means nothing was fetched. */
export type AgentCheckResult =
  | (CollectorResult & { readonly ran: true })
  | {
      readonly ran: false;
      readonly outcome: "checked-recently";
      readonly retryAfterSeconds: number;
    };

/** What an agent-started check needs. */
export interface AgentProjectionCheckDependencies {
  readonly ownerId: string;
  readonly collector: Pick<ProjectionCollector, "check">;
  readonly claims: ProjectionCheckClaims;
}

/**
 * The projections check the owner's agent starts on its own schedule
 * (FAN-192), so no timer outside Pikachu is needed. It is the timer's check,
 * recorded as started by the agent; a claim in the database lets at most one
 * run every few minutes, however often and from however many instances it is
 * called, so the download link is never hammered.
 */
export class AgentProjectionCheck {
  constructor(private readonly dependencies: AgentProjectionCheckDependencies) {}

  /** Runs a check unless the agent ran one within the gap, and says what happened. */
  async run(): Promise<AgentCheckResult> {
    const { claims, collector, ownerId } = this.dependencies;
    if (!(await claims.claimAgentCheck(ownerId, AGENT_CHECK_MIN_GAP_MS))) {
      return {
        ran: false,
        outcome: "checked-recently",
        retryAfterSeconds: AGENT_CHECK_MIN_GAP_MS / 1000,
      };
    }
    return { ran: true, ...(await collector.check("agent")) };
  }
}
