import { NextResponse } from 'next/server';
import { isAdminAuthenticated } from '@/lib/security/server-auth';
import { clientAddress, createLimiter } from '@/lib/security/rate-limit';
import { visitLog } from '@/lib/visit-log';

export async function GET() {
  try {
    const isAdmin = await isAdminAuthenticated();
    if (!isAdmin) {
      return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
    }

    return NextResponse.json({ success: true, visits: await visitLog().all() });
  } catch (error) {
    console.error("Analytics GET Error:", error);
    return NextResponse.json({ success: false, message: "Error reading analytics" }, { status: 500 });
  }
}

// Crawlers, link-preview fetchers and monitoring tools, by user agent.
const BOT = /bot|crawl|spider|slurp|preview|facebookexternalhit|whatsapp|telegram|discord|slack|curl|wget|python|headless|lighthouse|monitor|uptime/i;
// One browser can't plausibly view more than this many pages a minute.
const perVisitor = createLimiter({ max: 30, windowMs: 60_000 });

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => null);
    const raw = typeof body?.path === 'string' ? body.path : '/';
    // Only site paths, trimmed of query strings and capped in length.
    const visitPath = raw.startsWith('/') ? raw.split(/[?#]/)[0].slice(0, 200) : '/';

    // Count people, not bots, floods, or the site owner's own browsing.
    const ip = clientAddress(request);
    if (BOT.test(request.headers.get('user-agent') || '') || perVisitor.retryAfter(ip) || await isAdminAuthenticated()) {
      return NextResponse.json({ success: true, counted: false });
    }
    perVisitor.hit(ip);

    visitLog().add({ timestamp: new Date().toISOString(), path: visitPath });
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Analytics POST Error:", error);
    return NextResponse.json({ success: false }, { status: 500 });
  }
}
