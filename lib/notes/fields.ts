// Form controls on a notebook's bars, and the canvas around them.
//
// The text style bar keeps the text box focused when its buttons are pressed (so an iPad's
// keyboard stays up), by cancelling the press. A <select> or a colour <input> has to take focus
// to open, though: cancelling their press is why the font and size lists never opened. And
// the canvas's keyboard shortcuts must leave a focused control alone, or arrow keys scroll the
// page and letters switch tools instead of choosing from the list.

type Target = { tagName?: string; isContentEditable?: boolean; closest?: (selector: string) => unknown } | null | undefined;

const FIELD = 'select, input, textarea, [contenteditable="true"]';

/** A control that takes focus and keys of its own: typing, picking from a list, choosing a colour. */
export function isFormField(target: Target): boolean {
  if (!target) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName?.toUpperCase();
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}

/** Whether a press on the text style bar should keep the text box focused (anything but a form control, or what's inside one). */
export function keepsTextFocus(target: Target): boolean {
  if (!target) return true;
  if (isFormField(target)) return false;
  return !(typeof target.closest === 'function' && target.closest(FIELD));
}
