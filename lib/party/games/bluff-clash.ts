import { GameState } from '../types';
import { waitingFor } from '../presence';
import { closeAudienceVote, openAudienceVote } from '../audience';
import { bumpStat } from '../awards';
import { drawGameContent, type BluffFact } from '../prompts';
import { bluffTimeline, revealSeconds } from './reveal-timing';

/** Rounds when the room hasn't picked one (settings.rounds, 1–5). */
export const DEFAULT_ROUNDS = 4;
const BLUFF_TIME = 45;
const VOTE_TIME = 30;
export const TRUTH_POINTS = 750;
export const FOOLED_POINTS = 400;

/**
 * The last round of a game of 2+ rounds is the Final Fib: points ×2, or ×3 in a 5-round game.
 * Returns the round's points multiplier (1 for every other round).
 */
export function bluffMultiplier(round: number, totalRounds: number): number {
  if (totalRounds < 2 || round !== totalRounds) return 1;
  return totalRounds >= 5 ? 3 : 2;
}
const stakes = (state: GameState) => {
  const multiplier = bluffMultiplier(state.gameData.round, state.gameData.totalRounds);
  return { finalFib: multiplier > 1, multiplier };
};
export const TOO_CLOSE_MESSAGE = 'Too close to the truth — try another lie!';

type Choice = { id: string; text: string; authorIds: string[]; isTruth: boolean };

/** Compare answers loosely so "A house cat!" still counts as the truth "house cat". */
export function normalizeBluff(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^(a|an|the) /, '');
}

const STOP_WORDS = new Set(['a', 'an', 'the', 'of', 'and', 'or', 'to', 'in', 'on', 'at', 'for', 'with', 'by', 'its', 'their', 'his', 'her']);
/** Plural and singular count as the same word ("emus" / "emu", "boxes" / "box", "berries" / "berry"). */
const stem = (word: string) => word.replace(/ies$/, 'y').replace(/(ches|shes|sses|xes|zes)$/, (m) => m.slice(0, -2)).replace(/s$/, '');

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}

/** Whether `words` contains `part` as a run of whole words. */
function containsRun(words: string[], part: string[]): boolean {
  if (!part.length || part.length > words.length) return false;
  for (let i = 0; i + part.length <= words.length; i++) {
    if (part.every((w, j) => words[i + j] === w)) return true;
  }
  return false;
}

/**
 * Whether a lie is really the truth in other clothes: the same words give or take plurals ("emu" for
 * "emus"), one containing the other word for word ("a murder of crows" for "murder"), or a near-typo.
 * Typos allowed grow with length: none up to 4 letters (so "deer" is a fair lie for "beer"), 1 up to 7,
 * 2 up to 11, then one more per 5 letters.
 */
export function tooCloseToTruth(lie: string, truth: string): boolean {
  const a = normalizeBluff(lie);
  const b = normalizeBluff(truth);
  if (!a || !b) return false;
  if (a === b) return true;
  const wa = a.split(' ').map(stem);
  const wb = b.split(' ').map(stem);
  if (wa.join(' ') === wb.join(' ')) return true;
  const meaningful = (ws: string[]) => ws.some((w) => !STOP_WORDS.has(w));
  if ((meaningful(wb) && containsRun(wa, wb)) || (meaningful(wa) && containsRun(wb, wa))) return true;
  const sa = wa.join('');
  const sb = wb.join('');
  const len = Math.min(sa.length, sb.length);
  const allowed = len <= 4 ? 0 : len <= 7 ? 1 : len <= 11 ? 2 : Math.floor(len / 5);
  return levenshtein(sa, sb) <= allowed;
}

const currentFact = (state: GameState) => state.gameData.facts[state.gameData.round - 1] as BluffFact;

