import { createLimiter } from '../security/rate-limit';
import { clueProblem, cleanClue } from './clue-words';

// Clue Crew's "what would the AI have said?": after a clue-giver gives a clue, the
// room's AI works out its own best clue for the same team's words. It runs in the
// background and never holds up a turn. It uses the AI access of whoever created
// the room (the admin, or an account the admin allowed), so an open party page
// can't spend the site's AI. No AI, no access or a failed reply: nothing is shown.

/** Whose AI access a room uses: captured when the room is created (see the create route). */
export type AiOwner = { key: string; who: { userId: string | null; isAdmin: boolean } };

export type AiClue = { clue: string; count: number; words: string[] };

/** What the AI is shown: the board, split by who each unrevealed word belongs to. */
export type ClueBoard = {
  ours: string[];
  theirs: string[];
  blanks: string[];
  trap: string | null;
  /** Revealed words: no longer in play, but still not allowed as a clue. */
  used: string[];
};

/** Sends the prompt and returns the reply, or null when this owner has no AI to use. */
export type ClueAiRunner = (prompt: string, owner: AiOwner) => Promise<string | null>;

export function buildCluePrompt(board: ClueBoard): string {
  return [
    'You are the clue-giver in a word-association party game. Two teams share a board of words.',
    'Give ONE single-word clue that links as many of YOUR team\'s words as you can, without pointing at any word that isn\'t yours.',
    '',
    `Your team's words: ${board.ours.join(', ')}`,
    `The other team's words (avoid): ${board.theirs.join(', ') || 'none'}`,
    `Blank words (avoid): ${board.blanks.join(', ') || 'none'}`,
    board.trap ? `The trap word (must be avoided at all costs; picking it loses the game): ${board.trap}` : null,
    board.used.length ? `Already revealed (not in play): ${board.used.join(', ')}` : null,
    '',
    'Rules for the clue: one word, letters only, not a word on the board, not part of a board word, and not a board word with letters added (no plurals or compounds of them).',
    'Prefer a safe clue for 2 to 4 words over a risky one for more.',
    '',
    'Reply with only this JSON and nothing else:',
    '{"clue": "WORD", "count": 2, "words": ["first word it links", "second word it links"]}',
  ].filter((l) => l !== null).join('\n');
}

/** Why an AI reply gave no clue: not JSON we could read, a clue the game refuses, or none of its own team's words. */
export type AiClueProblem = 'unreadable' | 'refused' | 'off-team';

/**
 * The AI's clue from its reply, checked by the same rules as a person's (clueProblem).
 * Only the team's own words count; the number is how many of those it named.
 */
export function parseAiClue(reply: string, board: ClueBoard): { clue: AiClue } | { problem: AiClueProblem } {
  const match = reply.match(/\{[\s\S]*\}/);
  if (!match) return { problem: 'unreadable' };
  let parsed: { clue?: unknown; words?: unknown };
  try {
    parsed = JSON.parse(match[0]);
  } catch {
    return { problem: 'unreadable' };
  }
  if (typeof parsed?.clue !== 'string') return { problem: 'unreadable' };
  const allWords = [...board.ours, ...board.theirs, ...board.blanks, ...board.used, ...(board.trap ? [board.trap] : [])];
  if (clueProblem(parsed.clue, allWords)) return { problem: 'refused' };
  const ours = new Map(board.ours.map((w) => [w.toUpperCase(), w]));
  const named = Array.isArray(parsed.words) ? parsed.words.filter((w): w is string => typeof w === 'string') : [];
  const words = [...new Set(named.map((w) => w.trim().toUpperCase()))].filter((w) => ours.has(w)).map((w) => ours.get(w)!);
  if (!words.length) return { problem: 'off-team' };
  return { clue: { clue: cleanClue(parsed.clue), count: words.length, words } };
}

/** The AI's clue from its reply, or null when it gave none the game can use. */
export function readAiClue(reply: string, board: ClueBoard): AiClue | null {
  const result = parseAiClue(reply, board);
  return 'clue' in result ? result.clue : null;
}

// Plenty for a long night of games; past it the AI sits out until the hour is up.
const limiter = createLimiter({ max: 80, windowMs: 60 * 60_000 });
// Nobody waits for it (it's shown when it lands, or at the end), so a slow one is let finish.
const TIMEOUT_MS = 180_000;

/** The real thing: the owner's own AI key, or the site's if they may share it. Loaded lazily so tests never touch it. */
const siteRunner: ClueAiRunner = async (prompt, owner) => {
  const [{ getAiSettings, connectionFor }, { providerFor }, { currentCatalog, modelForTask }] = await Promise.all([
    import('../ai/settings'),
    import('../ai/providers'),
    import('../ai/catalog'),
  ]);
  const conn = connectionFor(await getAiSettings(), owner.who);
  if (!conn) return null;
  const provider = providerFor(conn.provider);
  const model = modelForTask(conn, await currentCatalog(conn, provider), 'party').id;
  // One word needs little thought: left to think as long as it liked, it ran past the limit.
  return provider.generate({ apiKey: conn.apiKey, model, prompt, timeoutMs: TIMEOUT_MS, quick: true });
};

let runner: ClueAiRunner = siteRunner;

/** Tests swap in a stand-in provider; null puts the real one back. */
export function setClueAiRunner(next: ClueAiRunner | null) {
  runner = next ?? siteRunner;
}

/** Files a self-filed ticket for a failure worth a look. Never throws. */
async function report(title: string) {
  try {
    const { recordServerIssue } = await import('../tickets/auto-store');
    recordServerIssue({ source: 'ai', title });
  } catch {
    // Reporting a problem must not become a second one.
  }
}

/**
 * The AI's best clue for this board, or null when there's no AI to ask (or it's
 * had its fill this hour), or its reply was unusable. Never throws.
 */
export async function askAiForClue(board: ClueBoard, owner: AiOwner | undefined): Promise<AiClue | null> {
  if (!owner || !board.ours.length) return null;
  if (limiter.retryAfter(owner.key) > 0) return null;
  limiter.hit(owner.key);
  let reply: string | null;
  try {
    reply = await runner(buildCluePrompt(board), owner);
  } catch (error) {
    const kind = (error as { kind?: unknown })?.kind;
    // Not set up, not allowed, busy or rate limited: the game just goes without.
    if (typeof kind === 'string' && ['rate', 'busy', 'not-set-up', 'not-allowed'].includes(kind)) return null;
    console.warn(`Clue Crew AI clue failed (${typeof kind === 'string' ? kind : 'unknown'})`);
    await report(`AI party clue failed (${typeof kind === 'string' ? kind : 'unknown'}): ${error instanceof Error ? error.message : 'no message'}`);
    return null;
  }
  if (reply === null) return null;
  const result = parseAiClue(reply, board);
  if ('clue' in result) return result.clue;
  // Only a reply we couldn't read is worth a ticket. A clue that breaks the rules (or links
  // none of its team's words) is the AI playing badly, not the site breaking: it just sits out.
  if (result.problem === 'unreadable') await report('AI party clue reply could not be read');
  else console.warn(`Clue Crew AI clue not used (${result.problem})`);
  return null;
}
