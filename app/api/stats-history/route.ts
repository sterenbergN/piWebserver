import { NextResponse } from 'next/server';
import { statsHistory } from '@/lib/stats-collector';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    return NextResponse.json({ success: true, history: await statsHistory() });
  } catch {
    return NextResponse.json({ success: false, history: [] });
  }
}
