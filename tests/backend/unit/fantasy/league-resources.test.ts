import { describe, expect, it, vi } from "vitest";
import {
  YahooLeagueResources,
  type YahooRequester,
} from "../../../../server/fantasy/league-resources";
import {
  YahooRateLimitedError,
  YahooReconnectRequiredError,
} from "../../../../server/fantasy/yahoo/yahoo-request-policy";
import { failureLogFields } from "../../../../server/http/failure-log-fields";

const LEAGUE = "466.l.100000";

/** Resources whose Yahoo answers every call with `failure`. */
function refusing(failure: unknown): YahooLeagueResources {
  const requester: YahooRequester = {
    get: vi.fn(async () => {
      throw failure;
    }),
  };
  return new YahooLeagueResources(async () => requester);
}

describe("YahooLeagueResources Yahoo refusals (FAN-264)", () => {
  it.each([
    [400, "NOT_FOUND"],
    [404, "NOT_FOUND"],
    [403, "YAHOO_UNAVAILABLE"],
    [418, "YAHOO_UNAVAILABLE"],
  ])("maps a Yahoo %i to %s on every resource", async (status, code) => {
    const resources = refusing({ response: { status } });

    await expect(resources.getUserTeams()).rejects.toMatchObject({ code });
    await expect(resources.getUserLeagues()).rejects.toMatchObject({ code });
    await expect(resources.getSeasonStandings(LEAGUE)).rejects.toMatchObject({ code });
    await expect(resources.getCurrentWeekScoreboard(LEAGUE)).rejects.toMatchObject({ code });
    await expect(resources.getPastWeekScoreboard(LEAGUE, 1)).rejects.toMatchObject({ code });
  });

  it("keeps Yahoo's status on the log fields through the cause", async () => {
    const failure = await refusing({ response: { status: 403 } })
      .getSeasonStandings(LEAGUE)
      .catch((error: unknown) => error);

    expect(failureLogFields(failure)).toEqual({
      code: "YAHOO_UNAVAILABLE",
      providerStatus: 403,
    });
  });

  it.each([
    ["a dead grant", new YahooReconnectRequiredError()],
    ["rate limiting", new YahooRateLimitedError(30)],
    ["a raw 401", { response: { status: 401 } }],
    ["a raw 429", { response: { status: 429 } }],
    ["a raw 500", { response: { status: 500 } }],
    ["a storage failure", new Error("database exploded")],
  ])("passes %s through unmapped", async (_case, failure) => {
    await expect(refusing(failure).getUserLeagues()).rejects.toBe(failure);
  });

  it("passes a requester-build failure through unmapped", async () => {
    const failure = new Error("token storage exploded");
    const resources = new YahooLeagueResources(async () => {
      throw failure;
    });

    await expect(resources.getUserTeams()).rejects.toBe(failure);
  });
});
