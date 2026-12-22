// The party's hall of fame, as plain sums: what one finished game is kept as, the season tables,
// head-to-heads and records. No files and no accounts' names in here (hall-store.ts has those), so
// it's safe to import from the pages.

import { podiumStandings } from '@/components/party/show/finalShowPlan';
import { computeAwards } from './awards';
import { GAME_INFO, MODE_PICKER, gameMode } from './catalog';
import { teamLabel, type Team } from './clue-words';
import type { GameState, GameType, HallBeat } from './types';

/** Someone in a finished game: an account (`id`), a guest by name, or neither if they asked not to be kept. */
export type HallPlayer = { id?: string; guest?: string; /** Their account was deleted before the result was saved. */ former?: true; points: number; place: number };
export type HallAward = { emoji: string; title: string; detail: string; players: number[] };
/** One finished game. `players` in awards and teams are positions in `players`. */
export type HallResult = {
  id: string;
  /** When it ended. */
  at: number;
  game: GameType;
  mode?: string;
  /** Best first. */
  players: HallPlayer[];
  teams?: { name: string; players: number[]; won: boolean }[];
  awards: HallAward[];
};

// ─── From a room to a result ───────────────────────────────────────────────────

/** The room has someone from the site in it: a stranger's room of guests isn't the household's history. */
export const isHouseholdRoom = (state: Pick<GameState, 'people' | 'aiOwner'>) =>
  !!state.aiOwner || Object.values(state.people ?? {}).some((p) => !!p.userId);

/** The game is being stopped before its end, so its scores don't count. */
export function isCutShort(state: GameState): boolean {
  if (state.phase === 'TOO_FEW') return true;
  return state.gameType === 'kart-clash' && state.phase === 'FINAL_RESULTS'
    && Array.isArray(state.gameData?.heats) && state.gameData.heats.some((h: { status?: string }) => h.status !== 'completed');
}

function modeOf(state: GameState, players: number): string | undefined {
  if (state.gameType === 'kart-clash') return state.gameData?.format === 'tournament' ? 'Tournament' : 'Grand Prix';
  const id = gameMode(state.gameType, state.settings?.mode, players);
  // Without the emoji its button has.
  return MODE_PICKER[state.gameType]?.find((m) => m.id === id)?.label.replace(/^\P{L}+/u, '');
}

/**
 * What to keep of the game this room has just finished, with the seat each player had (for the
 * room's own screens). Null when there's nothing to keep: stopped early, fewer than two people
 * left, nobody scored, or nobody from the site is in the room. Bots aren't in `players`, so they never count.
 */
export function buildResult(state: GameState, at: number): { result: HallResult; seats: string[] } | null {
  if (state.phase !== 'FINAL_RESULTS' || !state.play || state.play.cut || !isHouseholdRoom(state)) return null;
  const winnerId = state.gameType === 'trivia-death' ? state.hostData?.winnerId : null;
  // The same order the TV's podium has.
  const rows = podiumStandings(state.players, state.playerOrder, state.gameData?.baseScores, winnerId);
  if (rows.length < 2 || (rows.every((r) => r.points === 0) && !rows.some((r) => r.id === winnerId))) return null;
  const seats = rows.map((r) => r.id);
  const seatsOf = (ids: string[]) => ids.map((id) => seats.indexOf(id)).filter((i) => i >= 0);
  const players = rows.map((r): HallPlayer => {
    const person = state.people?.[r.id];
    const who = person?.userId ? { id: person.userId } : person?.unnamed ? {} : { guest: state.players[r.id].name };
    return { ...who, points: Math.round(r.points), place: r.place };
  });
  const teams: string[][] | null = state.gameType === 'clue-crew' && Array.isArray(state.gameData?.teams) ? state.gameData.teams : null;
  const mode = modeOf(state, rows.length);
  return {
    seats,
    result: {
      id: state.play.id,
      at,
      game: state.gameType,
      ...(mode ? { mode } : {}),
      players,
      ...(teams ? { teams: teams.map((ids, i) => ({ name: teamLabel(i as Team), players: seatsOf(ids), won: state.gameData.winner === i })) } : {}),
      awards: computeAwards(state).map(({ emoji, title, detail, playerIds }) => ({ emoji, title, detail, players: seatsOf(playerIds) })),
    },
  };
}

