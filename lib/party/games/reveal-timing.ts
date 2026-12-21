// Reveal timelines for the comedy games' results screens (Quip Clash, Bluff Clash, Bracket Battles,
// Emoji Telephone). The server puts the timeline in hostData.revealTimeline and sizes the phase to
// it, so the TV's beats and the phase's length can't drift apart. Times are ms from the phase start.

import { REVEAL_READ_MS } from '../reveal-timelines';

/** Time to read the finished screen after its last beat (the same in every game). */
export const READ_MS = REVEAL_READ_MS;
/** Gap between two voters' faces landing (components/party/games/comedyShow.tsx uses the same). */
export const FACE_STAGGER_MS = 180;

const facesTime = (n: number) => Math.max(1, n) * FACE_STAGGER_MS;

/** Whole seconds a results phase lasts: its last beat plus time to read it. */
export function revealSeconds(timeline: number[], min = 4): number {
  const last = timeline.length ? timeline[timeline.length - 1] : 0;
  return Math.max(min, Math.ceil((last + READ_MS) / 1000));
}

/**
 * A head-to-head result: [faces, bar, author, points] (+ [sweep] for a clean sweep). The faces land
 * one by one, the bars fill, a beat, the authors slam in, then the points pop.
 */
export function headToHeadTimeline(voters: number, sweep = false): number[] {
  const faces = 300;
  const bar = faces + facesTime(voters) + 300;
  const author = bar + 1100;
  const points = author + 700;
  return sweep ? [faces, bar, author, points, points + 700] : [faces, bar, author, points];
}

/** A matchup won by forfeit: [the empty side, author, points]. */
export function forfeitTimeline(): number[] {
  return [300, 1100, 1800];
}

/**
 * Quip Clash's Final Round, answers revealed fewest votes first: for answer i, beat 2i lands its
 * voters' faces and beat 2i+1 its author and points. The last beat crowns the winner.
 */
export function finalRoundTimeline(facesPerAnswer: number[]): number[] {
  const out: number[] = [];
  let t = 400;
  for (const n of facesPerAnswer) {
    out.push(t);
    t += 450 + Math.min(n, 8) * FACE_STAGGER_MS;
    out.push(t);
    t += 750;
  }
  out.push(t + 300);
  return out;
}

/**
 * Bluff Clash: the picked lies one at a time, then the truth. Lie i: beat 3i its fools' faces, 3i+1
 * whose lie it was, 3i+2 the points. The truth (L = number of lies): 3L "THE TRUTH", 3L+1 the faces
 * of everyone who found it, 3L+2 their points.
 */
export function bluffTimeline(fooledPerLie: number[], truthFinders: number): number[] {
  const out: number[] = [];
  let t = 500;
  for (const n of fooledPerLie) {
    out.push(t);
    t += 350 + facesTime(n) + 400;
    out.push(t);
    t += 650;
    out.push(t);
    t += 900;
  }
  out.push(t + 200);
  t += 1100;
  out.push(t);
  t += 350 + facesTime(truthFinders) + 300;
  out.push(t);
  return out;
}

/** Bracket Battles' champion: [drumroll, answer, author, who called it, oracle points]. */
export function championTimeline(predictors: number): number[] {
  const drum = 300;
  const answer = 2300;
  const author = answer + 1300;
  const called = author + 1000;
  const points = called + 350 + facesTime(predictors);
  return [drum, answer, author, called, points];
}

/**
 * Emoji Telephone: the guesses worst to best (beat i for guess i), then the phrase (beat n), then
 * the points (beat n+1).
 */
export function emojiTimeline(guesses: number): number[] {
  const gap = guesses > 6 ? 600 : 800;
  const out: number[] = [];
  let t = 500;
  for (let i = 0; i < guesses; i++) {
    out.push(t);
    t += gap;
  }
  const phrase = t + 400;
  out.push(phrase);
  out.push(phrase + 1000);
  return out;
}
