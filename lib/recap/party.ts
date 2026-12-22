import type { RecapFacts, RecapSpan } from './recap';

/**
 * Where party results come in. The site doesn't keep any yet, so there's no card. When it does,
 * answer here with this account's games on the days in `span` (days in `timeZone`); the card,
 * the summary and the picture are already made for it.
 */
export async function partyFacts(userId: string, span: RecapSpan, timeZone: string): Promise<RecapFacts['party']> {
  void userId; void span; void timeZone;
  return undefined;
}
