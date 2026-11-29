/**
 * The pressed key in lower case, or '' when the event has none. Chrome fires `keydown` with no `key`
 * when you pick an autofill suggestion, so `e.key.toLowerCase()` throws there.
 */
export const lowerKey = (e: { key?: unknown }) => (typeof e.key === 'string' ? e.key.toLowerCase() : '');
