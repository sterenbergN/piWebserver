import { localMoment } from '@/lib/agenda/zone';
import { GAME_INFO } from '@/lib/party/catalog';
import { standings, type HallResult } from '@/lib/party/hall';
import { loadHall } from '@/lib/party/hall-store';
import { within, type RecapFacts, type RecapSpan } from './recap';

/** This account's finished party games on the days in `span` (days in `timeZone`), as the hall of fame counts them. */
export async function partyFacts(userId: string, span: RecapSpan, timeZone: string): Promise<RecapFacts['party']> {
  return partyIn(await loadHall(), userId, span, timeZone);
}

export function partyIn(results: HallResult[], userId: string, span: RecapSpan, timeZone: string): RecapFacts['party'] {
  const mine = results.filter((r) => r.players.some((p) => p.id === userId) && within(span, localMoment(r.at, timeZone).day));
  const row = standings(mine).find((r) => r.id === userId);
  if (!row) return undefined;
  const times = new Map<HallResult['game'], number>();
  for (const { game } of mine) times.set(game, (times.get(game) ?? 0) + 1);
  const [top] = [...times].sort((a, b) => b[1] - a[1]);
  // Once each isn't a favourite.
  return { games: row.games, wins: row.wins, ...(top[1] > 1 ? { favourite: GAME_INFO[top[0]].name } : {}) };
}
