'use client';

import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { partyAudio } from './audio';
import { MAX_CLUE_COUNT, MAX_CLUE_LENGTH, TEAMS, clueProblem, countProblem, type CardOwner, type Team } from '@/lib/party/clue-words';
import { useHasTv } from '@/components/party/show/hasTv';
import { PhoneWaiting } from '@/components/party/show/PhoneWaiting';

// Clue Crew's screens: the board and team panels on the TV, and on the phone the
// clue box for clue-givers and the tap-to-guess board for their teams. The game
// itself is lib/party/games/clue-crew.ts.

type Player = { id: string; name: string; avatar?: string; avatarColor: string; left?: boolean };
type PublicCard = { word: string; owner: CardOwner | null; by: Team | null };
type Pick = { index: number; word: string; owner: CardOwner; readers?: string[] };
type AiShown = { pending: true } | { ready: true } | { clue: string; count: number; words: string[] } | null;
type TurnView = {
  turn: number; team: Team; giverId: string; giverName: string; clue: string | null; count: number; picks: Pick[]; correct: number; outcome: string; ai: AiShown; momentum?: boolean;
  vs?: 'human' | 'ai' | null; humanScore?: number; aiScore?: number;
};
type Shared = {
  teams?: [string[], string[]];
  givers?: [string, string];
  turnTeam?: Team;
  remaining?: [number, number];
  board?: PublicCard[];
  giverName?: string;
  clue?: string;
  count?: number;
  guessesLeft?: number;
  picks?: Pick[];
  proposals?: Record<string, string[]>;
  needed?: number;
  result?: TurnView;
  winner?: Team | null;
  reason?: string;
  history?: TurnView[];
  versus?: { humans: number; machine: number };
  guessers?: string[];
  turn?: number;
  /** How many of the waiting crew's reads are in, and whether they can still change. */
  reads?: { in: number; of: number; open: boolean };
  /** How many have called the clue's number. */
  calls?: { in: number; of: number };
  /** Who called it right (once the clue is out). */
  called?: string[];
  /** Extra guesses each crew has for its next turn. */
  momentum?: [number, number];
};

const PASS = -1;
/** The card turned over last this turn, if the screen is still on that turn. */
const latestPick = (phase: string, s: Shared) =>
  (phase === 'GUESSING' ? s.picks : phase === 'TURN_RESULT' ? s.result?.picks : undefined)?.at(-1)?.index ?? null;
const teamStyle = (team: Team | null | undefined) => ({ '--cc-team': team === null || team === undefined ? 'var(--party-purple-lt)' : TEAMS[team].color } as CSSProperties);
const ownerClass = (owner: CardOwner | null) => (owner === null ? '' : owner === 'blank' ? 'blank' : owner === 'trap' ? 'trap' : `team${owner}`);
/** Long words get a smaller size so every card fits one line or two. */
const sizeClass = (word: string) => (word.length > 9 ? 'xl' : word.length > 7 ? 'long' : '');

function Timer({ secondsLeft, pct }: { secondsLeft: number | null; pct: number }) {
  if (secondsLeft === null) return null;
  const low = pct < 25;
  return (
    <div className="cc-timer">
      <div className="host-timer-bar-wrap" style={{ flex: 1, height: 8, margin: 0 }}>
        <div className="host-timer-bar" style={{ width: `${pct}%`, background: low ? 'var(--party-red)' : 'var(--cc-team, var(--party-cyan))' }} />
      </div>
      <span style={{ color: low ? 'var(--party-red)' : undefined }}>{Math.ceil(secondsLeft)}</span>
    </div>
  );
}

function Face({ p, size = '1em' }: { p?: Player; size?: string }) {
  if (!p) return null;
  return <span className="cc-face" title={p.name} style={{ background: p.avatarColor, fontSize: size }}>{p.avatar || p.name.charAt(0)}</span>;
}

/**
 * The 25 cards. `keyOwners` (clue-givers, and everyone at the end) tints the face-down
 * cards by owner; turned-over cards always show theirs.
 */
