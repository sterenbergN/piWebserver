// The rules behind sheets and popups, kept free of the DOM so they can be tested.
// components/ui/useSheet.ts wires them to the page.

/** One open sheet or popup. The last one in the stack is on top and takes the keys. */
export type Layer<T> = {
  /** What had focus when it opened; it gets focus back when it closes. */
  opener: T | null;
  /** The layer it was opened over, for when its opener has gone by the time it closes. */
  under: Layer<T> | null;
};

export function pushLayer<T>(stack: Layer<T>[], layer: Layer<T>) {
  if (stack.includes(layer)) return;
  layer.under = stack[stack.length - 1] ?? null;
  stack.push(layer);
}

/** Take a layer out wherever it is: closing one that isn't on top must leave the others alone. */
export function dropLayer<T>(stack: Layer<T>[], layer: Layer<T>) {
  const at = stack.indexOf(layer);
  if (at >= 0) stack.splice(at, 1);
}

/** Where focus goes when a layer closes: its opener, or else what opened the sheet under it, and so on. */
export function returnTarget<T>(layer: Layer<T>, stillThere: (el: T) => boolean): T | null {
  for (let l: Layer<T> | null = layer; l; l = l.under) if (l.opener && stillThere(l.opener)) return l.opener;
  return null;
}

/**
 * Tab inside a layer. `at` is the focused item's place among `count` (-1: the panel itself, or
 * nothing). Returns the place to move to at the ends, or null where the browser's own Tab is right.
 */
export function trapTab(at: number, count: number, back: boolean): number | null {
  if (!count) return -1;
  if (at < 0) return back ? count - 1 : 0;
  if (back && at === 0) return count - 1;
  if (!back && at === count - 1) return 0;
  return null;
}

/**
 * The panel's max height above the keyboard, or null to leave its own styling alone. Panels size
 * themselves with dvh, which doesn't shrink when an iPhone's keyboard opens, so they'd run off
 * the top of the smaller overlay.
 */
export function panelCap(cssMaxHeight: string, panelHeight: number, space: number): number | null {
  const own = /^[\d.]+px$/.test(cssMaxHeight) ? parseFloat(cssMaxHeight) : 0;
  return panelHeight > space + 1 || own > space + 1 ? Math.max(0, Math.floor(space)) : null;
}
