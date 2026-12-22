'use client';
import { playsAsGuest } from '@/components/party/ResultsFor';
import { useState, use } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { usePartyStream } from '@/components/party/usePartyStream';
import { useImmersive } from '@/components/party/HostShow';
import { ReactionBar, PhoneSessionControls } from '@/components/party/PhoneExtras';
import { HeckleBox } from '@/components/party/DebateDuelViews';

type Poll = { key: string; prompt: string; choices: { id: string; label: string }[]; myChoice: string | null };
type AudienceState = {
  roomCode: string;
  gameType: string;
  phase: string;
  paused: boolean;
  me: { id: string; name: string; score: number };
  players: { id: string; name: string; score: number; avatarColor: string }[];
  audienceSize: number;
  audienceLeaders: { name: string; score: number }[];
  poll: Poll | null;
  /** Debate Duel: someone is mid-pitch and can be heckled. */
  heckle?: { speaker: string; proposition: string } | null;
  /** Between games with a free seat: they can play the next one. */
  canJoinGame?: boolean;
};

const POLL_HINT: Record<string, string> = {
  'kart-clash': 'Pick the race winner for an audience point!',
  'quip-clash': 'Your favorite gets an audience bonus!',
  'bracket-battles': 'The audience majority counts as one vote.',
  'trivia-death': 'Play along — a point for every right answer.',
  'the-faker': 'Spot the faker for a point.',
  'ready-set-bet': 'Pick the winner for a point.',
  'spyfall': 'Spot the Spy!',
  'herd-mentality': 'Think like the flock!',
  'wavelength': 'Read the clue-giver\'s mind!',
  'bluff-clash': 'Spot the real truth!',
  'emoji-telephone': 'Vote for the funniest step: your pick counts as a vote.',
  'debate-duel': 'Heckle the speakers, then back who won you over!',
};