// ─── Seasons and nights, by the clock where the site runs ──────────────────────

const pad = (n: number) => String(n).padStart(2, '0');

/** The calendar quarter a moment falls in, e.g. "2026-Q4". */
export function seasonOf(at: number): string {
  const d = new Date(at);
  return `${d.getFullYear()}-Q${Math.floor(d.getMonth() / 3) + 1}`;
}

/** "Oct to Dec 2026" */
export function seasonLabel(key: string): string {
  const [year, quarter] = key.split('-Q');
  return `${['Jan to Mar', 'Apr to Jun', 'Jul to Sep', 'Oct to Dec'][Number(quarter) - 1] ?? key} ${year}`;
}

/** A party runs past midnight: until 5 in the morning it's still the evening before. */
const NIGHT_ENDS_HOUR = 5;
export function nightOf(at: number): string {
  const d = new Date(at);
  const day = new Date(d.getFullYear(), d.getMonth(), d.getDate() - (d.getHours() < NIGHT_ENDS_HOUR ? 1 : 0));
  return `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`;
}

// ─── Tables ────────────────────────────────────────────────────────────────────

/** What a place is worth: one for playing and one for everyone who finished below, so a full room's win is worth more. */
export const placePoints = (players: Pick<HallPlayer, 'place'>[], place: number) => 1 + players.filter((p) => p.place > place).length;
export const POINTS_RULE = 'Each game gives you 1 point for playing and 1 more for every player who finished below you, so winning a big game counts for more. Tied players share a place.';

/** A win is first place with someone below it: a game everyone ties has no winner. */
const winnersOf = (r: HallResult) => {
  const first = r.players.filter((p) => p.place === 1);
  return first.length < r.players.length ? first : [];
};
const wonBy = (r: HallResult, id: string) => winnersOf(r).some((p) => p.id === id);

export type StandingRow = { id: string; points: number; games: number; wins: number; /** Tied rows share it (1, 2, 2, 4). */ place: number };

/** Accounts only, by points. Equal points share a place; wins only decide who's written first. */
export function standings(results: HallResult[]): StandingRow[] {
  const rows = new Map<string, StandingRow>();
  for (const r of results) {
    for (const p of r.players) {
      if (!p.id) continue;
      const row = rows.get(p.id) ?? { id: p.id, points: 0, games: 0, wins: 0, place: 0 };
      row.points += placePoints(r.players, p.place);
      row.games++;
      if (wonBy(r, p.id)) row.wins++;
      rows.set(p.id, row);
    }
  }
  const list = [...rows.values()].sort((a, b) => b.points - a.points || b.wins - a.wins || a.games - b.games);
  list.forEach((row, i) => { row.place = i > 0 && list[i - 1].points === row.points ? list[i - 1].place : i + 1; });
  return list;
}

const leaders = (results: HallResult[]) => standings(results).filter((r) => r.place === 1).map((r) => r.id);

export type HeadToHead = { a: string; b: string; games: number; aWins: number; bWins: number; ties: number; byGame: { game: GameType; aWins: number; bWins: number; ties: number }[] };

