import { describeError } from "@/features/league/error-screens";

/** Why an admin change failed, in the app's own words; nothing while it hasn't. */
export function ErrorLine({ error }: { error: unknown }) {
  if (!error) {
    return null;
  }
  return (
    <p role="alert" className="text-sm text-destructive">
      {describeError(error).message}
    </p>
  );
}
