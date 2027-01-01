// The TV's results reveals, beat by beat, in ms from the results screen appearing. The game
// (server) and its TV view both read these: the view walks through the beats with
// useRevealStep, and the server keeps the results phase up for the whole reveal plus time to
// read it (REVEAL_READ_MS), and no longer. Pure functions: safe in client and server code.

/**
 * How long a finished reveal stays up after its last beat, in every game. The room is laughing or
 * arguing right then: at 2.5 s Herd's and The Faker's results left before anyone had read them.
 */
export const REVEAL_READ_MS = 4500;

/** Whole seconds for a results phase that shows this timeline. */
export function revealSeconds(timeline: number[], minimum = 0): number {
  const end = timeline.length ? timeline[timeline.length - 1] : 0;
  return Math.max(minimum, Math.ceil((end + REVEAL_READ_MS) / 1000));
}

/** Builds a timeline from gaps: each beat lands `gap` ms after the one before. */
class Beats {
  timeline: number[] = [];
  private at = 0;
  add(gap: number): number {
    this.at = this.timeline.length ? this.at + gap : gap;
    this.timeline.push(this.at);
    return this.timeline.length - 1;
  }
}

// ─── The Faker ─────────────────────────────────────────────────────────────────

/**
 * Beat 0: the suspects' cards; 1…votes: each vote lands on its card; then a beat of silence,
 * "The Faker was…", the name slams in, caught or escaped, and the points.
 */
export function fakerReveal(votes: number) {
  const b = new Beats();
  const cards = b.add(0);
  const faces = Array.from({ length: votes }, (_, i) => b.add(i === 0 ? 800 : 450));
  const fakerWas = b.add(votes ? 1400 : 1200);
  const name = b.add(1500);
  const verdict = b.add(900);
  const points = b.add(800);
  return { timeline: b.timeline, beats: { cards, faces, fakerWas, name, verdict, points } };
}

export const fakerRevealTimeline = (votes: number) => fakerReveal(votes).timeline;
export const fakerResultsSeconds = (votes: number) => revealSeconds(fakerRevealTimeline(votes));

// ─── Herd Mentality ────────────────────────────────────────────────────────────

export interface HerdRevealShape {
  /** Lone answers (folded into one row, shown first). */
  lone: number;
  /** Groups of two or more, smallest first; the herd, if any, is the last of them. */
  groups: number;
  herd: boolean;
  splitHerd: boolean;
  /** Someone got the Pink Cow this round. */
  newCow: boolean;
}

/**
 * The lone wolves, then each group smallest → biggest with a beat each, a longer pause and the
 * herd slamming in last (or the split-herd moment), the herd's points, then the Pink Cow.
 */
export function herdReveal(shape: HerdRevealShape) {
  const b = new Beats();
  const title = b.add(0);
  const lone = shape.lone > 0 ? b.add(700) : null;
  const groups = Array.from({ length: shape.groups }, (_, i) => {
    const isHerd = shape.herd && i === shape.groups - 1;
    return b.add(i === 0 && lone === null ? 700 : isHerd ? 1800 : 1200);
  });
  const split = shape.splitHerd ? b.add(1300) : null;
  const points = shape.herd ? b.add(900) : null;
  const cow = shape.newCow ? b.add(1400) : null;
  return { timeline: b.timeline, beats: { title, lone, groups, split, points, cow } };
}

export const herdResultsSeconds = (shape: HerdRevealShape) => revealSeconds(herdReveal(shape).timeline);

// ─── Mind Meter ────────────────────────────────────────────────────────────────

/**
 * The marks freeze, the lights sweep along the meter, the hidden zone lights up, then the verdict
 * and what it pays. If someone's own spot beat the team's, they get the last beat.
 */
export function wavelengthReveal(heroes: boolean) {
  const b = new Beats();
  const freeze = b.add(0);
  const sweep = b.add(900);
  const target = b.add(1900);
  const verdict = b.add(1100);
  const hero = heroes ? b.add(1300) : null;
  return { timeline: b.timeline, beats: { freeze, sweep, target, verdict, hero } };
}

// ─── Trivia Death ──────────────────────────────────────────────────────────────

/** Who picked what lands choice by choice, the right answer lights up, the money, who's off to the Crypt. */
export function triviaReveal(choices: number) {
  const b = new Beats();
  const question = b.add(0);
  const picks = Array.from({ length: choices }, (_, i) => b.add(i === 0 ? 600 : 550));
  const correct = b.add(1000);
  const money = b.add(900);
  const floor = b.add(900);
  return { timeline: b.timeline, beats: { question, picks, correct, money, floor } };
}

/** A question's results: the reveal plus reading time, longer when there's an explanation to read. */
export const triviaResultsSeconds = (choices: number, explained: boolean) =>
  revealSeconds(triviaReveal(choices).timeline, explained ? 15 : 0);

/**
 * The Crypt's results: the answer (long enough to read it against the players), the survivors, then each death with its own beat; then who
 * called it (`calls`) and the last one breathing (`last`), when there are any (null otherwise).
 */
export function killingFloorReveal(survivors: number, deaths: number, extra: { calls?: boolean; last?: boolean } = {}) {
  const b = new Beats();
  const answer = b.add(0);
  const saved = Array.from({ length: survivors }, (_, i) => b.add(i === 0 ? 2400 : 900));
  const dead = Array.from({ length: deaths }, (_, i) => b.add(i === 0 ? (survivors ? 1800 : 2600) : 1500));
  const verdict = b.add(1000);
  const calls = extra.calls ? b.add(1100) : null;
  const last = extra.last ? b.add(1500) : null;
  return { timeline: b.timeline, beats: { answer, saved, dead, verdict, calls, last } };
}

export const killingFloorResultsSeconds = (survivors: number, deaths: number) => revealSeconds(killingFloorReveal(survivors, deaths).timeline);
