'use client';

import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { partyAudio } from './audio';
import { MAX_CLUE_COUNT, MAX_CLUE_LENGTH, TEAMS, clueProblem, countProblem, type CardOwner, type Team } from '@/lib/party/clue-words';
import { PhoneWaiting } from '@/components/party/show/PhoneWaiting';

// Clue Crew's screens: the board and team panels on the TV, and on the phone the
// clue box for clue-givers and the tap-to-guess board for their teams. The game
// itself is lib/party/games/clue-crew.ts.

type Player = { id: string; name: string; avatar?: string; avatarColor: string; left?: boolean };
type PublicCard = { word: string; owner: CardOwner | null; by: Team | null };
type Pick = { index: number; word: string; owner: CardOwner };
type AiShown = { pending: true } | { ready: true } | { clue: string; count: number; words: string[] } | null;
type TurnView = {
  turn: number; team: Team; giverId: string; giverName: string; clue: string | null; count: number; picks: Pick[]; correct: number; outcome: string; ai: AiShown;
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
function Board({ cards, keyOwners, proposals, players, onTap, selected, myPick, fresh, compact }: {
  cards: PublicCard[];
  keyOwners?: (CardOwner | null)[] | null;
  proposals?: Record<string, string[]>;
  players: Record<string, Player>;
  onTap?: (index: number) => void;
  selected?: number | null;
  myPick?: number | null;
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
          selected === i ? 'selected' : '', myPick === i ? 'mine' : '', revealed && fresh === i ? 'fresh' : '', tappable ? 'tappable' : ''].filter(Boolean).join(' ');
        const label = `${card.word}${revealed ? ` (${owner === 'trap' ? 'trap' : owner === 'blank' ? 'blank' : TEAMS[owner as Team].name})` : ''}`;
        return (
          <button key={i} type="button" className={cls} disabled={!tappable} onClick={tappable ? () => onTap!(i) : undefined} aria-label={label} aria-pressed={myPick === i}>
            <span className="cc-word">{card.word}</span>
            {owner === 'trap' && <span className="cc-mark" aria-hidden>💣</span>}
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

function TeamPanel({ team, s, players, active }: { team: Team; s: Shared; players: Record<string, Player>; active: boolean }) {
  const members = (s.teams?.[team] || []).map((pid) => players[pid]).filter((p) => p && !p.left);
  return (
    <div className={`cc-team-panel${active ? ' active' : ''}`} style={teamStyle(team)}>
      <div className="cc-team-name">{TEAMS[team].emoji} {TEAMS[team].name}</div>
      <div className="cc-team-left"><strong>{s.remaining?.[team] ?? '?'}</strong> to find</div>
      <ul>
        {members.map((p) => (
          <li key={p.id}><Face p={p} /> {p.name}{s.givers?.[team] === p.id && <span className="cc-giver-tag">🔑 clues</span>}</li>
        ))}
      </ul>
    </div>
  );
}

/** During play the AI's clue stays hidden: it would be a free extra clue. Only whether it has one. */
function AiLine({ ai, compact }: { ai: AiShown; compact?: boolean }) {
  if (!ai) return null;
  if ('pending' in ai) return <div className={`cc-ai pending${compact ? ' compact' : ''}`}>🤖 The AI is still thinking of its clue…</div>;
  return <div className={`cc-ai${compact ? ' compact' : ''}`}>🤖 The AI has a clue ready. See how you did at the end!</div>;
}

function TurnSummary({ r, compact }: { r: TurnView; compact?: boolean }) {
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
  if (phase === 'GAME_OVER') {
    // The whole key, and every clue next to the AI's, side by side so it all fits one TV screen.
    return (
      <div className="cc-stage phase-enter" style={teamStyle(s.winner)}>
        <div className="cc-status-text cc-winner">🏆 {s.winner !== null && s.winner !== undefined ? `${TEAMS[s.winner].emoji} ${TEAMS[s.winner].name} win!` : 'Game over'} <span className="cc-outcome">{s.reason}</span></div>
        <div className="cc-over-grid">
          <Board cards={s.board} players={players} />
          {s.history && <History history={s.history} versus={s.versus} />}
        </div>
      </div>
    );
  }

  return (
    <div className={`cc-stage cc-play phase-enter${phase === 'TURN_RESULT' ? ' result' : ''}`} style={teamStyle(active)}>
      <TeamPanel team={0} s={s} players={players} active={active === 0} />
      <div className="cc-center">
        <div className="cc-status">
          {phase === 'CLUE' && <div className="cc-status-text"><span className="cc-team-chip">{TEAMS[active].emoji} {TEAMS[active].name}</span> {s.giverName} is thinking of a clue…</div>}
          {phase === 'GUESSING' && (
            <div className="cc-status-text">
              <span className="cc-team-chip">{TEAMS[active].emoji} {TEAMS[active].name}</span>
              <span className="cc-clue">{s.clue} <span className="cc-clue-count">{s.count}</span></span>
              <span className="cc-guesses">{s.guessesLeft} guess{s.guessesLeft === 1 ? '' : 'es'} left</span>
            </div>
          )}
          {phase === 'TURN_RESULT' && s.result && <TurnSummary r={s.result} />}
          {(phase === 'CLUE' || phase === 'GUESSING') && <Timer secondsLeft={secondsLeft} pct={pct} />}
        </div>
        <Board cards={s.board} proposals={phase === 'GUESSING' ? s.proposals : undefined} players={players} fresh={latestPick(phase, s)} />
      </div>
      <TeamPanel team={1} s={s} players={players} active={active === 1} />
    </div>
  );
}

// ── Phone ────────────────────────────────────────────────────────────────────

type PhoneData = { phase: string; team: Team | null; isGiver: boolean; sawKey?: boolean; key: CardOwner[] | null; myPick?: number | null; clueError?: string };

function ClueForm({ s, pd, sendAction }: { s: Shared; pd: PhoneData; sendAction: (a: any) => Promise<boolean> }) {
  const [clue, setClue] = useState('');
  const [count, setCount] = useState(1);
  const [sent, setSent] = useState(false);
  const left = pd.team !== null ? s.remaining?.[pd.team] ?? MAX_CLUE_COUNT : MAX_CLUE_COUNT;
  const words = (s.board || []).map((c) => c.word);
  const problem = clue.trim() ? clueProblem(clue, words) : null;
  const max = Math.max(1, Math.min(MAX_CLUE_COUNT, left));
  const submit = async () => {
    if (!clue.trim() || problem || countProblem(count, left)) return;
    setSent(true);
    if (!(await sendAction({ type: 'SUBMIT_CLUE', clue: clue.trim(), count }))) setSent(false);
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
          <button type="button" onClick={() => setCount((n) => Math.max(1, n - 1))} aria-label="Fewer">−</button>
          <span aria-live="polite">{Math.min(count, max)}</span>
          <button type="button" onClick={() => setCount((n) => Math.min(max, n + 1))} aria-label="More">+</button>
        </div>
      </div>
      {(problem || (!sent && pd.clueError)) && <div className="cc-error" role="alert">{problem || pd.clueError}</div>}
      <button type="submit" className="party-btn party-btn-primary" disabled={!clue.trim() || !!problem || sent}>
        {sent ? 'Sending…' : `Give clue: ${clue.trim().toUpperCase() || '…'} ${Math.min(count, max)}`}
      </button>
    </form>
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
          : <div className="player-waiting-sub" style={{ textAlign: 'center' }}>Waiting for the host to start…</div>}
      </div>
    );
  }

  const over = phase === 'GAME_OVER';
  const keyOwners = pd.key;
  return (
    <div className="cc-phone">
      {header}
      {phase === 'CLUE' && (
        pd.phase === 'CLUE'
          ? <div className="cc-phone-note strong">Your turn: link some of your <span style={{ color: TEAMS[active].color }}>{TEAMS[active].name}</span> words with one word, and say how many. Avoid the others, and never the 💣.</div>
          : <PhoneWaiting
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
      {phase === 'GUESSING' && !guessing && (pd.isGiver && active === myTeam
        ? <PhoneWaiting title="Clue sent ✓" detail={<>{hd.clue} {hd.count}</>} waitingOn={waitingOn} tip="Your crew is guessing. No hints, poker face!" />
        : <div className="cc-phone-note">{active === myTeam ? 'Your crew is guessing.' : `${TEAMS[active].emoji} ${TEAMS[active].name} are guessing.`}</div>)}

      <Board
        cards={hd.board}
        keyOwners={keyOwners}
        proposals={phase === 'GUESSING' && active === myTeam ? hd.proposals : undefined}
        players={players}
        onTap={guessing ? (i) => (myPick === i ? void pick(i) : setSelected(selected === i ? null : i)) : undefined}
        selected={guessing ? selected : null}
        myPick={guessing ? myPick : null}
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
      {pd.phase === 'CLUE' && <ClueForm s={hd} pd={pd} sendAction={sendAction} />}
      {phase === 'TURN_RESULT' && hd.result && <TurnSummary r={hd.result} compact />}
      {over && (
        <>
          <div className="cc-phone-clue" style={teamStyle(hd.winner)}>
            <span className="cc-clue">{hd.winner !== null && hd.winner !== undefined ? `${TEAMS[hd.winner].emoji} ${TEAMS[hd.winner].name} win!` : 'Game over'}</span>
            <span className="cc-guesses">{hd.winner === myTeam ? 'That’s you! 🎉' : hd.reason}</span>
          </div>
          {hd.history && <History history={hd.history} versus={hd.versus} compact />}
        </>
      )}
    </div>
  );
}
