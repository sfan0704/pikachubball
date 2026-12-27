/**
 * Text that other people wrote (league, team and manager names, notes, an
 * agent's registered name) made safe to pass on: nothing hidden, nothing
 * reordered, nothing long enough to carry a script, while real names in any
 * language, with emoji, stay exactly as written.
 */

/** Line and paragraph breaks: a name is one line, so each becomes a space. */
const LINE_BREAKS = /[\t\n\v\f\r\u0085\u2028\u2029]/gu;

/**
 * Characters that show nothing or change how the text around them shows:
 * C0 and C1 controls, soft hyphen, Arabic letter mark, Mongolian vowel
 * separator, zero-width space, LRM/RLM, bidi embeddings, overrides and
 * isolates, word joiner and invisible operators, deprecated format
 * characters, BOM, interlinear annotation marks and Unicode tag characters
 * (the "ASCII smuggling" range). The emoji joiner (U+200D), ZWNJ (U+200C,
 * which Persian and Indic names need) and variation selectors are kept.
 */
const INVISIBLE =
  /[\p{Cc}\u00ad\u061c\u180e\u200b\u200e\u200f\u202a-\u202e\u2060-\u206f\ufeff\ufff9-\ufffb\u{e0000}-\u{e007f}]/gu;

const SPACES = /\s+/gu;

/** The longest name or note passed on, in user-perceived characters. */
export const OTHERS_TEXT_MAX = 80;

const graphemes = new Intl.Segmenter("en", { granularity: "grapheme" });

/** Text with nothing hidden: NFC, one line, no invisible or reordering characters, single spaces. */
export function visibleText(text: string): string {
  return text
    .normalize("NFC")
    .replace(LINE_BREAKS, " ")
    .replace(INVISIBLE, "")
    .replace(SPACES, " ")
    .trim();
}

/** Visible text cut to `max` user-perceived characters, ending in "…" when cut; never splits an emoji. */
export function othersText(text: string, max: number = OTHERS_TEXT_MAX): string {
  const visible = visibleText(text);
  const parts = Array.from(graphemes.segment(visible), (part) => part.segment);
  return parts.length <= max
    ? visible
    : `${parts
        .slice(0, max - 1)
        .join("")
        .trimEnd()}…`;
}
