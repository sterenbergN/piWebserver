// How often a phone sends its steering. Every send is a whole web request, which costs the Pi far
// more than working out the race does, so what the phones send together has to stay about the same
// however many are racing. When each sent 25 a second, three or four phones took all of the server's
// time: the TV got fewer frames and steering arrived late, and the race felt slow.

/** A sharp turn goes out this soon whatever the number of racers. Presses don't wait at all. */
const SHARP_MS = 50;
const SHARP_TURN = 0.25;
/** Less than this is a hand that isn't quite still. It goes with the next send. */
const SMALL_TURN = 0.03;
/** With nothing new to say: often enough that the race knows the phone is there (autopilot waits 2.5 s). */
const KEEPALIVE_MS = 400;

/** The gap between steering sends with this many people racing: about 40 a second in all. */
export function steerIntervalMs(racers: number): number {
  return Math.max(SHARP_MS, Math.min(160, 20 + 20 * Math.max(1, racers)));
}

/** Whether to send now. `turned` is how far the wheel is from what was last sent (0 to 2). */
export function inputDue(opts: { turned: number; held: boolean; sinceMs: number; racers: number }): boolean {
  if (opts.held) return true;
  if (opts.turned >= SHARP_TURN && opts.sinceMs >= SHARP_MS) return true;
  if (opts.turned >= SMALL_TURN) return opts.sinceMs >= steerIntervalMs(opts.racers);
  return opts.sinceMs >= KEEPALIVE_MS;
}
