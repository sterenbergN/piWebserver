// Arcade scores on disk. Signed in, a score belongs to the account: each account's best at each game,
// in .data/arcade/bests.json by account id. Signed out, it's a name on the game's top-10 file, where
// every score went before accounts counted (public/uploads/leaderboard; those entries stay as they are).
// A game's board is both together, with names in place of ids.

import path from 'path';
import { readJson, updateJson } from '@/lib/json-store';
import { ApiError } from '@/lib/workout/api';
import { loadUsersData } from '@/lib/workout/users';
import { GAMES, type GameId } from './registry';

const BOARD_SIZE = 10;
const NAME_MAX = 20;

type NamedEntry = { name: string; score: number; date: string; /** Signed out when it was saved. Missing on entries from before accounts counted. */ guest?: true };
type Bests = { version: 1; games: Partial<Record<GameId, Record<string, { score: number; date: string }>>> };
export type BoardEntry = NamedEntry & { you?: true };
export type Board = { leaderboard: BoardEntry[]; /** Your best here (0 with none, or signed out). */ best: number };

const bestsFile = () => path.join(process.cwd(), '.data', 'arcade', 'bests.json');
const noBests = (): Bests => ({ version: 1, games: {} });
// Snake's file predates the others.
const namedFile = (game: GameId) => path.join(process.cwd(), 'public', 'uploads', 'leaderboard', game === 'snake' ? 'leaderboard.json' : `leaderboard-${game}.json`);

const usernames = async () => new Map((await loadUsersData()).users.map((u) => [String(u.id), String(u.username || '')]));

/** Best first; equal scores go to whoever got there first. */
const byScore = (a: BoardEntry, b: BoardEntry) => b.score - a.score || a.date.localeCompare(b.date);

function merge(named: NamedEntry[], bests: Record<string, { score: number; date: string }> = {}, names: Map<string, string>, you: string | null): Board {
  const accounts = Object.entries(bests).flatMap(([id, best]): BoardEntry[] => {
    const name = names.get(id);
    return name ? [{ name, ...best, ...(id === you ? { you: true as const } : {}) }] : [];
  });
  return { leaderboard: [...named, ...accounts].sort(byScore).slice(0, BOARD_SIZE), best: (you && bests[you]?.score) || 0 };
}

export async function loadBoard(game: GameId, you: string | null): Promise<Board> {
  const [named, bests, names] = await Promise.all([readJson<NamedEntry[]>(namedFile(game), []), readJson(bestsFile(), noBests()), usernames()]);
  return merge(named, bests.games[game], names, you);
}

/** Every game's board, for the arcade's lobby. One game's damaged file (already logged) leaves out that file only. */
export async function loadBoards(you: string | null): Promise<Record<GameId, Board>> {
  const [bests, names] = await Promise.all([readJson(bestsFile(), noBests()), usernames()]);
  const boards = await Promise.all(GAMES.map(async (g) => [g.id, merge(await readJson<NamedEntry[]>(namedFile(g.id), []).catch(() => []), bests.games[g.id], names, you)] as const));
  return Object.fromEntries(boards) as Record<GameId, Board>;
}

/** How a name reads, whatever its capitals, spacing, look-alike letter forms or invisible characters. */
const readsAs = (name: string) => name.normalize('NFKD').replace(/[\p{Cf}\p{Mn}]/gu, '').replace(/\s+/g, '').toLowerCase();

/** The name a guest may use, or an error saying why not. */
async function guestName(raw: unknown): Promise<string> {
  const name = typeof raw === 'string' ? raw.trim().slice(0, NAME_MAX).trim() : '';
  if (!name || !readsAs(name)) throw new ApiError(400, 'Enter a name.');
  for (const username of (await usernames()).values()) {
    if (username && [username, username.slice(0, NAME_MAX)].some((u) => readsAs(u) === readsAs(name))) {
      throw new ApiError(400, 'That name belongs to an account here. Sign in to use it, or pick another.');
    }
  }
  return name;
}

export type Saved = Board & {
  /** It beat your own best (always, for a guest). */
  improved: boolean;
  /** It beat everyone's, and there was someone to beat. */
  record: boolean;
};

/** Save one finished game. `userId` comes from the session; a signed-in player's `name` is ignored. */
export async function saveScore({ game, score, userId, name }: { game: GameId; score: unknown; userId: string | null; name?: unknown }): Promise<Saved> {
  if (typeof score !== 'number' || !Number.isInteger(score) || score <= 0 || !GAMES.find((g) => g.id === game)!.valid(score)) throw new ApiError(400, 'That score doesn’t look right.');
  const date = new Date().toISOString();
  const [top] = (await loadBoard(game, userId)).leaderboard;
  let improved = true;
  if (userId) {
    improved = await updateJson<Bests, boolean>(bestsFile(), noBests(), (data) => {
      const mine = (data.games[game] ??= {});
      if (score <= (mine[userId]?.score ?? 0)) return false;
      mine[userId] = { score, date };
      return true;
    });
  } else {
    const entry: NamedEntry = { name: await guestName(name), score, date, guest: true };
    await updateJson<NamedEntry[]>(namedFile(game), [], (list) => {
      list.push(entry);
      list.sort((a, b) => b.score - a.score);
      list.splice(BOARD_SIZE);
    });
  }
  return { ...(await loadBoard(game, userId)), improved, record: !!top && score > top.score };
}

/** A deleted account's bests go with it. */
export async function forgetArcadeScores(userId: string) {
  await updateJson<Bests, boolean>(bestsFile(), noBests(), (data) => {
    let changed = false;
    for (const bests of Object.values(data.games)) if (bests && userId in bests) { delete bests[userId]; changed = true; }
    return changed;
  });
}

/** One account's bests, for "Download my data". */
export async function ownArcadeBests(userId: string) {
  const { games } = await readJson(bestsFile(), noBests());
  return Object.fromEntries(Object.entries(games).flatMap(([game, bests]) => (bests?.[userId] ? [[game, bests[userId]]] : [])));
}
