import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { writeScrubbed } from "../../../../scripts/yahoo-capture-client";
import { YahooScrubber } from "../../../../server/dev/scrub-yahoo";

const response = {
  fantasy_content: {
    team: [
      [
        { team_key: "466.l.1.t.2" },
        { name: "Real Team Name" },
        { url: "https://basketball.fantasysports.yahoo.com/nba/1/2" },
        {
          managers: [
            {
              manager: { manager_id: "2", nickname: "Real Person", guid: "ABC123", email: "a@b.c" },
            },
          ],
        },
      ],
    ],
    game: { name: "Basketball", code: "nba" },
  },
};

describe("YahooScrubber", () => {
  it("removes names, identifiers, emails and links", () => {
    const text = JSON.stringify(new YahooScrubber().scrub(response));

    for (const personal of [
      "Real Team Name",
      "Real Person",
      "ABC123",
      "a@b.c",
      "basketball.fantasysports",
    ]) {
      expect(text).not.toContain(personal);
    }
  });

  it("keeps the structure and the game's own name", () => {
    const scrubbed = new YahooScrubber().scrub(response) as typeof response;

    expect(scrubbed.fantasy_content.team[0]?.[0]).toEqual({ team_key: "466.l.1.t.2" });
    expect(scrubbed.fantasy_content.game.name).toBe("Basketball");
  });

  it("names a transaction's teams with the same placeholders as the team resource", () => {
    const scrubber = new YahooScrubber();
    const team = JSON.stringify(scrubber.scrub(response));
    const move = JSON.stringify(
      scrubber.scrub({
        transaction_data: {
          source_type: "team",
          source_team_key: "466.l.1.t.2",
          source_team_name: "Real Team Name",
          destination_team_name: "Other Real Team",
        },
      })
    );

    expect(move).not.toContain("Real Team Name");
    expect(move).not.toContain("Other Real Team");
    expect(move).toContain('"source_team_name":"Team-1"');
    expect(team).toContain('"name":"Team-1"');
  });

  it("gives the same identifier the same placeholder", () => {
    const twice = new YahooScrubber().scrub({
      a: { guid: "X" },
      b: { guid: "X" },
      c: { guid: "Y" },
    }) as {
      a: { guid: string };
      b: { guid: string };
      c: { guid: string };
    };

    expect(twice.a.guid).toBe(twice.b.guid);
    expect(twice.a.guid).not.toBe(twice.c.guid);
  });

  it("removes the league's invitation link and group chat, whatever the key", () => {
    const league = {
      short_invitation_url:
        "https://basketball.fantasysports.yahoo.com/nba/1/invitation?key=secret",
      recordbook_url: "https://basketball.fantasysports.yahoo.com/nba/1/recordbook",
      sendbird_channel_url: "d76c9ff2",
      iris_group_chat_id: "chat-1",
    };

    const text = JSON.stringify(new YahooScrubber().scrub(league));

    for (const personal of ["key=secret", "nba/1/recordbook", "d76c9ff2", "chat-1"]) {
      expect(text).not.toContain(personal);
    }
  });

  it("renumbers real league ids deterministically in every form", () => {
    // Built, not written, so planted IDs do not trip the repo-wide scan.
    const [a, b, c] = [
      ["424", "242"],
      ["313", "131"],
      ["555", "555"],
    ].map((p) => p.join(""));
    const scrubber = new YahooScrubber();
    const scrubbed = scrubber.scrub({
      leagues: [
        [{ league_key: `478.l.${a}` }, { league_id: a }, { renew: `466_${b}` }],
        [{ league_key: `478.l.${c}` }, { league_id: Number(c) }],
        [{ team_key: `478.l.${a}.t.10` }, { league_key: "466.l.12345" }],
      ],
    }) as { leagues: Record<string, string | number>[][] };

    expect(scrubbed.leagues[0]).toEqual([
      { league_key: "478.l.100001" },
      { league_id: "100001" },
      { renew: "466_100002" },
    ]);
    expect(scrubbed.leagues[1]).toEqual([{ league_key: "478.l.100003" }, { league_id: 100003 }]);
    expect(scrubbed.leagues[2]).toEqual([
      { team_key: "478.l.100001.t.10" },
      { league_key: "466.l.12345" },
    ]);
    expect(scrubber.renumberText(`/league/478.l.${a}/transactions`)).toBe(
      "/league/478.l.100001/transactions"
    );
  });

  it("keeps the same numeric id under different games distinct", () => {
    const id = ["424", "242"].join("");
    const scrubbed = new YahooScrubber().scrub({
      leagues: [
        [{ league_key: `466.l.${id}` }, { league_id: id }],
        [{ league_key: `478.l.${id}` }, { league_id: id }, { renew: `466_${id}` }],
      ],
    }) as { leagues: Record<string, string>[][] };

    expect(scrubbed.leagues[0]).toEqual([{ league_key: "466.l.100001" }, { league_id: "100001" }]);
    expect(scrubbed.leagues[1]).toEqual([
      { league_key: "478.l.100002" },
      { league_id: "100002" },
      { renew: "466_100001" },
    ]);
  });

  it("scrubs the league name but preserves nested public stat names", () => {
    const scrubbed = new YahooScrubber().scrub({
      league: [
        { league_key: "466.l.12345" },
        { name: "Real League Name" },
        {
          settings: {
            stat_categories: { stats: [{ stat: { name: "Field Goal Percentage" } }] },
          },
        },
      ],
    }) as { league: Record<string, unknown>[] };

    expect(scrubbed.league[1]).toEqual({ name: "League-1" });
    expect(JSON.stringify(scrubbed)).toContain("Field Goal Percentage");
  });

  it("keeps real league ids for private captures that opt out of renumbering", () => {
    const id = ["424", "242"].join("");
    const scrubber = new YahooScrubber({ renumberLeagues: false });
    const scrubbed = scrubber.scrub({ league_key: `478.l.${id}`, league_id: id }) as Record<
      string,
      string
    >;

    expect(scrubbed).toEqual({ league_key: `478.l.${id}`, league_id: id });
    expect(scrubber.renumberText(`/league/478.l.${id}/players`)).toBe(
      `/league/478.l.${id}/players`
    );
  });

  it("refuses to write a recording with a non-allowlisted league identifier", async () => {
    const outputDir = join(mkdtempSync(join(tmpdir(), "capture-")), "out");
    await expect(
      writeScrubbed(
        outputDir,
        new Map([["recording.json", { note: `league_id: string = "${["424", "242"].join("")}"` }]])
      )
    ).rejects.toThrow("nothing was written");
    expect(existsSync(outputDir)).toBe(false);
  });

  it("finds a removed value that survived elsewhere in the text", () => {
    const scrubber = new YahooScrubber();
    const scrubbed = scrubber.scrub(response);

    expect(scrubber.leaksIn(JSON.stringify(scrubbed))).toEqual([]);
    expect(scrubber.leaksIn("week won by Real Team Name")).toEqual(["Real Team Name"]);
  });

  it("counts a field leak only when a removed value is a whole field value", () => {
    const scrubber = new YahooScrubber();
    scrubber.scrub({ team: [[{ team_key: "466.l.1.t.2" }, { name: "Lakers" }]] });

    expect(scrubber.fieldLeaksIn(JSON.stringify({ team: "Los Angeles Lakers" }))).toEqual([]);
    expect(scrubber.fieldLeaksIn(JSON.stringify({ team_name: "Lakers" }))).toEqual(["Lakers"]);
  });
});