export const bluffClashLogic = {
  onStart: async (state: GameState) => {
    if (state.playerOrder.length < 3) return;
    const configured = state.settings?.rounds ?? state.gameData?.targetRounds;
    const parsed = typeof configured === 'number' ? Math.round(configured) : NaN;
    const totalRounds = Number.isFinite(parsed) && parsed >= 1 && parsed <= 5 ? parsed : DEFAULT_ROUNDS;
    const facts = await drawGameContent('bluffFacts', totalRounds, state.settings?.packs, state);
    state.gameData = {
      ...state.gameData,
      round: 0,
      totalRounds,
      facts,
      bluffs: {} as Record<string, string>,
      choices: [] as Choice[],
      votes: {} as Record<string, string>,
      probed: {} as Record<string, boolean>,
      safetyBluffs: {} as Record<string, string>,
    };
    startBluffRound(state);
  },

  processAction: async (state: GameState, playerId: string, action: any) => {
    switch (action.type) {
      case 'SUBMIT_BLUFF': {
        if (state.phase !== 'BLUFFING' || !state.players[playerId]) return;
        const fact = currentFact(state);
        const text = typeof action.bluff === 'string' ? action.bluff.trim() : '';
        if (!text || state.gameData.bluffs[playerId]) return;
        if (tooCloseToTruth(text, fact.truth)) {
          // The warning itself hints at the truth, so a player who gets it can't also score for
          // spotting the truth this round: probing for it gains nothing.
          state.gameData.probed[playerId] = true;
          state.playerData[playerId] = {
            ...state.playerData[playerId],
            truthWarning: `${TOO_CLOSE_MESSAGE} (No truth bonus for you this round.)`,
          };
          return;
        }
        state.gameData.bluffs[playerId] = text;
        state.playerData[playerId] = { ...state.playerData[playerId], truthWarning: null, submitted: text };
        if (everyoneBluffed(state)) startBluffVoting(state);
        break;
      }

      case 'FORCE_BLUFF_VOTING': {
        if (state.phase !== 'BLUFFING') return;
        startBluffVoting(state);
        break;
      }

      case 'SUBMIT_VOTE': {
        if (state.phase !== 'VOTING' || !state.players[playerId]) return;
        const choiceId = String(action.choiceId || '');
        const choice = (state.gameData.choices as Choice[]).find((c) => c.id === choiceId);
        if (!choice || choice.authorIds.includes(playerId)) return;
        state.gameData.votes[playerId] = choiceId;
        state.playerData[playerId] = { ...state.playerData[playerId], voted: true, votedText: choice.text };
        if (everyoneVoted(state)) resolveBluffRound(state);
        break;
      }

      case 'FORCE_BLUFF_RESULTS': {
        if (state.phase !== 'VOTING') return;
        resolveBluffRound(state);
        break;
      }

      case 'NEXT_BLUFF_ROUND': {
        if (state.phase !== 'ROUND_RESULTS') return;
        if (state.gameData.round >= state.gameData.totalRounds) {
          state.phase = 'FINAL_RESULTS';
          state.hostData = { message: 'No More Lies!' };
          for (const pid of state.playerOrder) state.playerData[pid] = { phase: 'FINAL_RESULTS' };
        } else {
          startBluffRound(state);
        }
        break;
      }
    }
  },

  onPlayerLeft: (state: GameState) => {
    // The leaver's lie stays on the ballot; the round just stops waiting on them.
    if (state.phase === 'BLUFFING' && everyoneBluffed(state)) startBluffVoting(state);
    else if (state.phase === 'VOTING' && everyoneVoted(state)) resolveBluffRound(state);
  },
};

const seated = (state: GameState) => state.playerOrder.filter((pid) => state.players[pid] && !state.players[pid].left);
const everyoneBluffed = (state: GameState) => waitingFor(state, seated(state)).every((pid) => state.gameData.bluffs[pid]);
const everyoneVoted = (state: GameState) => waitingFor(state, seated(state)).every((pid) => state.gameData.votes[pid]);

