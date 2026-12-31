import type { ReportedPlayer } from "@shared/api/daily-report";
import { NAME_BUTTON } from "./name-button";
import { NoteLine, ReportCard, ReportHeading } from "./ReportCard";
import type { Note } from "./report-text";
import { dropNote, playersToWeigh, type WeekReport } from "./week-report";

const DROPS_WAIT: Note = {
  tag: "Drops not checked yet",
  text: "Choose your punts first: free agents are compared without them.",
};

const DROPS_LOADING: Note = { tag: "Checking drops", text: "Comparing with your new punts…" };

interface WeighCardProps {
  players: readonly ReportedPlayer[];
  /** The drop checks; null until the user has chosen punts, "loading" while new ones are compared. */
  drops: WeekReport["dropSignals"] | "loading" | null;
  onOpenPlayer: (playerKey: string) => void;
}

function dropLine(drops: WeighCardProps["drops"]): Note | null {
  if (drops === null) {
    return DROPS_WAIT;
  }
  return drops === "loading" ? DROPS_LOADING : dropNote(drops);
}

/** "Your players to weigh": who has a minutes trend, a sell-high signal or a drop signal, in one sentence each. */
export function WeighCard({ players, drops, onOpenPlayer }: WeighCardProps) {
  const weighed = playersToWeigh(players, Array.isArray(drops) ? drops : []);
  const last = dropLine(drops);
  return (
    <ReportCard label="Your players to weigh">
      <ReportHeading>Your players to weigh</ReportHeading>
      <ul className="divide-y" data-testid="report-weigh">
        {weighed.map(({ playerKey, name, notes, hasDetails }) => (
          <li key={playerKey} className="flex flex-col items-start gap-0.5 py-2.5">
            {hasDetails ? (
              <button type="button" className={NAME_BUTTON} onClick={() => onOpenPlayer(playerKey)}>
                {name}
              </button>
            ) : (
              <span className="text-[0.8125rem] font-semibold">{name}</span>
            )}
            {notes.map((note) => (
              <NoteLine key={note.tag} note={note} />
            ))}
          </li>
        ))}
        {last && (
          <li className="py-2.5 last:pb-0">
            <NoteLine note={last} />
          </li>
        )}
      </ul>
    </ReportCard>
  );
}