function Board({ cards, keyOwners, proposals, players, onTap, selected, myPick, myRead, fresh, compact }: {
  cards: PublicCard[];
  keyOwners?: (CardOwner | null)[] | null;
  proposals?: Record<string, string[]>;
  players: Record<string, Player>;
  onTap?: (index: number) => void;
  selected?: number | null;
  myPick?: number | null;
  /** The word this phone's owner thinks the other crew will turn over next. */
  myRead?: number | null;
  /** The card just turned over: the only one that flips (a redraw mustn't flip them all again). */
  fresh?: number | null;
  compact?: boolean;
}) {
  return (
    <div className={`cc-board${compact ? ' compact' : ''}`}>
      {cards.map((card, i) => {
        // Turned over in play (at the end the TV gets every owner, but only these were guessed).
        const revealed = card.by !== null && card.by !== undefined;
        const owner = card.owner ?? keyOwners?.[i] ?? null;
        const pointing = (proposals?.[i] || []).map((pid) => players[pid]).filter(Boolean);
        const tappable = !!onTap && !revealed;
        const cls = ['cc-card', ownerClass(owner), revealed ? 'revealed' : owner !== null ? 'keyed' : '', sizeClass(card.word),
          selected === i ? 'selected' : '', myPick === i ? 'mine' : '', myRead === i && !revealed ? 'read' : '', revealed && fresh === i ? 'fresh' : '', tappable ? 'tappable' : ''].filter(Boolean).join(' ');
        const label = `${card.word}${revealed ? ` (${owner === 'trap' ? 'trap' : owner === 'blank' ? 'blank' : TEAMS[owner as Team].name})` : ''}`;
        return (
          <button key={i} type="button" className={cls} disabled={!tappable} onClick={tappable ? () => onTap!(i) : undefined} aria-label={label} aria-pressed={myPick === i || myRead === i}>
            <span className="cc-word">{card.word}</span>
            {owner === 'trap' && <span className="cc-mark" aria-hidden>💣</span>}
            {myRead === i && !revealed && <span className="cc-mark" aria-hidden>🔮</span>}
            {pointing.length > 0 && (
              <span className="cc-pointing" aria-label={`${pointing.length} pointing here`}>
                {pointing.map((p) => <Face key={p.id} p={p} />)}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/** The waiting crew's side of the TV: how many reads are in, and who saw the last card coming. */
function ReadsLine({ s, players }: { s: Shared; players: Record<string, Player> }) {
  if (!s.reads?.of) return null;
  const last = s.picks?.at(-1);
  const readers = (last?.readers || []).map((pid) => players[pid]).filter(Boolean);
  return (
    <div className="cc-reads">
      <div>🔮 {s.reads.in} of {s.reads.of} read{s.reads.of === 1 ? '' : 's'} in{s.reads.open ? '' : ' 🔒'}</div>
      {readers.length > 0 && <div key={last!.index} className="cc-read-hit">{readers.map((p) => <Face key={p.id} p={p} />)} saw {last!.word.toUpperCase()} coming! +50</div>}
    </div>
  );
}

function TeamPanel({ team, s, players, active, phase }: { team: Team; s: Shared; players: Record<string, Player>; active: boolean; phase?: string }) {
  const members = (s.teams?.[team] || []).map((pid) => players[pid]).filter((p) => p && !p.left);
  return (
    <div className={`cc-team-panel${active ? ' active' : ''}`} style={teamStyle(team)}>
      <div className="cc-team-name">{TEAMS[team].emoji} {TEAMS[team].name}</div>
      <div className="cc-team-left"><strong>{s.remaining?.[team] ?? '?'}</strong> to find</div>
      {(s.momentum?.[team] ?? 0) > 0 && <div className="cc-momentum">🔥 +1 guess next clue</div>}
      <ul>
        {members.map((p) => (
          <li key={p.id}><Face p={p} /> {p.name}{s.givers?.[team] === p.id && <span className="cc-giver-tag">🔑 clues</span>}</li>
        ))}
      </ul>
      {phase === 'GUESSING' && !active && <ReadsLine s={s} players={players} />}
    </div>
  );
}

/** During play the AI's clue stays hidden: it would be a free extra clue. Only whether it has one. */
function AiLine({ ai, compact }: { ai: AiShown; compact?: boolean }) {
  if (!ai) return null;
  if ('pending' in ai) return <div className={`cc-ai pending${compact ? ' compact' : ''}`}>🤖 The AI is still thinking of its clue…</div>;
  return <div className={`cc-ai${compact ? ' compact' : ''}`}>🤖 The AI has a clue ready. See how you did at the end!</div>;
}

function TurnSummary({ r, players, compact }: { r: TurnView; players: Record<string, Player>; compact?: boolean }) {
  const readers = [...new Set(r.picks.flatMap((p) => p.readers || []))].map((pid) => players[pid]).filter(Boolean);
  return (
    <div className={`cc-summary${compact ? ' compact' : ''}`} style={teamStyle(r.team)}>
      <div className="cc-summary-head">
        <span className="cc-team-chip">{TEAMS[r.team].emoji} {TEAMS[r.team].name}</span>
        {r.clue ? <> {r.giverName}’s clue: <strong>{r.clue} {r.count}</strong> → found {r.correct}</> : <> {r.giverName} gave no clue</>}
      </div>
      <div className="cc-picks">
        {r.picks.map((p) => <span key={p.index} className={`cc-pick ${ownerClass(p.owner)}`}>{p.word}</span>)}
        <span className="cc-outcome">{r.outcome}</span>
      </div>
      {readers.length > 0 && (
        <div className="cc-read-by">
          🔮 {readers.map((p) => <Face key={p.id} p={p} />)} saw it coming.{r.momentum && <strong> 🔥 {TEAMS[r.team === 0 ? 1 : 0].name} get an extra guess!</strong>}
        </div>
      )}
      <AiLine ai={r.ai} compact={compact} />
    </div>
  );
}

/**
 * Humans vs Machine, at the end: every clue next to the AI's for the same board. A clue
 * scores the words found for it (up to its number); the AI's, the team's words it meant.
 */
function History({ history, versus, compact }: { history: TurnView[]; versus?: { humans: number; machine: number }; compact?: boolean }) {
  const given = history.filter((r) => r.clue);
  if (!given.length) return null;
  const anyAi = given.some((r) => r.ai && 'clue' in r.ai);
  return (
    <div className={`cc-history${compact ? ' compact' : ''}`}>
      <div className="cc-history-title">
        {anyAi ? <>Humans vs Machine{versus ? <> · 👤 {versus.humans} – {versus.machine} 🤖</> : null}</> : 'Every clue'}
      </div>
      <table>
        <thead><tr><th>Team</th><th>Clue</th><th>Found</th>{anyAi && <><th>🤖 AI would have said</th><th /></>}</tr></thead>
        <tbody>
          {given.map((r) => (
            <tr key={r.turn} style={teamStyle(r.team)}>
              <td className="cc-history-team">{TEAMS[r.team].emoji} {r.giverName}</td>
              <td><strong>{r.clue} {r.count}</strong></td>
              <td>{r.humanScore ?? r.correct}</td>
              {anyAi && (
                <>
                  <td>{r.ai && 'clue' in r.ai ? <><strong>{r.ai.clue} {r.ai.count}</strong> <span className="cc-ai-words">({r.ai.words.join(', ')})</span></> : '—'}</td>
                  <td aria-label={r.vs === 'human' ? 'Humans win' : r.vs === 'ai' ? 'AI wins' : undefined}>{r.vs === 'human' ? '👤' : r.vs === 'ai' ? '🤖' : ''}</td>
                </>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ── TV ───────────────────────────────────────────────────────────────────────

/** A ding when the guessing team turns over one of its own cards mid-turn (the turn-end sounds come from the show director). */
function useCorrectCardCue(phase: string, s: Shared) {
  const seen = useRef<{ turn?: number; picks: number }>({ picks: 0 });
  const count = phase === 'GUESSING' ? s.picks?.length ?? 0 : 0;
  const lastOwner = phase === 'GUESSING' ? s.picks?.at(-1)?.owner : undefined;
  const { turn, turnTeam } = s;
  useEffect(() => {
    if (phase !== 'GUESSING') return;
    const fresh = seen.current.turn === turn && count > seen.current.picks;
    seen.current = { turn, picks: count };
    if (fresh && lastOwner === turnTeam) partyAudio.sfx('ding');
  }, [phase, turn, turnTeam, count, lastOwner]);
}

export function ClueCrewHost({ state, secondsLeft, pct, sendAction }: {
  state: { phase: string; hostData: Shared & Record<string, any>; players: Record<string, Player> };
  secondsLeft: number | null;
  pct: number;
  sendAction: (action: Record<string, unknown>) => void;
}) {
  const { phase, players } = state;
  const s = state.hostData || {};
  useCorrectCardCue(phase, s);
  if (!s.board) return null;

  if (phase === 'TEAMS') {
    return (
      <div className="cc-stage phase-enter">
        <div className="host-phase-title"><span className="host-emoji">🧩</span> Pick Your Crews</div>
        <p className="host-prompting-sub">Each crew’s clue-giver 🔑 sees the secret key on their phone. Click a name to move it, or 🔑 to make them the clue-giver.</p>
        <Timer secondsLeft={secondsLeft} pct={pct} />
        <div className="cc-teams-setup">
          {([0, 1] as Team[]).map((team) => (
            <div key={team} className="cc-team-panel big" style={teamStyle(team)}>
              <div className="cc-team-name">{TEAMS[team].emoji} {TEAMS[team].name}</div>
              <ul>
                {(s.teams?.[team] || []).map((pid) => players[pid]).filter((p) => p && !p.left).map((p) => (
                  <li key={p.id}>
                    <button type="button" className="cc-name-btn" onClick={() => sendAction({ type: 'SWAP_TEAM', targetId: p.id })} title="Move to the other team">
                      <Face p={p} /> {p.name} ⇄
                    </button>
                    {s.givers?.[team] === p.id
                      ? <span className="cc-giver-tag">🔑 clue-giver</span>
                      : <button type="button" className="cc-key-btn" onClick={() => sendAction({ type: 'SET_GIVER', targetId: p.id })} title="Make clue-giver">🔑</button>}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        <button type="button" className="party-btn party-btn-primary party-btn-inline" onClick={() => sendAction({ type: 'BEGIN_CLUES' })}>Start the board ▶</button>
      </div>
    );
  }

  const active = s.turnTeam ?? 0;
  // With this many the score strip under the stage takes two rows.
  const seated = (s.teams || []).flat().filter((pid) => players[pid] && !players[pid].left).length;
  if (phase === 'GAME_OVER') {
    // The whole key, and every clue next to the AI's, side by side so it all fits one TV screen.
    return (
      <div className={`cc-stage cc-over phase-enter${seated > 9 ? ' crowded' : ''}${(s.history || []).filter((r) => r.clue).length > 9 ? ' long' : ''}`} style={teamStyle(s.winner)}>
        <div className="cc-status-text cc-winner">🏆 {s.winner !== null && s.winner !== undefined ? `${TEAMS[s.winner].emoji} ${TEAMS[s.winner].name} win!` : 'Game over'} <span className="cc-outcome">{s.reason}</span></div>
        <div className="cc-over-grid">
          <Board cards={s.board} players={players} />
          {s.history && <History history={s.history} versus={s.versus} />}
        </div>
      </div>
    );
  }

  return (
    <div className={`cc-stage cc-play phase-enter${phase === 'TURN_RESULT' ? ' result' : ''}${seated > 9 ? ' crowded' : ''}`} style={teamStyle(active)}>
      <TeamPanel team={0} s={s} players={players} active={active === 0} phase={phase} />
      <div className="cc-center">
        <div className="cc-status">
          {phase === 'CLUE' && <div className="cc-status-text"><span className="cc-team-chip">{TEAMS[active].emoji} {TEAMS[active].name}</span> {s.giverName} is thinking of a clue…</div>}
          {phase === 'CLUE' && !!s.calls?.of && <div className="cc-calls">🔢 Everyone else: how many words will it be for? <strong>{s.calls.in} of {s.calls.of}</strong> called</div>}
          {phase === 'GUESSING' && (
            <div className="cc-status-text">
              <span className="cc-team-chip">{TEAMS[active].emoji} {TEAMS[active].name}</span>
              <span className="cc-clue">{s.clue} <span className="cc-clue-count">{s.count}</span></span>
              <span className="cc-guesses">{s.guessesLeft} guess{s.guessesLeft === 1 ? '' : 'es'} left</span>
              {!s.picks?.length && !!s.called?.length && <span className="cc-called">{s.called.map((pid) => players[pid]).filter(Boolean).map((p) => <Face key={p.id} p={p} />)} called the {s.count}! +25</span>}
            </div>
          )}
          {phase === 'TURN_RESULT' && s.result && <TurnSummary r={s.result} players={players} />}
          {(phase === 'CLUE' || phase === 'GUESSING') && <Timer secondsLeft={secondsLeft} pct={pct} />}
        </div>
        <Board cards={s.board} proposals={phase === 'GUESSING' ? s.proposals : undefined} players={players} fresh={latestPick(phase, s)} />
      </div>
      <TeamPanel team={1} s={s} players={players} active={active === 1} phase={phase} />
    </div>
  );
}

// ── Phone ────────────────────────────────────────────────────────────────────

type PhoneData = { phase: string; team: Team | null; isGiver: boolean; sawKey?: boolean; key: CardOwner[] | null; myPick?: number | null; clueError?: string;
  canRead?: boolean; myRead?: number | null; canCall?: boolean; myCall?: number | null;
};

/**
 * The clue a clue-giver is working on. It never leaves their phone until they give it; kept here so
 * a clue started on the other crew's turn is still in the box when their own begins.
 */
const clueNotes = new Map<string, { clue: string; count: number }>();

/** `early`: the other crew is up, so this only gets the clue ready. */
function ClueForm({ s, pd, meId, early, sendAction }: { s: Shared; pd: PhoneData; meId: string; early?: boolean; sendAction: (a: any) => Promise<boolean> }) {
  const noteKey = `${meId}:${(s.board || []).map((c) => c.word).join('|')}`;
  const [clue, setClueText] = useState(() => clueNotes.get(noteKey)?.clue ?? '');
  const [count, setCountTo] = useState(() => clueNotes.get(noteKey)?.count ?? 1);
  const [sent, setSent] = useState(false);
  const note = (next: { clue: string; count: number }) => { clueNotes.clear(); clueNotes.set(noteKey, next); };
  const setClue = (next: string) => { setClueText(next); note({ clue: next, count }); };
  const setCount = (next: number) => { setCountTo(next); note({ clue, count: next }); };
  const left = pd.team !== null ? s.remaining?.[pd.team] ?? MAX_CLUE_COUNT : MAX_CLUE_COUNT;
  const words = (s.board || []).map((c) => c.word);
  const problem = clue.trim() ? clueProblem(clue, words) : null;
  const max = Math.max(1, Math.min(MAX_CLUE_COUNT, left));
  const submit = async () => {
    // A word of theirs may have been turned over since they picked the number.
    const words = Math.min(count, max);
    if (early || !clue.trim() || problem || countProblem(words, left)) return;
    setSent(true);
    if (await sendAction({ type: 'SUBMIT_CLUE', clue: clue.trim(), count: words })) clueNotes.delete(noteKey);
    else setSent(false);
  };
  return (
    <form className="cc-clue-form" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
      <div className="cc-clue-row">
        <input
          className="player-input"
          value={clue}
          onChange={(e) => { setClue(e.target.value.replace(/\s/g, '').slice(0, MAX_CLUE_LENGTH)); setSent(false); }}
          placeholder="One-word clue"
          aria-label="Your one-word clue"
          autoCapitalize="characters"
          autoComplete="off"
          enterKeyHint="send"
        />
        <div className="cc-stepper" role="group" aria-label="How many words">
          <button type="button" onClick={() => setCount(Math.max(1, Math.min(count, max) - 1))} aria-label="Fewer">−</button>
          <span aria-live="polite">{Math.min(count, max)}</span>
          <button type="button" onClick={() => setCount(Math.min(max, count + 1))} aria-label="More">+</button>
        </div>
      </div>
      {(problem || (!sent && pd.clueError)) && <div className="cc-error" role="alert">{problem || pd.clueError}</div>}
      {early
        ? <div className="cc-early">{clue.trim() && !problem ? <>✓ <strong>{clue.trim().toUpperCase()} {Math.min(count, max)}</strong> is ready. One tap when it’s your turn.</> : 'Get your next clue ready: it stays on this phone until your turn.'}</div>
        : (
          <button type="submit" className="party-btn party-btn-primary" disabled={!clue.trim() || !!problem || sent}>
            {sent ? 'Sending…' : `Give clue: ${clue.trim().toUpperCase() || '…'} ${Math.min(count, max)}`}
          </button>
        )}
    </form>
  );
}

/** While the clue-giver thinks, everyone else calls the number it'll come with. */
function NumberCall({ pd, sendAction }: { pd: PhoneData; sendAction: (a: any) => Promise<boolean> }) {
  return (
    <div className="cc-call">
      <div className="cc-phone-note strong">How many words will the clue be for? <span className="cc-worth">+25</span></div>
      <div className="cc-call-row" role="group" aria-label="Call the clue’s number">
        {[1, 2, 3, 4].map((n) => (
          <button key={n} type="button" aria-pressed={pd.myCall === n} onClick={() => void sendAction({ type: 'SUBMIT_NUMBER_CALL', count: n })}>{n === 4 ? '4+' : n}</button>
        ))}
      </div>
    </div>
  );
}

/** The waiting crew's line above the board: what to do, what they've called, and what just came true. */
function ReadNote({ pd, hd, meId }: { pd: PhoneData; hd: Shared; meId: string }) {
  const last = hd.picks?.at(-1);
  const read = pd.myRead ?? null;
  return (
    <>
      {last?.readers?.includes(meId) && <div key={last.index} className="cc-read-hit">🔮 You saw {last.word.toUpperCase()} coming! +50</div>}
      <div className="cc-phone-note">
        {read !== null
          ? <>🔮 You think they’ll tap <strong>{hd.board?.[read]?.word.toUpperCase()}</strong>.{hd.reads?.open ? ' Tap another word to change it.' : ' 🔒 They’re pointing…'}</>
          : hd.reads?.open ? <>🔮 <strong>Read them:</strong> tap the word they’ll turn over next. <span className="cc-worth">+50</span></> : '🔒 They’re pointing at a card. Your next read opens when it lands.'}
      </div>
    </>
  );
}

export function ClueCrewPhone({ phase, pd, hd, players, meId, isVip, sendAction, sendHostAction, waitingOn }: {
  /** Names the phase still waits on (the page's `state.waitingOn`). */
  waitingOn?: string[];
  phase: string;
  pd: PhoneData | null;
  hd: Shared;
  players: Record<string, Player>;
  meId: string;
  isVip: boolean;
  sendAction: (a: any) => Promise<boolean>;
  sendHostAction: (a: any) => Promise<boolean>;
}) {
  const [selected, setSelected] = useState<number | null>(null);
  const hasTv = useHasTv();
  if (!pd || !hd.board) return null;
  const myTeam = pd.team;
  const active = hd.turnTeam ?? 0;
  const guessing = pd.phase === 'GUESSING';
  const myPick = pd.myPick ?? null;
  const guessers = hd.guessers?.length ?? 0;
  const agree = (n: number) => `${n} of your ${guessers} guessers must agree.`;
  const pick = async (index: number) => {
    setSelected(null);
    await sendAction({ type: 'SUBMIT_PICK', index });
  };

  const header = (
    <div className="cc-phone-head" style={teamStyle(myTeam)}>
      <span className="cc-team-chip">{myTeam !== null ? `${TEAMS[myTeam].emoji} ${TEAMS[myTeam].name}` : 'Watching'}</span>
      <span className="cc-role">{pd.isGiver ? '🔑 Clue-giver' : pd.sawKey ? '👀 Watching (you saw the key)' : 'Guesser'}</span>
      {hd.remaining && <span className="cc-score">🌊 {hd.remaining[0]} · ⚡ {hd.remaining[1]} left</span>}
    </div>
  );

  if (phase === 'TEAMS') {
    return (
      <div className="cc-phone">
        {header}
        <p className="cc-phone-note">{pd.isGiver ? 'You give the clues for your crew this game. Your phone will show which words are whose. Keep it to yourself!' : 'Your crew’s clue-giver will link your words with one-word clues. Talk it over, then tap your guesses.'}</p>
        <div className="cc-phone-teams">
          {([0, 1] as Team[]).map((team) => (
            <div key={team} className="cc-team-panel" style={teamStyle(team)}>
              <div className="cc-team-name">{TEAMS[team].emoji} {TEAMS[team].name}</div>
              <ul>
                {(hd.teams?.[team] || []).map((pid) => players[pid]).filter((p) => p && !p.left).map((p) => (
                  <li key={p.id}>
                    {isVip
                      ? <button type="button" className="cc-name-btn" onClick={() => sendHostAction({ type: 'SWAP_TEAM', targetId: p.id })}><Face p={p} /> {p.name} ⇄</button>
                      : <><Face p={p} /> {p.name}{p.id === meId ? ' (you)' : ''}</>}
                    {hd.givers?.[team] === p.id
                      ? <span className="cc-giver-tag">🔑</span>
                      : isVip && <button type="button" className="cc-key-btn" onClick={() => sendHostAction({ type: 'SET_GIVER', targetId: p.id })} aria-label={`Make ${p.name} clue-giver`}>🔑</button>}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        {isVip
          ? <button type="button" className="party-btn party-btn-primary" onClick={() => sendHostAction({ type: 'BEGIN_CLUES' })}>Start the board ▶</button>
          : <div className="player-waiting-sub" style={{ textAlign: 'center' }}>Waiting for the {hasTv ? 'host' : 'VIP'} to start…</div>}
      </div>
    );
  }

  const over = phase === 'GAME_OVER';
  /** The other crew is up: their clue-giver can get the next clue ready. */
  const early = !over && pd.isGiver && active !== myTeam;
  const keyOwners = pd.key;
  /** How the turn or the game went. The TV says it big; without one it goes above the board, not below the fold. */
  const outcome = phase === 'TURN_RESULT' && hd.result ? <TurnSummary r={hd.result} players={players} compact />
    : over ? (
      <div className="cc-phone-clue" style={teamStyle(hd.winner)}>
        <span className="cc-clue">{hd.winner !== null && hd.winner !== undefined ? `${TEAMS[hd.winner].emoji} ${TEAMS[hd.winner].name} win!` : 'Game over'}</span>
        <span className="cc-guesses">{hd.winner === myTeam ? 'That’s you! 🎉' : hd.reason}</span>
      </div>
    ) : null;
  return (
    <div className="cc-phone">
      {header}
      {!hasTv && outcome}
      {phase === 'CLUE' && (
        pd.phase === 'CLUE'
          ? <div className="cc-phone-note strong">Your turn: link some of your <span style={{ color: TEAMS[active].color }}>{TEAMS[active].name}</span> words with one word, and say how many. Avoid the others, and never the 💣.</div>
          : pd.canCall ? (
            <>
              <div className="cc-phone-note">🤔 {hd.giverName || 'The clue-giver'} is thinking of a clue for {active === myTeam ? 'your crew' : `${TEAMS[active].emoji} ${TEAMS[active].name}`}.</div>
              <NumberCall pd={pd} sendAction={sendAction} />
            </>
          ) : early ? null : <PhoneWaiting
              title={`🤔 ${hd.giverName || 'The clue-giver'} is thinking…`}
              detail={active === myTeam ? 'Your clue-giver is linking your words.' : `${TEAMS[active].emoji} ${TEAMS[active].name}’ clue-giver is up.`}
              waitingOn={waitingOn}
              tip={active === myTeam ? 'Study the board: which of your words could go together?' : 'Spot the words they’ll be after, and the 💣 they must dodge.'}
            />
      )}
      {phase === 'GUESSING' && (
        <div className="cc-phone-clue" style={teamStyle(active)}>
          <span className="cc-clue">{hd.clue} <span className="cc-clue-count">{hd.count}</span></span>
          <span className="cc-guesses">{hd.guessesLeft} guess{hd.guessesLeft === 1 ? '' : 'es'} left</span>
        </div>
      )}
      {guessing && (
        <div className="cc-phone-note">
          {selected !== null
            ? <>Guess <strong>{hd.board[selected]?.word.toUpperCase()}</strong>?</>
            : myPick !== null && myPick !== PASS
              ? <>You picked <strong>{hd.board[myPick]?.word.toUpperCase()}</strong>.{(hd.needed ?? 1) > 1 ? ` ${agree(hd.needed!)}` : ''} Tap it again to take it back.</>
              : myPick === PASS ? <>You want to stop. {(hd.needed ?? 1) > 1 ? agree(hd.needed!) : ''}</>
              : (hd.needed ?? 1) > 1 ? `Tap a word. It locks in when ${hd.needed} of your ${guessers} guessers agree.` : 'Tap a word to guess it.'}
        </div>
      )}
      {phase === 'GUESSING' && !hd.picks?.length && hd.called?.includes(meId) && <div className="cc-read-hit">🔢 You called the {hd.count}! +25</div>}
      {early && <div className="cc-phone-note strong">{TEAMS[active].emoji} {TEAMS[active].name} are up. You’re next!</div>}
      {early && <ClueForm s={hd} pd={pd} meId={meId} early sendAction={sendAction} />}
      {phase === 'GUESSING' && !guessing && !early && (pd.isGiver && active === myTeam
        ? <PhoneWaiting title="Clue sent ✓" detail={<>{hd.clue} {hd.count}</>} waitingOn={waitingOn} tip="Your crew is guessing. No hints, poker face!" />
        : pd.canRead ? <ReadNote pd={pd} hd={hd} meId={meId} />
        : <div className="cc-phone-note">{active === myTeam ? 'Your crew is guessing.' : `${TEAMS[active].emoji} ${TEAMS[active].name} are guessing.`}</div>)}

      <Board
        cards={hd.board}
        keyOwners={keyOwners}
        proposals={phase === 'GUESSING' && active === myTeam ? hd.proposals : undefined}
        players={players}
        onTap={guessing ? (i) => (myPick === i ? void pick(i) : setSelected(selected === i ? null : i))
          : pd.canRead && hd.reads?.open ? (i) => void sendAction({ type: 'SUBMIT_READ', index: i }) : undefined}
        selected={guessing ? selected : null}
        myPick={guessing ? myPick : null}
        myRead={pd.canRead ? pd.myRead : null}
        fresh={latestPick(phase, hd)}
        compact
      />

      {guessing && (
        <div className="cc-guess-actions">
          {selected !== null && <button type="button" className="party-btn party-btn-primary" onClick={() => void pick(selected)}>Guess {hd.board[selected]?.word.toUpperCase()} ✓</button>}
          {selected !== null && <button type="button" className="party-btn party-btn-outline" onClick={() => setSelected(null)}>Cancel</button>}
          {selected === null && (
            <button type="button" className="party-btn party-btn-outline" onClick={() => void pick(PASS)} aria-pressed={myPick === PASS}>
              {myPick === PASS ? '✋ Stopping (tap to undo)' : '✋ Stop guessing'}
            </button>
          )}
        </div>
      )}
      {pd.phase === 'CLUE' && <ClueForm s={hd} pd={pd} meId={meId} sendAction={sendAction} />}
      {hasTv && outcome}
      {over && hd.history && <History history={hd.history} versus={hd.versus} compact />}
    </div>
  );
}