function startBluffRound(state: GameState) {
  state.gameData.round++;
  state.gameData.bluffs = {};
  state.gameData.votes = {};
  state.gameData.probed = {};
  const fact = currentFact(state);

  // Each phone's safety bluff is one of this fact's own house lies (a generic joke is useless
  // for a fact), spread across players so two people don't get the same one where possible.
  const decoys = fact.decoys.filter((d) => !tooCloseToTruth(d, fact.truth));
  const safetyBluffs: Record<string, string> = {};
  state.playerOrder.forEach((pid, i) => { if (decoys.length) safetyBluffs[pid] = decoys[i % decoys.length]; });
  state.gameData.safetyBluffs = safetyBluffs;

  state.phase = 'BLUFFING';
  state.hostData = {
    round: state.gameData.round,
    totalRounds: state.gameData.totalRounds,
    ...stakes(state),
    prompt: fact.prompt,
    timerStart: Date.now(),
    timerDuration: BLUFF_TIME,
    autoAdvanceAt: Date.now() + BLUFF_TIME * 1000,
    autoAdvanceAction: 'FORCE_BLUFF_VOTING',
  };

  for (const pid of state.playerOrder) {
    state.playerData[pid] = {
      phase: 'BLUFFING',
      round: state.gameData.round,
      totalRounds: state.gameData.totalRounds,
      ...stakes(state),
      prompt: fact.prompt,
      submitted: null,
      truthWarning: null,
      safetyBluff: safetyBluffs[pid] ?? null,
    };
  }
}

function startBluffVoting(state: GameState) {
  state.phase = 'VOTING';
  const fact = currentFact(state);

  // Merge identical player bluffs
  const byText = new Map<string, Choice>();
  byText.set(normalizeBluff(fact.truth), { id: 'TRUTH', text: fact.truth.toLowerCase(), authorIds: [], isTruth: true });

  let idx = 0;
  for (const pid of state.playerOrder) {
    const raw = state.gameData.bluffs[pid];
    if (!raw) continue;
    const key = normalizeBluff(raw) || raw.toLowerCase();
    const existing = byText.get(key);
    if (existing && !existing.isTruth) {
      existing.authorIds.push(pid);
    } else if (!existing) {
      byText.set(key, { id: `BLUFF_${idx++}`, text: raw.toLowerCase(), authorIds: [pid], isTruth: false });
    }
  }

  // Top up with house decoys so there are always at least 4 options. Decoys nobody was handed as a
  // safety bluff go first, so a player can't rule out a house lie they saw on their own phone.
  const handedOut = new Set(Object.values(state.gameData.safetyBluffs || {}) as string[]);
  const decoys = [...fact.decoys.filter((d) => !handedOut.has(d)), ...fact.decoys.filter((d) => handedOut.has(d))];
  for (const d of decoys) {
    if (byText.size >= 4) break;
    if (!byText.has(normalizeBluff(d)) && !tooCloseToTruth(d, fact.truth)) {
      byText.set(normalizeBluff(d), { id: `DECOY_${idx++}`, text: d.toLowerCase(), authorIds: [], isTruth: false });
    }
  }

  const choices = [...byText.values()].sort(() => Math.random() - 0.5);
  // Ids go to every phone and the TV, so after shuffling they must say nothing
  // about which choice is the truth, a house decoy or a player's lie.
  choices.forEach((c, i) => { c.id = `C${i}`; });
  state.gameData.choices = choices;

  state.hostData = {
    round: state.gameData.round,
    totalRounds: state.gameData.totalRounds,
    ...stakes(state),
    prompt: fact.prompt,
    choices: choices.map((c) => ({ id: c.id, text: c.text })),
    timerStart: Date.now(),
    timerDuration: VOTE_TIME,
    autoAdvanceAt: Date.now() + VOTE_TIME * 1000,
    autoAdvanceAction: 'FORCE_BLUFF_RESULTS',
  };

  openAudienceVote(state, {
    key: `bluff-${state.gameData.round}`,
    prompt: fact.prompt,
    choices: choices.map((c) => ({ id: c.id, label: c.text })),
  });

  for (const pid of state.playerOrder) {
    state.playerData[pid] = {
      phase: 'VOTING',
      prompt: fact.prompt,
      ...stakes(state),
      voted: false,
      choices: choices.filter((c) => !c.authorIds.includes(pid)).map((c) => ({ id: c.id, text: c.text })),
    };
  }
}

