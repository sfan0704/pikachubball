import { describe, expect, it, vi } from "vitest";
import type { DailyStatsSource } from "../../../server/fantasy/daily-stats-source";
import { getFoulsAndStarts } from "../../../server/services/daily-stats-service";
import { fixedClock } from "../../support/clock";

const LEAGUE = "478.l.100001";
const NOW = "2026-12-30T15:00:00.000Z";

function accessFor(owned: boolean) {
  const read = vi.fn(async (_league: string, date: string) => ({ date, players: [] }));
  const source = { getFoulsAndStarts: read } as unknown as DailyStatsSource;
  return {
    read,
    access: { storage: { ownsLeague: async () => owned }, source, clock: fixedClock(NOW) },
  };
}

describe("getFoulsAndStarts", () => {
  it("reads the date for a league the user has, stamped with the time", async () => {
    const { access, read } = accessFor(true);

    expect(await getFoulsAndStarts(access, LEAGUE, "2026-12-29", ["478.p.1"])).toEqual({
      date: "2026-12-29",
      players: [],
      fetchedAt: NOW,
    });
    expect(read).toHaveBeenCalledWith(LEAGUE, "2026-12-29", ["478.p.1"]);
  });

  it("refuses another user's league before any read", async () => {
    const { access, read } = accessFor(false);

    await expect(
      getFoulsAndStarts(access, LEAGUE, "2026-12-29", ["478.p.1"])
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(read).not.toHaveBeenCalled();
  });
});