/** Every pair of accounts that has played together: who finished above whom. */
export function headToHeads(results: HallResult[]): HeadToHead[] {
  const pairs = new Map<string, HeadToHead>();
  for (const r of results) {
    const people = r.players.filter((p): p is HallPlayer & { id: string } => !!p.id).sort((x, y) => (x.id < y.id ? -1 : 1));
    for (let i = 0; i < people.length; i++) {
      for (let j = i + 1; j < people.length; j++) {
        const [a, b] = [people[i], people[j]];
        const key = `${a.id}\n${b.id}`;
        const pair = pairs.get(key) ?? { a: a.id, b: b.id, games: 0, aWins: 0, bWins: 0, ties: 0, byGame: [] };
        pairs.set(key, pair);
        let game = pair.byGame.find((g) => g.game === r.game);
        if (!game) pair.byGame.push(game = { game: r.game, aWins: 0, bWins: 0, ties: 0 });
        const outcome = a.place < b.place ? 'aWins' : a.place > b.place ? 'bWins' : 'ties';
        pair.games++;
        pair[outcome]++;
        game[outcome]++;
      }
    }
  }
  return [...pairs.values()];
}

// ─── Records ───────────────────────────────────────────────────────────────────

export type HallRecords = {
  /** Most games won in a row, counting only the ones they played. `since` is when the run began. */
  run: { id: string; value: number; since: number; until: number } | null;
  /** Most games one person played in a night. */
  night: { ids: string[]; value: number; night: string } | null;
  /** The biggest win at each game: scores only compare within one game. */
  margins: { game: GameType; id: string; value: number; at: number }[];
};

/** A record goes to whoever got there first; equalling it doesn't take it. `results` oldest first. */
export function hallRecords(results: HallResult[]): HallRecords {
  let run: HallRecords['run'] = null;
  let night: HallRecords['night'] = null;
  const margins = new Map<GameType, HallRecords['margins'][number]>();
  const runs = new Map<string, { value: number; since: number }>();
  const nights = new Map<string, number>();
  for (const r of results) {
    const winners = winnersOf(r);
    const tonight = nightOf(r.at);
    for (const { id } of r.players) {
      if (!id) continue;
      const played = (nights.get(`${tonight}\n${id}`) ?? 0) + 1;
      nights.set(`${tonight}\n${id}`, played);
      if (!night || played > night.value) night = { ids: [id], value: played, night: tonight };
      else if (played === night.value && night.night === tonight) night.ids.push(id);
      if (!winners.length) continue; // a game everyone tied neither adds to a run nor ends it
      const won = wonBy(r, id);
      const mine = won ? { value: (runs.get(id)?.value ?? 0) + 1, since: runs.get(id)?.since ?? r.at } : null;
      if (mine) runs.set(id, mine); else runs.delete(id);
      if (mine && (!run || mine.value > run.value)) run = { id, ...mine, until: r.at };
    }
    // One clear winner, and scores that decided it (Trivia Death's escaper can win from behind).
    const [winner] = winners;
    if (winners.length !== 1 || !winner.id) continue;
    const value = winner.points - Math.max(...r.players.filter((p) => p !== winner).map((p) => p.points));
    const best = margins.get(r.game);
    if (value > 0 && (!best || value > best.value)) margins.set(r.game, { game: r.game, id: winner.id, value, at: r.at });
  }
  return { run, night, margins: [...margins.values()] };
}

/** A run or a long night is only news from here up. */
const RUN_NEWS = 3;
const NIGHT_NEWS = 5;

/**
 * What the final show may add after everyone's points: a new season leader, else a record. Null when
 * nothing changed hands. A run or a night that already holds the record isn't announced again each game.
 */
