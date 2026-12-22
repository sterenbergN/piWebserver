// Mind Meter's shared numbers and words: the zones, what they pay, and how a spot on the meter is
// said out loud (never as a percentage). Pure, so the server, the TV, the phones and the narrator
// all read the same ones. The game is lib/party/games/wavelength.ts.

/** How close the team's needle has to be (either side of the target), and what it pays everyone. */
export const ZONES = [
  { within: 4, points: 600, label: 'Bullseye!' },
  { within: 10, points: 400, label: 'So close!' },
  { within: 18, points: 200, label: 'In the area' },
] as const;
/** The zone index of a spot outside every zone. */
export const MISS = ZONES.length;
export const MISS_LABEL = 'Miles off';
/**
 * The bonus for a guesser whose own spot was in a better zone than the team's needle: more the
 * further the needle was from where they had it, within these limits. Nobody can chase it by
 * steering the needle wrong: your spot is your vote, so being right pulls the needle right too.
 */
export const HERO_BONUS = { min: 50, max: 300, perStep: 10 } as const;
export function heroBonus(ownOff: number, teamOff: number): number {
  return Math.max(HERO_BONUS.min, Math.min(HERO_BONUS.max, Math.round(teamOff - ownOff) * HERO_BONUS.perStep));
}
/** With one guesser there's no team to beat, so a bullseye earns this instead. */
export const SOLO_BONUS = 150;

export const zoneLabel = (zone: number) => ZONES[zone]?.label ?? MISS_LABEL;

/** Which zone a spot is in: 0 is the bullseye, MISS is outside them all. */
export function zoneOf(value: number, target: number): number {
  const off = Math.abs(value - target);
  const i = ZONES.findIndex((z) => off <= z.within);
  return i < 0 ? MISS : i;
}

/** The team's needle: the average of everyone who has put themselves on the meter, or null for nobody. */
export function teamNeedle(spots: number[]): number | null {
  if (!spots.length) return null;
  return Math.round((spots.reduce((a, b) => a + b, 0) / spots.length) * 10) / 10;
}

/** A spot in words: "all the way to Hot", "leaning Cold", "dead centre". */
export function spotWords(value: number, ends: readonly string[] | undefined): string {
  const from = Math.abs(value - 50);
  const end = (value < 50 ? ends?.[0] : ends?.[1]) || (value < 50 ? 'the left' : 'the right');
  if (from < 4) return 'dead centre';
  if (from < 14) return `a touch towards ${end}`;
  if (from < 27) return `leaning ${end}`;
  if (from < 40) return `well over to ${end}`;
  return `nearly all the way to ${end}`;
}

/** What the TV and the phones get while the room is guessing (see lib/party/live-dials.ts). */
export interface LiveDials {
  round: number;
  /** When the server made this, so a page can tell which of two is newer. */
  at: number;
  needle: number | null;
  /** Everyone on the meter, by player id. Someone who hasn't touched it isn't here. */
  spots: Record<string, number>;
  /** How many times the clue-giver has squirmed this round. */
  squirms: number;
}

/** How often a phone sends its spot while a thumb is moving, at most. */
export const LIVE_SEND_MS = 220;
