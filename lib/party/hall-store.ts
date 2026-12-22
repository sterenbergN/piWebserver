// The hall of fame on disk: .data/party-hall/<season>.json, one file per calendar quarter, so a
// new result rewrites only this season's and past seasons are never trimmed. It isn't in
// .data/party, which holds throwaway rooms and is left out of backups.

import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import { readJson, updateJson } from '@/lib/json-store';
import { loadUsersData } from '@/lib/workout/users';
import { FORMER_PLAYER, hallBeat, lobbyHall, seasonOf, type HallResult, type LobbyHall } from './hall';
import type { GameState, HallBeat } from './types';

type SeasonFile = { version: 1; results: HallResult[] };
/** Far more than a family plays in three months; past it the season's oldest go. */
export const MAX_SEASON_RESULTS = 2000;
const SEASON_FILE = /^\d{4}-Q[1-4]\.json$/;

export const hallFolder = () => path.join(process.cwd(), '.data', 'party-hall');
const seasonFile = (season: string) => path.join(hallFolder(), `${season}.json`);
const empty = (): SeasonFile => ({ version: 1, results: [] });

const seasonFiles = async () => (await fs.readdir(hallFolder()).catch(() => [] as string[])).filter((f) => SEASON_FILE.test(f)).map((f) => path.join(hallFolder(), f));

/** Each file as last read, until it changes: every update of a TV lobby asks. Read-only for callers. */
const cache = new Map<string, { stamp: string; results: HallResult[] }>();

/** Every result, oldest first. A damaged season (already logged by the read) is left out, not fatal. */
export async function loadHall(): Promise<HallResult[]> {
  const all: HallResult[] = [];
  for (const file of await seasonFiles()) {
    const stat = await fs.stat(file).catch(() => null);
    if (!stat) continue;
    const stamp = `${stat.mtimeMs}:${stat.size}`;
    let kept = cache.get(file);
    if (kept?.stamp !== stamp) {
      const data = await readJson<SeasonFile>(file, empty()).catch(() => empty());
      kept = { stamp, results: Array.isArray(data.results) ? data.results : [] };
      cache.set(file, kept);
    }
    all.push(...kept.results);
  }
  return all.sort((a, b) => a.at - b.at);
}

/** Usernames by account id. */
export async function accountNames(): Promise<Map<string, string>> {
  return new Map((await loadUsersData()).users.map((u) => [String(u.id), String(u.username || 'Someone')]));
}

/** Save a result, once: false if that game is already in. */
export async function saveResult(result: HallResult): Promise<boolean> {
  const names = await accountNames();
  // An account deleted while the game was on: nothing of it is kept.
  const players = result.players.map((p) => (p.id && !names.has(p.id) ? { points: p.points, place: p.place, former: true as const } : p));
  return updateJson<SeasonFile, boolean>(seasonFile(seasonOf(result.at)), empty(), (data) => {
    if (data.results.some((r) => r.id === result.id)) return false;
    data.results.push({ ...result, players });
    data.results.splice(0, data.results.length - MAX_SEASON_RESULTS);
    return true;
  });
}

const recording = new Set<string>();

/**
 * Save a finished game behind the room's back: the room isn't held up, and if it fails the show goes
 * on (the next save of the room, or the first read after a restart, tries again). `done` gets what
 * the final show may add.
 */
export function recordPlay(play: NonNullable<GameState['play']>, done: (beat: HallBeat | null) => Promise<unknown>): Promise<void> {
  const { id, result, seats } = play;
  if (!result || !seats || recording.has(id)) return Promise.resolve();
  recording.add(id);
  return (async () => {
    try {
      const fresh = await saveResult(result);
      const beat = fresh ? hallBeat((await loadHall()).filter((r) => r.id !== id && r.at <= result.at), result, seats) : null;
      await done(beat);
    } catch (error) {
      console.error('Party: could not save a result to the hall of fame', error);
    } finally {
      recording.delete(id);
    }
  })();
}

/** The TV lobby's line; null when there's nothing to say or it can't be read. */
export async function loadLobbyHall(now = Date.now()): Promise<LobbyHall | null> {
  try {
    const results = await loadHall();
    if (!results.length) return null;
    const names = await accountNames();
    return lobbyHall(results, (id) => names.get(id) ?? FORMER_PLAYER, now);
  } catch {
    return null;
  }
}

/**
 * A deleted account becomes "A former player": its results stay, since they're the others' history
 * too, under a random id that leads back to nobody.
 */
export async function forgetHallPlayer(userId: string) {
  const gone = `gone-${crypto.randomBytes(8).toString('hex')}`;
  for (const file of await seasonFiles()) {
    await updateJson<SeasonFile, boolean>(file, empty(), (data) => {
      let changed = false;
      for (const r of data.results) for (const p of r.players) if (p.id === userId) { p.id = gone; changed = true; }
      return changed;
    });
  }
}

/** One account's own part of every game it played, for "Download my data": nobody else's name or score. */
export async function ownHallResults(userId: string) {
  return (await loadHall()).flatMap((r) => {
    const i = r.players.findIndex((p) => p.id === userId);
    if (i < 0) return [];
    const { points, place } = r.players[i];
    const team = r.teams?.find((t) => t.players.includes(i));
    return [{
      at: new Date(r.at).toISOString(), game: r.game, mode: r.mode, players: r.players.length, points, place,
      ...(team ? { team: team.name, teamWon: team.won } : {}),
      awards: r.awards.filter((a) => a.players.includes(i)).map(({ emoji, title, detail }) => ({ emoji, title, detail })),
    }];
  });
}
