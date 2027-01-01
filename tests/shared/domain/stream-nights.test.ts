import { describe, expect, it } from "vitest";
import { nightsFor, openNights } from "../../../shared/domain/stream-nights";
import {
  buildSnapshot,
  clock,
  DAYS,
  snapshotPlayer,
  totalsOf,
  TWO_SLOTS,
} from "../../support/week-forecast";

const SAME_DAY = { addsCountSameDay: true } as const;
const datesOf = (nights: ReturnType<typeof openNights>) => nights?.map(({ date }) => date);
const withPlayers = (...players: ReturnType<typeof snapshotPlayer>[]) =>
  buildSnapshot({ mine: { counted: totalsOf({}), players } });

describe("openNights", () => {
  it("leaves out a night the user's own players fill", () => {
    // The guard and the big both play on the second day, and there are two slots.
    expect(datesOf(openNights(buildSnapshot(), SAME_DAY))).toEqual([DAYS[0], DAYS[2], DAYS[3]]);
  });

  it("counts tonight only when the league counts an add the same day", () => {
    const nights = openNights(buildSnapshot(), { addsCountSameDay: null });
    expect(datesOf(nights)).toEqual([DAYS[2], DAYS[3]]);
  });

  it("keeps a slot for a player whose game has begun, tonight only", () => {
    const started = (playerKey: string) =>
      snapshotPlayer({
        playerKey,
        startedToday: { slot: "Util", live: clock(2, "3:00") },
      });
    const nights = openNights(withPlayers(started("a"), started("b")), SAME_DAY);
    expect(datesOf(nights)).toEqual(DAYS.slice(1));
  });

  it("gives an injured player's slot away and a doubtful one's not", () => {
    const tagged = (playerKey: string, designation: string) =>
      snapshotPlayer({ playerKey, designation, dates: [DAYS[1]] });
    const full = openNights(withPlayers(tagged("a", "GTD"), tagged("b", "Q")), SAME_DAY);
    expect(datesOf(full)).not.toContain(DAYS[1]);
    const open = openNights(withPlayers(tagged("a", "GTD"), tagged("b", "INJ")), SAME_DAY);
    expect(datesOf(open)).toContain(DAYS[1]);
  });

  it("is unknown when a starting slot is", () => {
    const rosterSlots = [...TWO_SLOTS, { position: "X", count: 1, kind: "starting", fits: null }];
    const snapshot = buildSnapshot({ rosterSlots } as Parameters<typeof buildSnapshot>[0]);
    expect(openNights(snapshot, SAME_DAY)).toBeNull();
  });
});

describe("nightsFor", () => {
  const nights = DAYS.map((date, index) => ({ date, positions: index === 0 ? ["C"] : ["G", "C"] }));
  const guard = { positions: ["G"], dates: DAYS, clearsOn: null };

  it("needs a game and a slot that fits", () => {
    expect(nightsFor(nights, guard)).toEqual(DAYS.slice(1));
    expect(nightsFor(nights, { ...guard, dates: [DAYS[0], DAYS[3]] })).toEqual([DAYS[3]]);
  });

  it("starts a waiver player on the day they clear", () => {
    expect(nightsFor(nights, { ...guard, clearsOn: DAYS[2] })).toEqual(DAYS.slice(2));
  });
});
