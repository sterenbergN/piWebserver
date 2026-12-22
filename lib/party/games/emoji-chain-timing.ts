// What Emoji Telephone's chain mode shares between the server and the screens: a step's shape, and
// the beats of the playback, the vote's result and "the quick ones" list, in ms from the screen
// appearing. The server sizes each phase to its timeline and the TV walks through the same one.

import { FACE_STAGGER_MS, revealSeconds } from './reveal-timing';

/** How much of the phrase has to come back for a chain to count as surviving. */
export const SURVIVED_AT = 0.5;

export type ChainStep = {
  kind: 'emoji' | 'phrase';
  /** Whose step it was, whether or not they wrote it. */
  authorId: string;
  text: string;
  /** Nobody wrote it in time: the house drew the phrase, or the last phrase was passed on. */
  standIn?: 'drawn' | 'passed';
};

/** After a phrase the narrator reads it out; emojis only need a look. */
const AFTER_PHRASE_MS = 2300;
const AFTER_EMOJI_MS = 1700;
/** The start-against-end screen and its verdict stay up this long before the vote opens (the vote shows the whole chain again). */
const VERDICT_READ_MS = 2000;

/**
 * Beat 0: the start phrase. Beats 1…n: each step. Beat n+1: start against end, side by side.
 * Beat n+2: the verdict. Steps alternate emojis (odd) and phrases (even).
 */
export function chainPlayTimeline(steps: number): number[] {
  const out = [700];
  let t = 700 + AFTER_PHRASE_MS;
  for (let k = 1; k <= steps; k++) {
    out.push(t);
    t += k % 2 ? AFTER_EMOJI_MS : AFTER_PHRASE_MS;
  }
  out.push(t);
  out.push(t + 1300);
  return out;
}

export const chainPlaySeconds = (steps: number) => {
  const t = chainPlayTimeline(steps);
  return Math.ceil((t[t.length - 1] + VERDICT_READ_MS) / 1000);
};

/** The vote's result: [faces, the crown, points]. The faces land per step at the same time, one by one. */
export function chainResultTimeline(mostVotes: number): number[] {
  const crown = 300 + Math.max(1, mostVotes) * FACE_STAGGER_MS + 500;
  return [300, crown, crown + 700];
}
export const chainResultSeconds = (mostVotes: number) => revealSeconds(chainResultTimeline(mostVotes));

/** "The quick ones": one beat per chain, then the points. */
export function quickOnesTimeline(chains: number): number[] {
  const out = Array.from({ length: chains }, (_, i) => 500 + i * 1000);
  out.push(500 + chains * 1000);
  return out;
}
export const quickOnesSeconds = (chains: number) => revealSeconds(quickOnesTimeline(chains));
