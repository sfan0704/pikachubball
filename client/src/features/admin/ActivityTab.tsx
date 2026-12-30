import { useAdminActivity, useAdminPeople } from "@/api/admin-hooks";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { describeError } from "@/features/league/error-screens";
import { activityLines } from "./people-model";

/** The last 100 admin actions, newest first, naming people as People does. */
export function ActivityTab() {
  const activity = useAdminActivity(true);
  // Everyone, so actions about people outside any league picked still have names.
  const people = useAdminPeople(null);
  const failure = activity.error ?? people.error;
  if (failure) {
    return (
      <div className="space-y-2">
        <p role="alert" className="text-sm text-destructive">
          {describeError(failure).message}
        </p>
        <Button
          variant="outline"
          className="h-11"
          onClick={() => {
            void activity.refetch();
            void people.refetch();
          }}
        >
          Try again
        </Button>
      </div>
    );
  }
  if (!activity.data || !people.data) {
    return <Skeleton className="h-40 w-full" />;
  }
  const lines = activityLines(activity.data.activity, people.data.people);
  if (lines.length === 0) {
    return <p className="text-sm text-muted-foreground">No changes yet.</p>;
  }
  return (
    <ul
      className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card"
      data-testid="activity-list"
    >
      {lines.map((line) => (
        <li key={line.key} className="px-4 py-3">
          <p className="font-semibold">{line.title}</p>
          <p className="text-sm text-muted-foreground">{line.detail}</p>
        </li>
      ))}
    </ul>
  );
}
