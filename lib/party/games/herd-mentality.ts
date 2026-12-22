import { GameState } from '../types';
import { waitingFor } from '../presence';
import { bumpStat } from '../awards';
import { drawGameContent } from '../prompts';
import { herdReveal, revealSeconds } from '../reveal-timelines';

// Flock Together (id `herd-mentality`; code still says herd and pinkCow): everyone answers the same question and scores by matching the biggest
// group. Answers are grouped by meaning, not spelling (fries = fry, café = cafe, one typo
// in a long word), then a short herd check lets the VIP (or the TV host) merge groups
// the matcher missed. A tie for the biggest group means nobody scores. The Pink Cow goes
// to a lone odd answer when everyone else matched, stays until someone else earns it,
// and costs its holder points at the end of the game.

/** Rounds when the room hasn't set any (settings.rounds, 1–5). */
export const DEFAULT_ROUNDS = 5;
const PROMPT_TIME = 35;
/** Time for the VIP or the TV host to merge groups that mean the same thing. */
export const HERD_CHECK_TIME = 15;
/** A merge gives at least this long to make the next one. */
const MERGE_GRACE_MS = 6_000;
/** Points for each player in the herd (the one biggest group). */
export const HERD_POINTS = 600;
/** What the Pink Cow costs whoever holds it when the game ends. */
export const PINK_COW_PENALTY = 1000;

export interface HerdGroup { key: string; label: string; aliases: string[]; playerIds: string[] }

/**
 * The form two answers are compared in: lower case, accents stripped, "&" read as "and",
 * punctuation and hyphens as spaces, no leading article, and each word made singular
 * (fries → fry, buses → bus, horses → hors = horse, but glass stays glass).
 */
export function normalizeHerdAnswer(raw: string): string {
  const words = String(raw ?? '')
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/^(a|an|the)\s+/, '')
    .split(' ')
    .filter(Boolean);
  return words.map(singular).join(' ');
}

const SIBILANT = /(s|x|z|ch|sh)$/;

function singular(w: string): string {
  if (/^\d+$/.test(w)) return w;
  if (w.length > 4 && w.endsWith('ies')) w = `${w.slice(0, -3)}y`;
  else if (w.endsWith('es') && SIBILANT.test(w.slice(0, -2))) w = w.slice(0, -2);
  else if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) w = w.slice(0, -1);
  // Singular spellings that the plural rules turn into something else: cookie/cookies → cooky, horse/horses → hors.
  if (w.length > 4 && w.endsWith('ie')) w = `${w.slice(0, -2)}y`;
  else if (w.endsWith('e') && SIBILANT.test(w.slice(0, -1))) w = w.slice(0, -1);
  return w;
}

/** Edit distance, counting a swap of two neighbouring letters as one edit; stops early past 1. */
function withinOneEdit(a: string, b: string): { edits: number; substitution: boolean } {
  if (a === b) return { edits: 0, substitution: false };
  if (Math.abs(a.length - b.length) > 1) return { edits: 2, substitution: false };
  if (a.length === b.length) {
    const diff = [...a].map((c, i) => (c === b[i] ? -1 : i)).filter((i) => i >= 0);
    if (diff.length === 1) return { edits: 1, substitution: true };
    if (diff.length === 2 && diff[1] === diff[0] + 1 && a[diff[0]] === b[diff[1]] && a[diff[1]] === b[diff[0]]) return { edits: 1, substitution: false };
    return { edits: 2, substitution: false };
  }
  const [s, l] = a.length < b.length ? [a, b] : [b, a];
  let i = 0;
  while (i < s.length && s[i] === l[i]) i++;
  return { edits: s.slice(i) === l.slice(i + 1) ? 1 : 2, substitution: false };
}

/**
 * Whether two answers count as the same. Compared without spaces ("chick fil a" = "chickfila").
 * One typo is forgiven in words of 5+ letters: a missing, extra or swapped letter. Changing one
 * letter for another needs 6+ letters, so "mouse" and "moose" (or "horse" and "house") stay apart.
 */
