import type { BasketballMonsterSource } from "../../services/projections-service";
import type { AgentCallLimit } from "../agent-call-limit";

/** What the projection tools read through for one call: the owner's source and their own call limit. */
export interface ProjectionToolAccess {
  readonly source: BasketballMonsterSource;
  readonly callLimit: AgentCallLimit;
  /** The owner, whose calls the limit counts. */
  readonly userId: string;
}
