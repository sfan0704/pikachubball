import { describe, expect, it, vi } from "vitest";
import type { FantasyDataSource } from "../../../../server/fantasy/fantasy-data-source";
import { getLeagueRules } from "../../../../server/services/league-scope-service";

function dataSource(): FantasyDataSource {
  return {
    listLeagues: vi.fn(),
    getSeason: vi.fn(),
    getWeek: vi.fn(),
    getLeagueRules: vi.fn(async () => ({ leagueKey: "466.l.1" }) as never),
  };
}

describe("getLeagueRules", () => {
  it("reads the rules of one of the user's leagues", async () => {
    const source = dataSource();
    await getLeagueRules({ ownsLeague: async () => true }, source, "466.l.1");
    expect(source.getLeagueRules).toHaveBeenCalledExactlyOnceWith("466.l.1");
  });

  it("never calls Yahoo for another league", async () => {
    const source = dataSource();
    await expect(
      getLeagueRules({ ownsLeague: async () => false }, source, "466.l.2")
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(source.getLeagueRules).not.toHaveBeenCalled();
  });
});
