import type { TeamTable } from "@shared/domain";
import { InfoDialog, InfoTerms } from "./InfoDialog";
import { explanationItems } from "./league-explanation-model";
import { useLeagueAllPlay } from "./useLeagueAllPlay";

/** The period's table and whose numbers the ⓘ shows. */
export interface ExplainedLeague {
  table: TeamTable;
  leagueKey: string;
  myTeamKey: string;
}

/** The terms with the viewer's numbers; mounted only while the ⓘ is open, so all-play loads only then. */
function TermsWithNumbers({ league }: { league: ExplainedLeague }) {
  const allPlay = useLeagueAllPlay(league.table, league.leagueKey);
  return <InfoTerms items={explanationItems(league.table, allPlay.period, league.myTeamKey)} />;
}

/**
 * League's ⓘ, next to the period picker: the one place W–L–T, all-play,
 * luck and category ranks are explained, each with the viewer's own numbers.
 * Pass a null league while the period's table loads; the terms then show alone.
 */
export function LeagueExplanation({ league }: { league: ExplainedLeague | null }) {
  return (
    <InfoDialog
      title="How to read League"
      description="What W–L–T, all-play, luck and category ranks mean, with your numbers."
    >
      {league === null ? (
        <InfoTerms items={explanationItems(null, null, "")} />
      ) : (
        <TermsWithNumbers league={league} />
      )}
      <p className="text-sm text-muted-foreground">
        Tied teams share a rank and the next one is skipped (1, 1, 3).
      </p>
    </InfoDialog>
  );
}
