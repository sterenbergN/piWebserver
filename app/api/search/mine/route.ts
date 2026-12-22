import { NextResponse } from 'next/server';
import { searchMine } from '@/lib/search-mine';
import { handleApiError, readJsonObject, requireWorkoutUserId } from '@/lib/workout/api';

export const dynamic = 'force-dynamic';

const PRIVATE = { 'Cache-Control': 'private, no-store' };

/**
 * Search the signed-in person's own things: `{ q }`. A POST, so what someone looks for
 * in their journal is never part of an address, where servers and proxies would log it.
 */
export async function POST(request: Request) {
  try {
    const userId = await requireWorkoutUserId();
    const body = await readJsonObject(request);
    const q = typeof body.q === 'string' ? body.q.trim().slice(0, 100) : '';
    return NextResponse.json({ success: true, groups: q ? await searchMine(userId, q) : [] }, { headers: PRIVATE });
  } catch (error) {
    const response = handleApiError(error, 'Private search failed');
    response.headers.set('Cache-Control', PRIVATE['Cache-Control']);
    return response;
  }
}
