import type { DailyPlayer } from "@shared/api/daily-stats-values";
import type { SheetSide } from "@/components/ui/sheet";
import { DetailSheet } from "./DetailSheet";
import { PlayerDetails } from "./PlayerDetails";

interface PlayerDetailSheetProps {
  leagueKey: string;
  /** The player to show; null keeps the sheet closed. */
  player: DailyPlayer | null;
  /** The date the opening screen shows; the injury tag appears only when it is today. */
  viewDate: string;
  /** Up from the bottom on a phone; "right" is the drawer Matchup and Players use from the md breakpoint (FAN-152, FAN-153). */
  side?: SheetSide;
  onClose: () => void;
  onPickLeague: () => void;
}

/** The player details in a sheet that opens over the screen and returns focus to the row on close. */
export function PlayerDetailSheet({
  leagueKey,
  player,
  viewDate,
  side,
  onClose,
  onPickLeague,
}: PlayerDetailSheetProps) {
  return (
    <DetailSheet open={player !== null} side={side} testId="player-detail" onClose={onClose}>
      {player !== null && (
        <PlayerDetails
          leagueKey={leagueKey}
          player={player}
          viewDate={viewDate}
          onPickLeague={onPickLeague}
        />
      )}
    </DetailSheet>
  );
}
