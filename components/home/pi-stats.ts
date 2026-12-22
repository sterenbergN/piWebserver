// The Pi's own numbers, for the badge at the top of Home and the Workshop room's line below
// it: asked for once when both want them together.

export type PiStats = { temp?: string; cpu?: string; uptime?: string };

let held: { at: number; answer: Promise<PiStats | null> } | null = null;

export function readPiStats(): Promise<PiStats | null> {
  if (held && Date.now() - held.at < 5_000) return held.answer;
  const answer = fetch('/api/stats').then((r) => r.json()).then((d) => (d?.success ? (d.data as PiStats) : null)).catch(() => null);
  held = { at: Date.now(), answer };
  return answer;
}
