import { useLocation, useSearch } from "wouter";
import type { UserLeague } from "@shared/api/leagues";
import { LinkBar } from "@/features/daily-stats/LinkBar";
import { useNow } from "@/features/league/useNow";
import { ActivityTab } from "./ActivityTab";
import { PeopleTab } from "./PeopleTab";

/** The console's two tabs, each its own address so refresh and back keep it. */
export type AdminTab = "people" | "activity";

/** The console's address for a tab, keeping the league picked. */
export function adminPath(tab: AdminTab, leagueKey: string | null): string {
  const base = tab === "activity" ? "/admin/activity" : "/admin";
  return leagueKey === null ? base : `${base}?league=${encodeURIComponent(leagueKey)}`;
}

/** The admin console: People and Activity, with the picked league in the address. */
export function AdminConsole({
  tab,
  selfId,
  leagues,
}: {
  tab: AdminTab;
  selfId: string;
  /** The admin's own leagues. */
  leagues: readonly UserLeague[];
}) {
  const [, navigate] = useLocation();
  const picked = new URLSearchParams(useSearch()).get("league");
  // Only one of the admin's own leagues; anything else in the address shows everyone.
  const leagueKey = leagues.some((league) => league.leagueKey === picked) ? picked : null;
  const now = useNow();
  return (
    <div className="mx-auto max-w-[1180px] space-y-4">
      <div className="md:w-[28rem]">
        <LinkBar
          label="Admin"
          testId="admin-tabs"
          items={[
            {
              key: "people",
              label: "People",
              href: adminPath("people", leagueKey),
              current: tab === "people",
            },
            {
              key: "activity",
              label: "Activity",
              href: adminPath("activity", leagueKey),
              current: tab === "activity",
            },
          ]}
        />
      </div>
      {tab === "people" ? (
        <PeopleTab
          selfId={selfId}
          leagueKey={leagueKey}
          leagues={leagues}
          onPickLeague={(next) => navigate(adminPath("people", next))}
          now={now}
        />
      ) : (
        <ActivityTab />
      )}
    </div>
  );
}
