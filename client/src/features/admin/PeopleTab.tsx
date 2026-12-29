import { useMemo, useState } from "react";
import type { AdminPerson } from "@shared/api/admin";
import type { UserLeague } from "@shared/api/leagues";
import { useAdminPeople } from "@/api/admin-hooks";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useBreakpoint } from "@/hooks/useBreakpoint";
import { describeError } from "@/features/league/error-screens";
import { GrantDialog } from "./GrantDialog";
import { PeopleList } from "./PeopleList";
import { PeopleTable } from "./PeopleTable";
import { GrantBar, PeopleToolbar } from "./PeopleToolbar";
import { PersonDialog } from "./PersonDialog";
import { RevokeConfirm } from "./RevokeConfirm";
import {
  accessStatus,
  agentGrant,
  canTick,
  easternDate,
  filterPeople,
  tickAll,
  tickedInView,
  toggleTicked,
  type PeopleFilter,
} from "./people-model";
import type { PersonRow, PersonRowActions } from "./people-row";

/** Who the People tab is for and what it can pick from. */
export interface PeopleTabProps {
  /** The admin's own account: their grant is never revoked from here. */
  readonly selfId: string;
  readonly leagueKey: string | null;
  /** The admin's own leagues, for the league picker. */
  readonly leagues: readonly UserLeague[];
  readonly onPickLeague: (leagueKey: string | null) => void;
  readonly now: number;
}

function toRows(
  people: readonly AdminPerson[],
  ticked: readonly string[],
  selfId: string,
  now: number
): PersonRow[] {
  return people.map((person) => ({
    person,
    status: accessStatus(person, now),
    ticked: ticked.includes(person.userId),
    tickable: canTick(person, now),
    manageable: agentGrant(person) !== undefined && person.userId !== selfId,
    revocable: person.userId !== selfId,
  }));
}

/** The People tab's dialogs: who is being granted, changed or revoked. */
function usePeopleDialogs() {
  const [granting, setGranting] = useState<readonly string[] | null>(null);
  const [changing, setChanging] = useState<AdminPerson | null>(null);
  const [revoking, setRevoking] = useState<AdminPerson | null>(null);
  return { granting, setGranting, changing, setChanging, revoking, setRevoking };
}

function PeopleBody({
  people,
  rows,
  actions,
  onTickAll,
  phone,
}: {
  phone: boolean;
  people: ReturnType<typeof useAdminPeople>;
  rows: readonly PersonRow[];
  actions: PersonRowActions;
  onTickAll: () => void;
}) {
  if (people.isPending) {
    return <Skeleton className="h-64 w-full" />;
  }
  if (people.error) {
    return (
      <div className="space-y-2">
        <p role="alert" className="text-sm text-destructive">
          {describeError(people.error).message}
        </p>
        <Button variant="outline" className="h-11" onClick={() => void people.refetch()}>
          Try again
        </Button>
      </div>
    );
  }
  if (rows.length === 0) {
    return <p className="text-sm text-muted-foreground">Nobody here.</p>;
  }
  return phone ? (
    <PeopleList rows={rows} actions={actions} onTickAll={onTickAll} />
  ) : (
    <PeopleTable rows={rows} actions={actions} onTickAll={onTickAll} />
  );
}

/** The grant, change-end and revoke dialogs, one open at a time. */
function PeopleDialogs({
  dialogs,
  selfId,
  now,
  onGranted,
}: {
  dialogs: ReturnType<typeof usePeopleDialogs>;
  selfId: string;
  now: number;
  onGranted: () => void;
}) {
  const today = easternDate(now);
  return (
    <>
      <GrantDialog
        userIds={dialogs.granting}
        today={today}
        onOpenChange={(open) => !open && dialogs.setGranting(null)}
        onGranted={() => {
          dialogs.setGranting(null);
          onGranted();
        }}
      />
      <PersonDialog
        person={dialogs.changing}
        status={dialogs.changing ? accessStatus(dialogs.changing, now) : "none"}
        today={today}
        canRevoke={dialogs.changing?.userId !== selfId}
        onOpenChange={(open) => !open && dialogs.setChanging(null)}
        onRevoke={(person) => {
          dialogs.setChanging(null);
          dialogs.setRevoking(person);
        }}
      />
      <RevokeConfirm
        person={dialogs.revoking}
        onOpenChange={(open) => !open && dialogs.setRevoking(null)}
        onRevoked={() => dialogs.setRevoking(null)}
      />
    </>
  );
}

/**
 * Every Pikachu account, or the people in one of the admin's leagues: tick
 * people and Grant agent tools, or change or revoke one person's grant.
 */
export function PeopleTab({ selfId, leagueKey, leagues, onPickLeague, now }: PeopleTabProps) {
  const people = useAdminPeople(leagueKey);
  const phone = useBreakpoint() === "phone";
  const [filter, setFilter] = useState<PeopleFilter>("all");
  const [ticked, setTicked] = useState<readonly string[]>([]);
  const dialogs = usePeopleDialogs();
  const visible = useMemo(
    () => filterPeople(people.data?.people ?? [], filter, now),
    [people.data, filter, now]
  );
  const shownTicked = tickedInView(ticked, visible);
  const rows = toRows(visible, shownTicked, selfId, now);
  const actions: PersonRowActions = {
    onTick: (userId) => setTicked(toggleTicked(shownTicked, userId)),
    onChangeEnd: dialogs.setChanging,
    onRevoke: dialogs.setRevoking,
  };
  const openGrant = () => dialogs.setGranting(shownTicked);
  return (
    <div className="space-y-4 pb-20 md:pb-0">
      <PeopleToolbar
        filter={filter}
        onFilter={setFilter}
        leagueKey={leagueKey}
        leagues={leagues}
        onPickLeague={onPickLeague}
        ticked={phone ? null : shownTicked.length}
        onGrant={openGrant}
      />
      <PeopleBody
        phone={phone}
        people={people}
        rows={rows}
        actions={actions}
        onTickAll={() => setTicked(tickAll(visible, shownTicked, now))}
      />
      {phone && (
        <GrantBar
          count={shownTicked.length}
          onGrant={openGrant}
          className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-card px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]"
        />
      )}
      <PeopleDialogs dialogs={dialogs} selfId={selfId} now={now} onGranted={() => setTicked([])} />
    </div>
  );
}
