import { NextResponse } from 'next/server';
import { isGameId, type GameId } from '@/lib/games/registry';
import { loadBoard, loadBoards, saveScore } from '@/lib/games/scores';
import { clientAddress, createLimiter } from '@/lib/security/rate-limit';
import { getAuthenticatedWorkoutUserId } from '@/lib/security/server-auth';
import { ApiError, handleApiError, readJsonObject } from '@/lib/workout/api';

// A real game takes a while; more than a few scores a minute from one address is a script. It also
// slows down anyone trying names to find out who has an account.
const guests = createLimiter({ max: 5, windowMs: 10 * 60_000 });
// Signed-in scores save themselves whenever you beat your own best, which in a short game is often.
const accounts = createLimiter({ max: 40, windowMs: 10 * 60_000 });

const gameFrom = (value: unknown): GameId => (isGameId(value) ? value : 'snake');
// The answer depends on who's asking ("you"), so nothing in between may keep it.
const answer = (body: object) => NextResponse.json({ success: true, ...body }, { headers: { 'Cache-Control': 'private, no-store' } });

/** `?game=` for one game's board, `?all=1` for every game's (the arcade's lobby). */
export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const userId = await getAuthenticatedWorkoutUserId();
    if (searchParams.get('all')) return answer({ signedIn: !!userId, boards: await loadBoards(userId) });
    return answer({ signedIn: !!userId, ...await loadBoard(gameFrom(searchParams.get('game')), userId) });
  } catch (error) {
    return handleApiError(error, 'Arcade scores');
  }
}

export async function POST(request: Request) {
  try {
    const userId = await getAuthenticatedWorkoutUserId();
    const limiter = userId ? accounts : guests;
    const key = userId ?? clientAddress(request);
    if (limiter.retryAfter(key)) throw new ApiError(429, 'Too many scores from here. Try again in a few minutes.');
    const data = await readJsonObject(request);
    // The page thought it was signed in: say so instead of asking for a name it never showed a box for.
    if (data.account === true && !userId) throw new ApiError(401, 'You’re signed out.');
    limiter.hit(key);
    return answer({ signedIn: !!userId, ...await saveScore({ game: gameFrom(data.game), score: data.score, userId, name: data.name }) });
  } catch (error) {
    return handleApiError(error, 'Arcade scores');
  }
}