export default function AudiencePage({ params }: { params: Promise<{ roomCode: string; key: string }> }) {
  const { roomCode, key } = use(params);
  const [state, setState] = useState<AudienceState | null>(null);
  const [error, setError] = useState('');
  const [pending, setPending] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState('');
  const router = useRouter();
  useImmersive('party-phone');

  const { reconnecting } = usePartyStream(`/api/party/stream/audience?roomCode=${roomCode}&key=${key}`, {
    onData: (data) => {
      if (data.error) {
        try { localStorage.removeItem('partyLastPlayed'); } catch { /* ignore */ }
        setError(data.error);
      } else setState(data);
    },
  });

  // Step up from the audience into the next game, under the same name.
  const joinNextGame = async () => {
    setJoining(true);
    setJoinError('');
    try {
      const res = await fetch('/api/party/join', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ roomCode, fromAudience: key, asGuest: playsAsGuest() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.playerId) {
        setJoinError(data.error || 'Couldn’t join, try again');
        return;
      }
      const seat = { roomCode, playerId: data.playerId, at: Date.now() };
      try { localStorage.setItem('partyLastPlayed', JSON.stringify(seat)); } catch { /* ignore */ }
      router.push(`/party/player/${roomCode}/${data.playerId}`);
    } catch {
      setJoinError('Connection problem, try again');
    } finally {
      setJoining(false);
    }
  };

  const vote = async (choice: string) => {
    setPending(choice);
    try {
      await fetch('/api/party/action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ roomCode, playerId: key, action: { type: 'AUDIENCE_VOTE', choice } }),
      });
    } finally {
      setPending(null);
    }
  };

  if (error) return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '1rem', background: 'var(--party-bg)', padding: '1rem', textAlign: 'center' }}>
      <div style={{ fontSize: '3rem' }}>🚪</div>
      <p style={{ color: 'var(--party-red)', fontWeight: 700 }}>{error}</p>
      <Link href="/party" className="party-btn party-btn-primary">Back to Party</Link>
    </div>
  );

  if (!state) return (
    <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--party-bg)', color: 'var(--party-text-muted)' }}>
      Joining the audience in {roomCode}…
    </div>
  );

  const standings = [...state.players].sort((a, b) => b.score - a.score);

  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', background: 'var(--party-bg)' }}>
      <div className="player-header party-content" style={{ borderBottomColor: 'var(--party-cyan)', gap: '0.5rem', flexWrap: 'wrap' }}>
        <div style={{ minWidth: 0 }}>
          <div className="player-header-name" style={{ color: 'var(--party-cyan)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{state.me.name}</div>
          <div style={{ fontSize: '0.75rem', color: 'var(--party-text-muted)' }}>👀 Audience · {state.audienceSize} watching</div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginLeft: 'auto' }}>
          <PhoneSessionControls
            roomCode={roomCode}
            actorKey={key}
            currentName={state.me.name}
            isAudience
          />
          <div style={{ textAlign: 'right' }}>
            <div className="player-header-score-label">Points</div>
            <div className="player-header-score">{state.me.score}</div>
          </div>
        </div>
      </div>
      {state.paused && (
        <div className="party-paused party-content" role="status">
          <strong>⏸️ Paused</strong>
          <span>Votes are locked until the host starts the clock again.</span>
        </div>
      )}
      {reconnecting && (
        <div role="status" style={{ background: 'var(--party-yellow)', color: '#000', textAlign: 'center', fontWeight: 700, fontSize: '0.85rem', padding: '0.35rem' }}>Reconnecting…</div>
      )}

      <div className="player-body party-content">
        {state.canJoinGame && (
          <div style={{ marginBottom: '1rem', textAlign: 'center' }}>
            <button type="button" className="party-btn party-btn-primary" style={{ width: '100%' }} disabled={joining} onClick={joinNextGame}>
              🎮 Join the next game as {state.me.name}
            </button>
            {joinError && <p role="alert" style={{ color: 'var(--party-red)', fontWeight: 700, marginTop: '0.4rem' }}>{joinError}</p>}
          </div>
        )}
        {state.heckle ? (
          <HeckleBox
            speaker={state.heckle.speaker}
            proposition={state.heckle.proposition}
            onSend={async (text) => {
              const res = await fetch('/api/party/action', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ roomCode, playerId: key, action: { type: 'SUBMIT_HECKLE', text } }),
              }).catch(() => null);
              return Boolean(res?.ok);
            }}
          />
        ) : state.poll ? (
          <div style={{ display: 'flex', flexDirection: 'column', flex: 1, gap: '1rem' }}>
            <div style={{ textAlign: 'center', fontSize: '0.75rem', letterSpacing: '0.12em', textTransform: 'uppercase', color: 'var(--party-cyan)', fontWeight: 900 }}>Audience vote</div>
            <div className="player-vote-prompt-text text-center">{state.poll.prompt}</div>
            <div className={state.poll.choices.length > 4 ? 'player-faker-vote-grid' : ''} style={state.poll.choices.length > 4 ? undefined : { display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
              {state.poll.choices.map((c) => {
                const mine = state.poll!.myChoice === c.id;
                return (
                  <button key={c.id} className={state.poll!.choices.length > 4 ? 'player-faker-vote-btn' : 'player-vote-btn'} disabled={pending !== null || state.paused}
                    aria-pressed={mine}
                    style={mine ? { outline: '3px solid var(--party-cyan)', outlineOffset: 2 } : undefined}
                    onClick={() => vote(c.id)}>
                    {mine ? '✓ ' : ''}{c.label}
                  </button>
                );
              })}
            </div>
            <p className="player-waiting-sub" style={{ textAlign: 'center' }}>
              {state.poll.myChoice ? 'Vote locked in — tap another to change it. ' : ''}{POLL_HINT[state.gameType] || ''}
            </p>
          </div>
        ) : (
          <div className="player-waiting">
            <div className="player-look-tv-icon">📺</div>
            <div className="player-waiting-title">{state.phase === 'LOBBY' ? "You're in the audience!" : 'Watch the TV'}</div>
            <p className="player-waiting-sub">{state.phase === 'LOBBY' ? 'Voting opens once the game starts.' : 'The next audience vote will pop up here.'}</p>
          </div>
        )}

        {standings.length > 0 && (
          <div style={{ marginTop: '1.5rem' }}>
            <div className="player-waiting-sub" style={{ fontWeight: 800, marginBottom: '0.5rem' }}>Scoreboard</div>
            {standings.map((p, i) => (
              <div key={p.id} style={{ display: 'flex', justifyContent: 'space-between', padding: '0.3rem 0', borderBottom: '1px solid var(--party-border)', fontSize: '0.9rem' }}>
                <span style={{ color: p.avatarColor, fontWeight: 700 }}>{i + 1}. {p.name}</span>
                <span>{p.score}</span>
              </div>
            ))}
          </div>
        )}
        {state.audienceLeaders.length > 0 && (
          <div style={{ marginTop: '1rem' }}>
            <div className="player-waiting-sub" style={{ fontWeight: 800, marginBottom: '0.5rem' }}>Top of the audience</div>
            {state.audienceLeaders.map((a, i) => (
              <div key={a.name} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.85rem', padding: '0.2rem 0' }}>
                <span>{i + 1}. {a.name}</span><span>{a.score}</span>
              </div>
            ))}
          </div>
        )}
      </div>
      <ReactionBar onReact={(emoji) => { fetch('/api/party/action', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ roomCode, playerId: key, action: { type: 'SUBMIT_REACTION', emoji } }) }).catch(() => {}); }} />
    </div>
  );
}