export function sameHerdAnswer(a: string, b: string): boolean {
  const x = normalizeHerdAnswer(a).replace(/ /g, '');
  const y = normalizeHerdAnswer(b).replace(/ /g, '');
  if (!x || !y) return false;
  if (x === y) return true;
  if (Math.max(x.length, y.length) < 5) return false;
  const { edits, substitution } = withinOneEdit(x, y);
  return edits === 1 && (!substitution || x.length >= 6);
}

/** Group the answers (pid → text) in seat order; each joins the first group it matches. */
export function groupHerdAnswers(answers: Record<string, string>, order: string[]): HerdGroup[] {
  const groups: HerdGroup[] = [];
  for (const pid of order) {
    const raw = answers[pid];
    if (!raw) continue;
    const match = groups.find((g) => sameHerdAnswer(g.label, raw));
    if (match) {
      match.playerIds.push(pid);
      if (!match.aliases.some((x) => x.toLowerCase() === raw.toLowerCase()) && match.label.toLowerCase() !== raw.toLowerCase()) match.aliases.push(raw);
    } else {
      groups.push({ key: `g${groups.length}`, label: raw, aliases: [], playerIds: [pid] });
    }
  }
  return groups;
}

function roundCount(state: GameState): number {
  const r = Math.round(Number(state.settings?.rounds));
  return Number.isFinite(r) && r >= 1 && r <= 5 ? r : DEFAULT_ROUNDS;
}

const inGame = (state: GameState) => state.playerOrder.filter((pid) => state.players[pid] && !state.players[pid].left);

export const herdMentalityLogic = {
  onStart: async (state: GameState) => {
    if (state.playerOrder.length < 3) return;
    const totalRounds = roundCount(state);
    const prompts = await drawGameContent('herdMentality', totalRounds, state.settings?.packs, state);
    state.gameData = {
      round: 0,
      totalRounds,
      prompts,
      answers: {} as Record<string, string>,
      groups: [] as HerdGroup[],
      pinkCowHolder: null as string | null,
    };
    startHerdRound(state);
  },

  processAction: async (state: GameState, playerId: string, action: any) => {
    switch (action.type) {
      case 'SUBMIT_ANSWER': {
        if (state.phase !== 'PROMPTING') return;
        if (!inGame(state).includes(playerId)) return;
        const ans = typeof action.answer === 'string' ? action.answer.trim() : '';
        if (!ans) return;
        state.gameData.answers[playerId] = ans;
        state.playerData[playerId] = { ...state.playerData[playerId], submitted: ans };
        if (everyoneAnswered(state)) startHerdCheck(state);
        break;
      }

      case 'FORCE_HERD_RESULTS': {
        if (state.phase !== 'PROMPTING') return;
        startHerdCheck(state);
        break;
      }

      case 'MERGE_HERD_GROUPS': {
        // Host-only (the engine lets only the TV host or the VIP send it).
        if (state.phase !== 'HERD_CHECK') return;
        const groups: HerdGroup[] = state.gameData.groups;
        const a = groups.find((g) => g.key === action.a);
        const b = groups.find((g) => g.key === action.b);
        if (!a || !b || a === b) return;
        const [keep, gone] = a.playerIds.length >= b.playerIds.length ? [a, b] : [b, a];
        keep.playerIds.push(...gone.playerIds);
        keep.aliases.push(gone.label, ...gone.aliases);
        state.gameData.groups = groups.filter((g) => g !== gone);
        const at = Math.max(state.hostData.autoAdvanceAt || 0, Date.now() + MERGE_GRACE_MS);
        showHerdCheck(state, at);
        break;
      }

      case 'SCORE_HERD': {
        if (state.phase !== 'HERD_CHECK') return;
        resolveHerdRound(state);
        break;
      }

      case 'NEXT_HERD_ROUND': {
        if (state.phase !== 'ROUND_RESULTS') return;
        if (state.gameData.round >= state.gameData.totalRounds) endHerdGame(state);
        else startHerdRound(state);
        break;
      }
    }
  },

  onPlayerLeft: (state: GameState, playerId: string) => {
    if (state.gameData.pinkCowHolder === playerId) state.gameData.pinkCowHolder = null;
    delete state.gameData.answers?.[playerId];
    if (state.phase === 'PROMPTING') {
      if (everyoneAnswered(state)) startHerdCheck(state);
    } else if (state.phase === 'HERD_CHECK') {
      const groups: HerdGroup[] = state.gameData.groups;
      for (const g of groups) g.playerIds = g.playerIds.filter((pid) => pid !== playerId);
      state.gameData.groups = groups.filter((g) => g.playerIds.length > 0);
      showHerdCheck(state, state.hostData.autoAdvanceAt);
    }
  },
};

