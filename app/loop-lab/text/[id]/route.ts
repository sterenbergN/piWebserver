import { PROCESS_CONTENT } from '@/lib/loop-lab/content';
import { isProcessId, PROCESSES } from '@/lib/loop-lab/processes';

// One process's written parts, for the bench: there the process changes without a page load, and
// all of them together are over 100 KB. Made once at build time, like the reference pages.
export const dynamic = 'force-static';
export const dynamicParams = false;

export function generateStaticParams() {
  return PROCESSES.map((p) => ({ id: p.id }));
}

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isProcessId(id)) return Response.json({ error: 'No such process' }, { status: 404 });
  return Response.json(PROCESS_CONTENT[id]);
}
