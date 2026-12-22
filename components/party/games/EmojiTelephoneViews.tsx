'use client';

import { useWatchTv } from '@/components/party/show/hasTv';
import { PhoneWaiting } from '@/components/party/show/PhoneWaiting';
import { Reveal } from '@/components/party/show/reveal';
import { EmojiText } from './shared';
import { PointsPop, StatusDots, Who, useResultReveal } from './comedyShow';
import { EmojiComposer, GuessBox, useSent } from './EmojiKeyboard';
import { ChainHost, ChainPhone } from './EmojiChainViews';

// Emoji Telephone's screens for Quick decode: the clue and the reveal on the TV, and on the phone
// the emoji keyboard, the guess box and the reveal. Chain mode's screens are in EmojiChainViews.tsx.
// The game itself is lib/party/games/emoji-telephone.ts.

export function EmojiTelephoneHost({ state, secondsLeft, pct, seated }: { state: any; secondsLeft: number | null; pct: number; seated: any[] }) {
  const hd = state.hostData || {};
  if (String(state.phase).startsWith('CHAIN_')) return <ChainHost state={state} secondsLeft={secondsLeft} pct={pct} seated={seated} />;
  if (!['TRANSLATE', 'GUESS', 'REVEAL'].includes(state.phase)) return null;
  return (
    <div className="center-stack phase-enter comedy-stack" style={{ maxWidth: '1200px', width: '100%' }}>
      <div className={`host-phase-title${state.phase === 'REVEAL' ? ' comedy-title-sm' : ''}`}>
        <EmojiText text={state.phase === 'TRANSLATE'
          ? '🔗 Step 1: Turn Your Phrase Into Emojis!'
          : `🕵️ Clue ${hd.round || 1} of ${hd.totalRounds}`} />
      </div>
      {state.phase !== 'REVEAL' && (hd.subMessage || hd.message) && (
        <p className="host-prompting-sub comedy-sub-tight">{hd.subMessage || hd.message}</p>
      )}
      {secondsLeft !== null && state.phase !== 'REVEAL' && (
        <div className="comedy-timer" style={{ maxWidth: 500 }}>
          <div className="host-timer-bar-wrap" style={{ flex: 1, margin: 0 }}><div className="host-timer-bar" style={{ width: `${pct}%`, background: 'var(--party-green)' }} /></div>
          <div className="comedy-timer-num">{Math.ceil(secondsLeft)}s</div>
        </div>
      )}
      {state.phase === 'GUESS' && (
        <div className="party-card emoji-clue-card">
          <div className="emoji-clue-by">{hd.authorName}’s clue</div>
          <div className="emoji-clue-emojis">{hd.emojis}</div>
        </div>
      )}
      {(state.phase === 'TRANSLATE' || state.phase === 'GUESS') && (
        <StatusDots seated={seated} done={state.done} exclude={state.phase === 'GUESS' ? [hd.authorId] : undefined} />
      )}
      {state.phase === 'REVEAL' && hd.reveal && <EmojiReveal state={state} />}
    </div>
  );
}

/** The guesses land worst to best, then the phrase slams in, then the points pop. */
function EmojiReveal({ state }: { state: any }) {
  const hd = state.hostData;
  const r = hd.reveal;
  // The server sends them best first; the TV builds up from the worst.
  const ordered: any[] = [...(r.guesses || [])].reverse();
  const n = ordered.length;
  const step = useResultReveal(`emoji-${hd.round}`, hd.revealTimeline, n + 1);
  const best = r.guesses?.[0];
  return (
    <div className="emoji-reveal">
      <div className="party-card emoji-clue-card reveal">
        <div className="emoji-clue-by">{r.authorName}’s clue</div>
        <div className="emoji-clue-emojis">{r.emojis}</div>
        <div className="emoji-phrase-label">The phrase was</div>
        <Reveal step={step} at={n} effect="slam" className="emoji-phrase">&ldquo;{r.phrase}&rdquo;</Reveal>
        <Reveal step={step} at={n + 1} effect="pop" className="emoji-author-points">
          {r.cracked ? <>{r.authorName} <span className="comedy-points">+{(r.authorPoints || 0).toLocaleString()}</span>: {r.cracked} cracked it</> : `Nobody cracked ${r.authorName}’s clue`}
        </Reveal>
      </div>
      <div className="party-card emoji-guesses" data-count={n}>
        {n === 0 && <div className="comedy-faces-empty" style={{ textAlign: 'center' }}>No guesses</div>}
        {ordered.map((g, i) => (
          <Reveal key={g.playerId} step={step} at={i} effect="land"
            className={`emoji-guess${step >= n + 1 && best && g.playerId === best.playerId && g.points > 0 ? ' best' : ''}`}>
            <span className="emoji-guess-text">
              <Who id={g.playerId} players={state.players} /> <span className="emoji-guess-said">&ldquo;{g.guess}&rdquo;</span>
            </span>
            <span className="emoji-guess-points">
              {g.exact && <Reveal step={step} at={n + 1} effect="pop" inline>🎯 </Reveal>}
              <PointsPop points={g.points} step={step} at={n + 1} />
              {g.bonus > 0 && <Reveal step={step} at={n + 1} effect="pop" inline className="emoji-speed"> ⚡+{g.bonus}</Reveal>}
            </span>
          </Reveal>
        ))}
      </div>
    </div>
  );
}