export function hallBeat(before: HallResult[], result: HallResult, seats: string[]): HallBeat | null {
  const seatsOf = (ids: string[]) => ids.flatMap((id) => { const i = result.players.findIndex((p) => p.id === id); return i >= 0 ? [seats[i]] : []; });
  const season = before.filter((r) => seasonOf(r.at) === seasonOf(result.at));
  const was = leaders(season);
  const now = leaders([...season, result]);
  if (now.length === 1 && !(was.length === 1 && was[0] === now[0]) && seatsOf(now).length) return { kind: 'lead', playerIds: seatsOf(now), value: 0 };

  const old = hallRecords(before);
  const next = hallRecords([...before, result]);
  if (next.run && next.run.value > (old.run?.value ?? 0) && next.run.value >= RUN_NEWS
    && ((old.run?.value ?? 0) < RUN_NEWS || old.run?.id !== next.run.id || old.run.since !== next.run.since)) {
    return { kind: 'run', playerIds: seatsOf([next.run.id]), value: next.run.value };
  }
  const margin = next.margins.find((m) => m.game === result.game);
  const oldMargin = old.margins.find((m) => m.game === result.game);
  if (margin && oldMargin && margin.value > oldMargin.value) return { kind: 'margin', playerIds: seatsOf([margin.id]), value: margin.value };
  if (next.night && next.night.value > (old.night?.value ?? 0) && next.night.value >= NIGHT_NEWS
    && ((old.night?.value ?? 0) < NIGHT_NEWS || old.night?.night !== next.night.night)) {
    return { kind: 'night', playerIds: seatsOf(next.night.ids), value: next.night.value };
  }
  return null;
}

export const nameList = (names: string[]) => (names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0] ?? '');

/** The beat as the TV writes and reads it, with the names the room knows people by. */
export function hallBeatLine(beat: HallBeat, gameType: string, nameOf: (playerId: string) => string): string {
  const who = nameList(beat.playerIds.map(nameOf));
  switch (beat.kind) {
    case 'lead': return `${who} takes the season lead!`;
    case 'run': return `New record: ${who} has won ${beat.value} in a row!`;
    case 'margin': return `New record: ${who} has the biggest ${GAME_INFO[gameType as GameType]?.name ?? 'party'} win, by ${beat.value.toLocaleString('en-US')}!`;
    case 'night': return `New record: ${beat.value} games in one night for ${who}!`;
  }
}

// ─── The TV lobby's line ───────────────────────────────────────────────────────

export type LobbyHall = { season?: { label: string; names: string }; night?: { names: string } };

/** Who leads this season (or won the last one, before its first game), and who won the last night before tonight. */
export function lobbyHall(results: HallResult[], nameOf: (id: string) => string, now: number): LobbyHall | null {
  if (!results.length) return null;
  const names = (ids: string[]) => nameList(ids.map(nameOf));
  const out: LobbyHall = {};
  const last = results[results.length - 1];
  const current = seasonOf(now);
  const inSeason = leaders(results.filter((r) => seasonOf(r.at) === current));
  const top = inSeason.length ? inSeason : leaders(results.filter((r) => seasonOf(r.at) === seasonOf(last.at)));
  if (top.length) out.season = { label: inSeason.length ? 'Season leader' : 'Last season’s champion', names: names(top) };
  const tonight = nightOf(now);
  const before = results.filter((r) => nightOf(r.at) < tonight);
  if (before.length) {
    const night = nightOf(before[before.length - 1].at);
    const won = leaders(before.filter((r) => nightOf(r.at) === night));
    if (won.length) out.night = { names: names(won) };
  }
  return out.season || out.night ? out : null;
}

// ─── The page ──────────────────────────────────────────────────────────────────

/** People are positions in `people`: account ids stay on the server. */
export type HallTable = { who: number; points: number; games: number; wins: number; place: number }[];
export type HallView = {
  people: { name: string; you?: true }[];
  seasons: { key: string; label: string; current: boolean; games: number; table: HallTable }[];
  allTime: { games: number; table: HallTable };
  games: { game: GameType; plays: number; table: HallTable }[];
  pairs: { a: number; b: number; games: number; aWins: number; bWins: number; ties: number; byGame: HeadToHead['byGame'] }[];
  records: {
    run: { who: number; value: number; when: string } | null;
    night: { who: number[]; value: number; when: string } | null;
    margins: { game: GameType; who: number; value: number; when: string }[];
  };
  awards: { who: number; list: { emoji: string; title: string; game: GameType; count: number }[] }[];
  recent: {
    id: string; when: string; game: GameType; mode?: string;
    players: { name: string; guest?: true; you?: true; points: number; place: number }[];
    teams?: { name: string; players: string[]; won: boolean }[];
    awards: { emoji: string; title: string; names: string[] }[];
  }[];
};