function everyoneAnswered(state: GameState): boolean {
  return waitingFor(state, inGame(state)).every((pid) => state.gameData.answers[pid]);
}

function startHerdRound(state: GameState) {
  state.gameData.round++;
  state.gameData.answers = {};
  state.gameData.groups = [];
  const prompt = state.gameData.prompts[state.gameData.round - 1];

  state.phase = 'PROMPTING';
  const now = Date.now();
  state.hostData = {
    round: state.gameData.round,
    totalRounds: state.gameData.totalRounds,
    prompt,
    pinkCowHolder: state.gameData.pinkCowHolder,
    timerStart: now,
    timerDuration: PROMPT_TIME,
    autoAdvanceAt: now + PROMPT_TIME * 1000,
    autoAdvanceAction: 'FORCE_HERD_RESULTS',
  };

  for (const pid of state.playerOrder) {
    state.playerData[pid] = {
      phase: 'PROMPTING',
      round: state.gameData.round,
      totalRounds: state.gameData.totalRounds,
      prompt,
      hasPinkCow: state.gameData.pinkCowHolder === pid,
      submitted: null,
    };
  }
}

/** Answers are in: show the groups so the VIP (or the TV host) can merge any the matcher missed. */
function startHerdCheck(state: GameState) {
  const groups = groupHerdAnswers(state.gameData.answers, inGame(state));
  state.gameData.groups = groups;
  // Nothing to merge when everyone already agrees (or nobody answered).
  if (groups.length <= 1) {
    resolveHerdRound(state);
    return;
  }
  state.phase = 'HERD_CHECK';
  showHerdCheck(state, Date.now() + HERD_CHECK_TIME * 1000);
}

function showHerdCheck(state: GameState, at: number) {
  const now = Date.now();
  state.hostData = {
    round: state.gameData.round,
    totalRounds: state.gameData.totalRounds,
    prompt: state.gameData.prompts[state.gameData.round - 1],
    pinkCowHolder: state.gameData.pinkCowHolder,
    groups: [...(state.gameData.groups as HerdGroup[])].sort((a, b) => b.playerIds.length - a.playerIds.length),
    timerStart: now,
    timerDuration: Math.max(1, (at - now) / 1000),
    autoAdvanceAt: at,
    autoAdvanceAction: 'SCORE_HERD',
  };
  for (const pid of state.playerOrder) {
    if (state.playerData[pid]) state.playerData[pid] = { ...state.playerData[pid], phase: 'HERD_CHECK' };
  }
}

