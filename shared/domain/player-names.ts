/**
 * Name rules for finding the same NBA player in two sources that spell names
 * differently: one writes "Nikola Jokić", another "Nikola Jokic"; one "P.J.
 * Washington Jr.", another "PJ Washington".
 */

/** Generational suffixes some sources add to a name and others leave out. */
const SUFFIXES: ReadonlySet<string> = new Set(["jr", "sr", "ii", "iii", "iv", "v"]);

/** Letters that don't decompose into a base letter and an accent. */
const PLAIN_LETTERS: Readonly<Record<string, string>> = {
  ł: "l",
  ø: "o",
  đ: "d",
  ß: "ss",
  æ: "ae",
  œ: "oe",
  ı: "i",
};

/**
 * A player's name as matching compares it: no accents, lower case, no
 * punctuation (periods and apostrophes dropped, hyphens as spaces), single
 * spaces, and no trailing Jr, Sr or II–V.
 */
export function normalizePlayerName(name: string): string {
  const plain = name
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[łøđßæœı]/g, (letter) => PLAIN_LETTERS[letter] ?? letter)
    .replace(/[-‐–—_]/g, " ")
    .replace(/[^a-z0-9\s]/g, "");
  const words = plain.split(/\s+/).filter((word) => word.length > 0);
  while (words.length > 1 && SUFFIXES.has(words[words.length - 1] ?? "")) {
    words.pop();
  }
  return words.join(" ");
}

/** A name's last word after normalizing, for listing likely candidates. */
export function familyNameOf(name: string): string {
  const words = normalizePlayerName(name).split(" ");
  return words[words.length - 1] ?? "";
}

/** Other spellings of NBA team codes, mapped to the codes Yahoo uses. */
const TEAM_ALIASES: Readonly<Record<string, string>> = {
  BRK: "BKN",
  BKLYN: "BKN",
  CHO: "CHA",
  GS: "GSW",
  NO: "NOP",
  NOR: "NOP",
  NY: "NYK",
  PHO: "PHX",
  SA: "SAS",
  UTAH: "UTA",
  WSH: "WAS",
};

/** An NBA team code in Yahoo's spelling, for example "PHO" → "PHX"; unknown codes stay as given, upper-cased. */
export function normalizeNbaTeam(code: string): string {
  const upper = code.trim().toUpperCase();
  return TEAM_ALIASES[upper] ?? upper;
}