export const FORMER_PLAYER = 'A former player';
const RECENT = 25;

/** Everything on the page, with names in place of ids. `now` picks the current season. */
export function hallView(results: HallResult[], names: Map<string, string>, you: string | null, now: number): HallView {
  const people: HallView['people'] = [];
  const at = new Map<string, number>();
  const who = (id: string) => {
    if (!at.has(id)) at.set(id, people.push({ name: names.get(id) ?? FORMER_PLAYER, ...(id === you ? { you: true as const } : {}) }) - 1);
    return at.get(id)!;
  };
  const table = (list: HallResult[]): HallTable => standings(list).map(({ id, ...row }) => ({ who: who(id), ...row }));
  // Written here, not in the browser: these are the household's days whoever is looking from where.
  const day = (ms: number) => new Date(ms).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  const nameOf = (p: HallPlayer) => (p.id ? names.get(p.id) ?? FORMER_PLAYER : p.former ? FORMER_PLAYER : p.guest ?? 'A guest');

  const current = seasonOf(now);
  const seasons = [...new Set([current, ...results.map((r) => seasonOf(r.at))])].sort().reverse();
  const gamesPlayed = [...new Set(results.map((r) => r.game))].map((game) => ({ game, list: results.filter((r) => r.game === game) })).sort((a, b) => b.list.length - a.list.length);
  const records = hallRecords(results);

  const awards = new Map<string, Map<string, { emoji: string; title: string; game: GameType; count: number }>>();
  for (const r of results) {
    for (const a of r.awards) {
      for (const i of a.players) {
        const id = r.players[i]?.id;
        if (!id) continue;
        const mine = awards.get(id) ?? new Map();
        const key = `${r.game}:${a.title}`;
        mine.set(key, { emoji: a.emoji, title: a.title, game: r.game, count: (mine.get(key)?.count ?? 0) + 1 });
        awards.set(id, mine);
      }
    }
  }

  return {
    people, // filled in as the rest is worked out
    allTime: { games: results.length, table: table(results) },
    seasons: seasons.map((key) => {
      const list = results.filter((r) => seasonOf(r.at) === key);
      return { key, label: seasonLabel(key), current: key === current, games: list.length, table: table(list) };
    }),
    games: gamesPlayed.map(({ game, list }) => ({ game, plays: list.length, table: table(list) })),
    pairs: headToHeads(results).map(({ a, b, ...rest }) => ({ a: who(a), b: who(b), ...rest })),
    records: {
      run: records.run && { who: who(records.run.id), value: records.run.value, when: day(records.run.until) },
      night: records.night && { who: records.night.ids.map(who), value: records.night.value, when: day(new Date(`${records.night.night}T12:00`).getTime()) },
      margins: records.margins.sort((a, b) => b.at - a.at).map((m) => ({ game: m.game, who: who(m.id), value: m.value, when: day(m.at) })),
    },
    awards: [...awards].map(([id, list]) => ({ who: who(id), list: [...list.values()].sort((a, b) => b.count - a.count) })),
    recent: results.slice(-RECENT).reverse().map((r) => ({
      id: r.id, when: day(r.at), game: r.game, ...(r.mode ? { mode: r.mode } : {}),
      players: r.players.map((p) => ({ name: nameOf(p), ...(p.id || p.former ? {} : { guest: true as const }), ...(p.id && p.id === you ? { you: true as const } : {}), points: p.points, place: p.place })),
      ...(r.teams ? { teams: r.teams.map((t) => ({ name: t.name, won: t.won, players: t.players.map((i) => nameOf(r.players[i])) })) } : {}),
      awards: r.awards.map((a) => ({ emoji: a.emoji, title: a.title, names: a.players.map((i) => nameOf(r.players[i])) })),
    })),
  };
}