function resolveHerdRound(state: GameState) {
  state.phase = 'ROUND_RESULTS';
  const prompt = state.gameData.prompts[state.gameData.round - 1];
  const players = inGame(state);
  const groups: HerdGroup[] = (state.gameData.groups as HerdGroup[])
    .map((g) => ({ ...g, playerIds: g.playerIds.filter((pid) => players.includes(pid)) }))
    .filter((g) => g.playerIds.length > 0);

  // The herd is the one biggest group of two or more. A tie for biggest is a split herd: nobody scores.
  const maxSize = Math.max(0, ...groups.map((g) => g.playerIds.length));
  const biggest = groups.filter((g) => g.playerIds.length === maxSize);
  const herd = maxSize >= 2 && biggest.length === 1 ? biggest[0] : null;
  const splitHerd = maxSize >= 2 && biggest.length > 1;
  for (const pid of herd?.playerIds || []) {
    state.players[pid].score += HERD_POINTS;
    bumpStat(state, 'votes', pid, 2);
  }

  // Pink Cow: only to a lone odd one out when everyone else gave the same answer. Not answering
  // counts as an odd answer. Otherwise it stays with whoever has it.
  const unanswered = players.filter((pid) => !groups.some((g) => g.playerIds.includes(pid)));
  const odd = [...groups.filter((g) => g !== herd).flatMap((g) => g.playerIds), ...unanswered];
  let newPinkCowId: string | null = null;
  if (herd && odd.length === 1 && herd.playerIds.length === players.length - 1) {
    newPinkCowId = odd[0];
    state.gameData.pinkCowHolder = newPinkCowId;
  }
  const holder: string | null = state.gameData.pinkCowHolder;

  // Smallest first so the herd lands last; lone answers fold into one row.
  const lone = groups.filter((g) => g.playerIds.length === 1);
  const shown = groups.filter((g) => g.playerIds.length > 1).sort((a, b) => a.playerIds.length - b.playerIds.length);
  // The TV lands them one at a time (lib/party/reveal-timelines.ts); the phase lasts that long plus time to read.
  const reveal = herdReveal({ lone: lone.length, groups: shown.length, herd: Boolean(herd), splitHerd, newCow: Boolean(newPinkCowId) });
  const resultsTime = revealSeconds(reveal.timeline);
  const now = Date.now();
  state.hostData = {
    round: state.gameData.round,
    totalRounds: state.gameData.totalRounds,
    prompt,
    groups: shown.map((g) => ({ ...g, isMajority: g === herd })),
    loneWolves: lone.map((g) => ({ label: g.label, playerId: g.playerIds[0], isPinkCow: g.playerIds[0] === newPinkCowId })),
    noAnswer: unanswered,
    splitHerd,
    pinkCowHolder: holder,
    newPinkCowId,
    herdPoints: HERD_POINTS,
    revealMs: reveal.timeline[reveal.timeline.length - 1],
    timerStart: now,
    timerDuration: resultsTime,
    autoAdvanceAt: now + resultsTime * 1000,
    autoAdvanceAction: 'NEXT_HERD_ROUND',
  };

  for (const pid of state.playerOrder) {
    const inMajority = Boolean(herd?.playerIds.includes(pid));
    const gotCow = newPinkCowId === pid;
    state.playerData[pid] = {
      phase: 'ROUND_RESULTS',
      inMajority,
      gotCow,
      hasPinkCow: holder === pid,
      myAnswer: state.gameData.answers[pid] || 'No answer',
      message: gotCow
        ? `🦆 QUACK! You were the only odd one out, so you’re the Odd Duck (−${PINK_COW_PENALTY} at the end unless you pass it on)!`
        : inMajority
        ? `🦆 You flocked together! +${HERD_POINTS} pts!`
        : splitHerd
        ? '🤷 Split flock! Two groups tied for biggest, so nobody scores.'
        : 'Out of the flock this round!',
    };
  }
}

function endHerdGame(state: GameState) {
  const holder: string | null = state.gameData.pinkCowHolder;
  let penalty = 0;
  if (holder && state.players[holder] && !state.players[holder].left) {
    penalty = Math.min(PINK_COW_PENALTY, state.players[holder].score);
    state.players[holder].score -= penalty;
  }
  state.phase = 'FINAL_RESULTS';
  state.hostData = { message: 'The Flock Has Spoken!', pinkCowHolder: holder, pinkCowPenalty: penalty };
  for (const pid of state.playerOrder) state.playerData[pid] = { phase: 'FINAL_RESULTS', pinkCowPenalty: pid === holder ? penalty : 0 };
}