export function EmojiTelephonePhone({ state, pd, hd, sendAction }: { state: any; pd: any; hd: any; sendAction: (action: any) => Promise<boolean> }) {
  const [sent, send] = useSent(`${state?.phase}-${pd?.round ?? ''}-${pd?.prompt ?? ''}`, sendAction);
  const watchTv = useWatchTv();
  const waitProps = { waitingOn: state.waitingOn, players: state.players, meId: state.me?.id as string | undefined };
  if (String(state.phase).startsWith('CHAIN_')) return <ChainPhone state={state} pd={pd} hd={hd} sendAction={sendAction} />;

  return (
    <>
      {pd?.phase === 'TRANSLATE' && (pd.submitted || sent !== null) && (
        <PhoneWaiting
          {...waitProps}
          title={pd.watching ? watchTv : 'Emojis sent ✓'}
          detail={pd.watching ? undefined : <><div className="comedy-wait-prompt">“{pd.prompt}”</div><div className="emoji-wait-emojis">{typeof pd.submitted === 'string' ? pd.submitted : sent}</div></>}
          tip="You score 250 for everyone who gets at least half of your phrase."
        />
      )}
      {pd?.phase === 'TRANSLATE' && !pd.submitted && sent === null && (
        <EmojiComposer key={pd.prompt} state={state} heading="Turn this phrase into emojis only" prompt={pd.prompt} onSend={(emojis) => send({ type: 'SUBMIT_EMOJIS', emojis }, emojis)} />
      )}
      {pd?.phase === 'GUESS' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', flex: 1, justifyContent: 'center' }}>
          <div style={{ textAlign: 'center', fontWeight: 900, color: 'var(--party-cyan)', fontSize: '0.9rem', textTransform: 'uppercase' }}>
            {pd.isAuthor ? `🤫 Clue ${pd.round} of ${pd.totalRounds}: yours!` : `🕵️ Clue ${pd.round} of ${pd.totalRounds}: ${pd.authorName}’s`}
          </div>
          <div className="party-card" style={{ padding: '1.5rem', textAlign: 'center', fontSize: '2.8rem', letterSpacing: '0.1em', overflowWrap: 'anywhere' }}>
            {pd.emojis}
          </div>
          {pd.isAuthor ? (
            <PhoneWaiting {...waitProps} title="They’re decoding yours 🤫" tip="You score 250 for everyone who gets at least half of it. No hints!" />
          ) : pd.submitted || sent !== null ? (
            <PhoneWaiting {...waitProps} title="Guess in ✓" detail={`“${typeof pd.submitted === 'string' ? pd.submitted : sent}”`} tip="Guesses are revealed worst to best, then the phrase." />
          ) : (
            <GuessBox key={pd.round} state={state} button="Submit Guess 🔗" onSend={(guess) => send({ type: 'SUBMIT_GUESS', guess }, guess)}
              note="The exact phrase scores 1,000, plus up to 200 for being quick. Part of it scores too; wrong extra words cost." />
          )}
        </div>
      )}
      {pd?.phase === 'REVEAL' && (pd.reveal || hd.reveal) && (() => {
        const r = pd.reveal || hd.reveal;
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
            <div className={`comedy-own${pd.myPoints ? ' good' : ''}`} role="status">
              {pd.isAuthor
                ? (pd.myPoints ? `${r.cracked} cracked your clue! +${pd.myPoints.toLocaleString()}` : 'Nobody cracked your clue')
                : pd.myGuess
                ? (pd.myExact ? `🎯 Spot on! +${(pd.myPoints || 0).toLocaleString()}` : `Your guess scored +${(pd.myPoints || 0).toLocaleString()}`)
                : 'No guess from you this time'}
              {!pd.isAuthor && pd.myBonus > 0 && <span className="comedy-own-sub">⚡ {pd.myBonus} of that for being quick</span>}
              {!pd.isAuthor && pd.myRank && pd.myPoints > 0 && r.guesses.length > 1 && <span className="comedy-own-sub">{pd.myRank === 1 ? 'Closest guess!' : `#${pd.myRank} of ${r.guesses.length} guesses`}</span>}
            </div>
            <div style={{ textAlign: 'center', fontWeight: 900, color: 'var(--party-yellow)', fontSize: '0.9rem', textTransform: 'uppercase' }}>
              🔗 Clue {pd.round} of {pd.totalRounds}
            </div>
            <div className="party-card" style={{ padding: '1rem', textAlign: 'center' }}>
              <div style={{ fontSize: '2.2rem', overflowWrap: 'anywhere' }}>{r.emojis}</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--party-text-muted)', fontWeight: 800, textTransform: 'uppercase', marginTop: '0.35rem' }}>{r.authorName}’s phrase was</div>
              <div style={{ fontSize: '1.2rem', fontWeight: 900, marginTop: '0.2rem' }}>&ldquo;{r.phrase}&rdquo;</div>
            </div>
            {r.guesses.map((g: any) => (
              <div key={g.playerId} className="party-card" style={{ padding: '0.6rem 0.85rem', display: 'flex', justifyContent: 'space-between', gap: '0.5rem', alignItems: 'baseline' }}>
                <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}><strong>{g.name}</strong> <span style={{ color: 'var(--party-text-muted)' }}>&ldquo;{g.guess}&rdquo;</span></span>
                <span style={{ fontWeight: 900, whiteSpace: 'nowrap', color: g.exact ? 'var(--party-green)' : 'var(--party-yellow)' }}>{g.exact ? '🎯 ' : ''}+{g.points}{g.bonus ? ` ⚡+${g.bonus}` : ''}</span>
              </div>
            ))}
          </div>
        );
      })()}
    </>
  );
}
