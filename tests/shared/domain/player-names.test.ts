import { describe, expect, it } from "vitest";
import { familyNameOf, normalizeNbaTeam, normalizePlayerName } from "@shared/domain";

describe("normalizePlayerName", () => {
  it.each([
    ["Nikola Jokić", "nikola jokic"],
    ["Dennis Schröder", "dennis schroder"],
    ["Luka Dončić", "luka doncic"],
    ["Jusuf Nurkić", "jusuf nurkic"],
    ["P.J. Washington Jr.", "pj washington"],
    ["Robert Williams III", "robert williams"],
    ["Gary Trent Jr", "gary trent"],
    ["Karl-Anthony Towns", "karl anthony towns"],
    ["De'Aaron Fox", "deaaron fox"],
    ["  Jalen   Suggs ", "jalen suggs"],
    ["Marcin Gortał", "marcin gortal"],
    ["Ørjan Øster", "orjan oster"],
  ])("%s → %s", (name, normalized) => {
    expect(normalizePlayerName(name)).toBe(normalized);
  });

  it("keeps a suffix-like word that is the whole name", () => {
    expect(normalizePlayerName("V")).toBe("v");
  });

  it("gives the family name without suffixes", () => {
    expect(familyNameOf("Jaren Jackson Jr.")).toBe("jackson");
  });
});

describe("normalizeNbaTeam", () => {
  it.each([
    ["PHO", "PHX"],
    ["no", "NOP"],
    ["GS", "GSW"],
    ["BRK", "BKN"],
    ["WSH", "WAS"],
    ["UTAH", "UTA"],
    ["BOS", "BOS"],
    [" nyk ", "NYK"],
  ])("%s → %s", (code, yahoo) => {
    expect(normalizeNbaTeam(code)).toBe(yahoo);
  });
});
