import type { AdminPerson } from "@shared/api/admin";
import type { AccessStatus } from "./people-model";

/** One People row as both layouts draw it. */
export interface PersonRow {
  readonly person: AdminPerson;
  readonly status: AccessStatus;
  readonly ticked: boolean;
  /** False for people with access now: changing their end is its own action. */
  readonly tickable: boolean;
  /** Whether the person has a grant whose end can be changed or revoked from here. */
  readonly manageable: boolean;
  /** Revoke is never offered on the admin's own grant: that goes through the runbook. */
  readonly revocable: boolean;
}

/** What a People row can ask for. */
export interface PersonRowActions {
  readonly onTick: (userId: string) => void;
  readonly onChangeEnd: (person: AdminPerson) => void;
  readonly onRevoke: (person: AdminPerson) => void;
}
