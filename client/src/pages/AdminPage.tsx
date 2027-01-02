import { useMemo } from "react";
import { Link, Redirect } from "wouter";
import { useLeagues, useMe } from "@/api/hooks";
import { Skeleton } from "@/components/ui/skeleton";
import { AdminConsole, type AdminTab } from "@/features/admin/AdminConsole";
import { ScreenNav } from "@/features/daily-stats/ScreenNav";
import { availableScreens } from "@/features/league/screens";
import { resolveSelection } from "@/features/league/selection";
import { AppShell } from "@/features/shell/AppShell";
import { ShellSlot } from "@/features/shell/shell-slots";
import NotFound from "./NotFoundPage";
import { SignInErrorScreen } from "@/features/league/ErrorScreen";
import { isApiError } from "@/api/errors";

/** From md, the screen tabs lead back to the admin's league; a phone has none here. */
function BackToScreens() {
  const me = useMe();
  const leagues = useLeagues();
  const features = me.data?.features;
  const screens = useMemo(() => (features ? availableScreens(features) : []), [features]);
  const selection =
    me.data && leagues.data
      ? resolveSelection(null, leagues.data.leagues, me.data.preferences, screens)
      : null;
  return selection && screens.length > 1 ? (
    <ScreenNav selection={selection} screens={screens} current={null} phone={false} />
  ) : null;
}

/**
 * `/admin` and `/admin/activity`: the owner's console, in the app shell. To
 * anyone but the admin it is the not-found page, as if it didn't exist; the
 * API answers them NOT_FOUND too.
 */
export default function AdminPage({ tab }: { tab: AdminTab }) {
  const me = useMe();
  const leagues = useLeagues();
  if (me.isPending) {
    return <Skeleton className="m-4 h-8 w-48" />;
  }
  // Cached data outlives a failed refetch; never act on stale admin status.
  if (isApiError(me.error, "UNAUTHORIZED")) {
    return <Redirect to="/auth" />;
  }
  if (me.error) {
    return (
      <div className="mx-auto w-full max-w-md p-4">
        <SignInErrorScreen error={me.error} onRetry={() => void me.refetch()} />
      </div>
    );
  }
  if (!me.data?.isAdmin) {
    return <NotFound />;
  }
  return (
    <AppShell>
      <ShellSlot name="league">
        <Link
          href="/"
          className="block truncate rounded-md text-base font-bold focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring md:text-xl"
        >
          Pikachu
        </Link>
      </ShellSlot>
      <ShellSlot name="context">
        <span>Admin</span>
      </ShellSlot>
      <BackToScreens />
      <AdminConsole tab={tab} selfId={me.data.user.id} leagues={leagues.data?.leagues ?? []} />
    </AppShell>
  );
}
