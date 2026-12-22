/** Where an arrow, Home or End key takes a row of tabs, or null for any other key. It goes round at the ends. */
export function nextTab(key: string, at: number, count: number): number | null {
  if (count < 1) return null;
  switch (key) {
    case 'home': return 0;
    case 'end': return count - 1;
    case 'arrowright': return (at + 1) % count;
    case 'arrowleft': return at < 0 ? count - 1 : (at - 1 + count) % count;
    default: return null;
  }
}
