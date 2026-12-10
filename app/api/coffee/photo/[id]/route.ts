import { NextResponse } from 'next/server';
import { getAuthenticatedWorkoutUserId } from '@/lib/security/server-auth';
import { isCoffeeId } from '@/lib/coffee/model';
import { readCoffeePhoto } from '@/lib/coffee/store';

// A brew photo, shown only to the account that took it.

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const missing = () => new NextResponse(null, { status: 404 });
  if (!isCoffeeId(id)) return missing();
  const userId = await getAuthenticatedWorkoutUserId();
  if (!userId) return missing();
  const file = await readCoffeePhoto(userId, id);
  if (!file) return missing();
  return new NextResponse(new Uint8Array(file), {
    headers: { 'Content-Type': 'image/webp', 'Cache-Control': 'private, max-age=604800, immutable', 'X-Content-Type-Options': 'nosniff' },
  });
}