function resolveBluffRound(state: GameState) {
  state.phase = 'ROUND_RESULTS';
  const fact = currentFact(state);
  const choices: Choice[] = state.gameData.choices;
  const votes: Record<string, string> = state.gameData.votes;
  const probed: Record<string, boolean> = state.gameData.probed || {};
  const { finalFib, multiplier } = stakes(state);
  const truthPoints = TRUTH_POINTS * multiplier;
  const fooledPoints = FOOLED_POINTS * multiplier;

  const truthId = choices.find((c) => c.isTruth)?.id;
  const audience = closeAudienceVote(state, `bluff-${state.gameData.round}`);
  for (const [aid, choice] of Object.entries(audience.votes)) {
    const member = state.audience?.[aid];
    if (member && choice === truthId) member.score++;
  }

  const revealed = choices.map((c) => {
    const fooledIds = Object.keys(votes).filter((voterId) => votes[voterId] === c.id);
    let pointsEach = 0;
    if (c.isTruth) {
      pointsEach = truthPoints;
      for (const voterId of fooledIds) {
        if (state.players[voterId] && !probed[voterId]) {
          state.players[voterId].score += truthPoints;
          bumpStat(state, 'correct', voterId);
        }
      }
    } else if (c.authorIds.length > 0 && fooledIds.length > 0) {
      pointsEach = fooledIds.length * fooledPoints;
      for (const authorId of c.authorIds) {
        if (state.players[authorId]) {
          state.players[authorId].score += pointsEach;
          bumpStat(state, 'votes', authorId, fooledIds.length);
        }
      }
    }
    // Finders who had already hit the truth while writing get nothing for it.
    const noBonusIds = c.isTruth ? fooledIds.filter((v) => probed[v]) : [];
    return { ...c, voterIds: fooledIds, pointsEach, noBonusIds };
  });

  // The reveal: lies that fooled someone, one at a time (fewest fooled first), then the truth.
  const lies = revealed.filter((r) => !r.isTruth && r.voterIds.length > 0).sort((a, b) => a.voterIds.length - b.voterIds.length);
  const truth = revealed.find((r) => r.isTruth);
  const revealOrder = [...lies.map((r) => r.id), ...(truth ? [truth.id] : [])];
  const revealTimeline = bluffTimeline(lies.map((r) => r.voterIds.length), truth?.voterIds.length ?? 0);
  const seconds = revealSeconds(revealTimeline, 6);

  state.hostData = {
    round: state.gameData.round,
    totalRounds: state.gameData.totalRounds,
    finalFib,
    multiplier,
    prompt: fact.prompt,
    truth: fact.truth,
    revealed,
    revealOrder,
    revealTimeline,
    timerStart: Date.now(),
    timerDuration: seconds,
    autoAdvanceAt: Date.now() + seconds * 1000,
    autoAdvanceAction: 'NEXT_BLUFF_ROUND',
  };

  for (const pid of state.playerOrder) {
    const pickedId = votes[pid];
    const pickedTruth = !!pickedId && pickedId === truthId;
    const myBluff = revealed.find((r) => r.authorIds.includes(pid));
    const fooledCount = myBluff?.voterIds.length || 0;
    const fell = pickedId && !pickedTruth ? revealed.find((r) => r.id === pickedId) : undefined;
    const truthLine = pickedTruth
      ? probed[pid] ? '✅ You found the truth (no bonus: you’d already hit it while writing).' : `✅ You found the truth (+${truthPoints.toLocaleString()})!`
      : pickedId ? '❌ You fell for a bluff!' : '⏰ You didn’t vote this round.';
    state.playerData[pid] = {
      phase: 'ROUND_RESULTS',
      finalFib,
      multiplier,
      pickedTruth,
      probed: Boolean(probed[pid]),
      voted: Boolean(pickedId),
      myLie: myBluff?.text ?? null,
      fooledCount,
      fooledPoints: fooledCount * fooledPoints,
      truthPoints: pickedTruth && !probed[pid] ? truthPoints : 0,
      fellFor: fell ? { text: fell.text, authorIds: fell.authorIds } : null,
      truth: fact.truth,
      message: `${truthLine}${fooledCount > 0 ? ` 🤥 Your bluff fooled ${fooledCount} player${fooledCount > 1 ? 's' : ''} (+${(fooledCount * fooledPoints).toLocaleString()})!` : ''}`,
    };
  }
}
