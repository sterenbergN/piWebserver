// The running order of the staged final results, shared by the TV (FinalShow) and the phones
// (PhoneFinal), so a phone says "You came 3rd!" as the TV shows third place. Pure, for tests.

import { gameStandings, type Standing } from '@/lib/party/awards';

type StandingPlayer = { id: string; score: number; left?: boolean };

/**
 * This game's finishing order: its points decide it (session totals only break ties in the order).
 * A game won another way puts its winner first: Trivia Death's escaper (`winnerId`).
 */
export function podiumStandings(
  players: Record<string, StandingPlayer>,
  order: string[],
  baseScores?: Record<string, number> | null,
  winnerId?: string | null,
): Standing[] {
  const rows = gameStandings(players, order, baseScores);
  const winner = winnerId ? rows.find((r) => r.id === winnerId) : undefined;
  if (!winner) return rows;
  const rest = rows.filter((r) => r !== winner);
  rest.forEach((r, i) => { r.place = i > 0 && rest[i - 1].points === r.points ? rest[i - 1].place : i + 2; });
  return [{ ...winner, place: 1 }, ...rest];
}

/** A step of the podium: everyone sharing a place stands on it together. */
export type Tier = { place: number; ids: string[] };

/** The podium's steps (places 1–3 that someone holds), first place first. */
export function podiumTiers(standings: Standing[]): Tier[] {
  const tiers: Tier[] = [];
  for (const r of standings) {
    if (r.place > 3) break;
    const tier = tiers.find((t) => t.place === r.place);
    if (tier) tier.ids.push(r.id);
    else tiers.push({ place: r.place, ids: [r.id] });
  }
  return tiers;
}

export type PlanStep =
  | { kind: 'award'; index: number }
  | { kind: 'tier'; place: number }
  | { kind: 'drumroll' }
  | { kind: 'winner' }
  | { kind: 'board' };

/** When the first award lands: after the narrator's "That's the game!" line. */
export const FIRST_BEAT_MS = 2800;
export const AWARD_MS = 2800;
export const TIER_MS = 2200;
/** The drumroll sound runs ~1.7 s; the winner lands just after it. */
export const DRUMROLL_MS = 2000;
export const WINNER_MS = 2600;

/**
 * Awards one at a time, then the podium from the lowest step up (3rd → 2nd), a drumroll, the
 * winner, and finally the board with the next-game vote. `at[i]` is when `steps[i]` lands, in
 * ms after the results appear.
 */
export function finalPlan(awardCount: number, tiers: Tier[]): { at: number[]; steps: PlanStep[] } {
  const at: number[] = [];
  const steps: PlanStep[] = [];
  let t = FIRST_BEAT_MS;
  for (let i = 0; i < awardCount; i++) { at.push(t); steps.push({ kind: 'award', index: i }); t += AWARD_MS; }
  for (const tier of [...tiers].reverse()) {
    if (tier.place === 1) continue;
    at.push(t); steps.push({ kind: 'tier', place: tier.place }); t += TIER_MS;
  }
  at.push(t); steps.push({ kind: 'drumroll' }); t += DRUMROLL_MS;
  at.push(t); steps.push({ kind: 'winner' }); t += WINNER_MS;
  at.push(t); steps.push({ kind: 'board' });
  return { at, steps };
}

/** The beat at which `place`'s step appears (the winner beat for 1st). */
export function tierStep(plan: { steps: PlanStep[] }, place: number): number {
  const i = plan.steps.findIndex((s) => (place === 1 ? s.kind === 'winner' : s.kind === 'tier' && s.place === place));
  // Below the podium: when the board shows everyone.
  return i >= 0 ? i : plan.steps.length - 1;
}
