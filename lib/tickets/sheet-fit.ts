// Fitting the feedback sheet to what an iPhone actually shows above its keyboard.
//
// The sheet follows the visual viewport. It used to scroll the focused box into view on every
// viewport event, including the scrolls iOS makes itself to keep the caret visible while you type.
// Once the box was taller than the space above the keyboard, the two fought on every keystroke and
// typing froze. Now the box is capped to the visible space, and a field is only brought into view
// when that space changes size (the keyboard opening), never when iOS scrolls.

export type SheetFit = { height: number; offset: number };

/** What changed since the last fit, or null when nothing did. `reveal`: bring the focused field into view. */
export function nextSheetFit(prev: SheetFit | null, height: number, offset: number): { fit: SheetFit; reveal: boolean } | null {
  const fit = { height: Math.round(height), offset: Math.round(offset) };
  if (prev && prev.height === fit.height && prev.offset === fit.offset) return null;
  return { fit, reveal: !prev || prev.height !== fit.height };
}

/** The tallest the message box may grow, so it always fits on screen with the sheet's other rows. */
export const messageMaxHeight = (visibleHeight: number) => Math.max(96, Math.round(visibleHeight * 0.3));
