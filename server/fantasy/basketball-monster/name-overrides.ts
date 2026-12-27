/**
 * Players whose Yahoo name and Basketball Monster name differ beyond what the
 * name rules in `shared/domain/player-names.ts` handle: Yahoo player id (the
 * number after `.p.`) → the name Basketball Monster writes. Add a player here
 * when a tool reports them `unmatched` with the right candidate.
 */
export const NAME_OVERRIDES: Readonly<Record<string, string>> = {};
