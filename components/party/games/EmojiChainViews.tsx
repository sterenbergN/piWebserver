'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { useWatchTv } from '@/components/party/show/hasTv';
import { PhoneWaiting } from '@/components/party/show/PhoneWaiting';
import { Reveal } from '@/components/party/show/reveal';
import { SURVIVED_AT, type ChainStep } from '@/lib/party/games/emoji-chain-timing';
import { EmojiText } from './shared';
import { FaceRow, PointsPop, StatusDots, Who, pluralize, useResultReveal } from './comedyShow';
import { EmojiComposer, GuessBox, useSent } from './EmojiKeyboard';

// Emoji Telephone's Chain mode: writing (every chain at once), then each chain played back on the
// TV step by step, start against end, and the vote for its funniest step. A phones-only room has
// no TV, so its phones play the chain back themselves. The game is lib/party/games/emoji-chain.ts.

type ChainView = { number: number; total: number; ownerId: string; phrase: string; steps: ChainStep[]; end: string | null; closeness: number };

const STAND_IN = { drawn: 'Out of time: the house drew it', passed: 'Out of time: passed on as it was' } as const;

/**
 * The beat the story has reached. Unlike a reveal's flourishes, these beats are the story itself,
 * so they play in order for people who asked for less motion too (without the animation).
 */
function useStoryStep(key: string, timeline: number[] | undefined): number {
  const [at, setAt] = useState<{ key: string; step: number }>({ key, step: -1 });
  const signature = (timeline || []).join(',');
  useEffect(() => {
    setAt({ key, step: -1 });
    const timers = (timeline || []).map((ms, i) => setTimeout(() => setAt({ key, step: i }), ms));
    return () => timers.forEach(clearTimeout);
  }, [key, signature]);
  // The first render of the next chain mustn't show it finished.
  return at.key === key ? at.step : -1;
}

export function verdict(chain: Pick<ChainView, 'end' | 'closeness'>): { text: string; good: boolean } {
  if (chain.end === null) return { text: '📵 Nobody ever guessed it', good: false };
  if (chain.closeness >= 1) return { text: '🎯 Survived in one piece!', good: true };
  const pct = Math.round(chain.closeness * 100);
  if (chain.closeness >= SURVIVED_AT) return { text: `🔗 Survived: ${pct}% made it`, good: true };
  return { text: chain.closeness > 0 ? `💥 Derailed: ${pct}% made it` : '💥 Completely derailed!', good: false };
}

/** Long clues and guesses get smaller type, so every card keeps its size. */
const sizeOf = (s: { kind: string; text: string }) => {
  const n = [...s.text].length;
  return s.kind === 'emoji' ? (n <= 8 ? 'l' : n <= 18 ? 'm' : 's') : n <= 26 ? 'l' : n <= 48 ? 'm' : 's';
};

// ─── TV ─────────────────────────────────────────────────────────────────────────

export function ChainHost({ state, secondsLeft, pct, seated }: { state: any; secondsLeft: number | null; pct: number; seated: any[] }) {
  const hd = state.hostData || {};
  const timer = secondsLeft !== null && (
    <div className="comedy-timer" style={{ maxWidth: '40rem' }}>
      <div className="host-timer-bar-wrap" style={{ flex: 1, margin: 0 }}><div className="host-timer-bar" style={{ width: `${pct}%`, background: 'var(--party-green)' }} /></div>
      <div className="comedy-timer-num">{Math.ceil(secondsLeft)}s</div>
    </div>
  );
  switch (state.phase) {
    case 'CHAIN_DRAW':
    case 'CHAIN_READ':
      return (
        <div className="echain phase-enter" key={hd.step}>
          <div className="host-phase-title"><EmojiText text={state.phase === 'CHAIN_DRAW' ? '😀 Say it in emojis!' : '✏️ What does it say?'} /></div>
          <p className="host-prompting-sub echain-sub">{hd.subMessage}</p>
          <ol className="echain-track" aria-label={`Step ${hd.step} of ${hd.steps}`}>
            {Array.from({ length: hd.steps || 0 }, (_, i) => (
              <li key={i} className={i + 1 < hd.step ? 'done' : i + 1 === hd.step ? 'now' : undefined}>{i + 1 < hd.step ? '✓' : i % 2 ? '✏️' : '😀'}</li>
            ))}
          </ol>
          {timer}
          <StatusDots seated={seated} done={state.done} />
        </div>
      );
    case 'CHAIN_PLAY':
      return hd.chain ? <ChainPlay state={state} /> : null;
    case 'CHAIN_VOTE':
      return hd.chain ? (
        <div className="echain phase-enter">
          <div className="host-phase-title comedy-title-sm"><EmojiText text="😂 Which step was the funniest?" /></div>
          {timer}
          <ChainStrip chain={hd.chain} players={state.players} compact last={<VerdictTile chain={hd.chain} />} />
          <StatusDots seated={seated} done={state.done} />
        </div>
      ) : null;
    case 'CHAIN_RESULT':
      return hd.chain ? <ChainResult state={state} /> : null;
    case 'CHAIN_QUICK':
      return Array.isArray(hd.quick) ? <QuickOnes state={state} /> : null;
    default:
      return null;
  }
}

function ChainPlay({ state }: { state: any }) {
  const hd = state.hostData;
  const step = useStoryStep(`play-${hd.round ?? ''}-${hd.chain.number}`, hd.revealTimeline);
  return <ChainStory chain={hd.chain} players={state.players} step={step} />;
}

/** The playback at one beat: the steps landing, then start against end. */
export function ChainStory({ chain, players, step }: { chain: ChainView; players: Record<string, any>; step: number }) {
  const n = chain.steps.length;
  if (step < n + 1) {
    return (
      <div className="echain">
        <div className="host-phase-title comedy-title-sm"><EmojiText text={`🔗 Chain ${chain.number} of ${chain.total}`} /></div>
        <ChainStrip chain={chain} players={players} step={step} last={<div className="echain-card end"><span className="echain-wonder">Did it make it?</span></div>} />
      </div>
    );
  }
  const v = verdict(chain);
  return (
    <div className="echain">
      <div className="echain-versus">
        <div className="echain-side start">
          <div className="echain-side-label">It started as</div>
          <div className="echain-side-text">&ldquo;{chain.phrase}&rdquo;</div>
        </div>
        <div className="echain-side-arrow" aria-hidden>➜</div>
        <div className={`echain-side end${step >= n + 2 ? (v.good ? ' good' : ' bad') : ''}`}>
          <div className="echain-side-label">It ended as</div>
          <div className="echain-side-text">{chain.end === null ? '…silence' : <>&ldquo;{chain.end}&rdquo;</>}</div>
        </div>
      </div>
      <Reveal step={step} at={n + 2} effect="slam" className={`echain-verdict${v.good ? ' good' : ''}`}>{v.text}</Reveal>
      <div className="echain-people">
        {chain.steps.map((s, i) => <span key={i} className={s.standIn ? 'out' : undefined}>{players[s.authorId]?.avatar || '?'}<small>{players[s.authorId]?.name}</small></span>)}
      </div>
    </div>
  );
}

/** The whole chain as cards, in reading order: the phrase, each step, and one tile more. */
function ChainStrip({ chain, players, step = Infinity, compact, last, extra, highlight }: {
  chain: ChainView; players: Record<string, any>; step?: number; compact?: boolean; last?: ReactNode;
  /** Something under a step's text (its votes). */
  extra?: (n: number, s: ChainStep) => ReactNode;
  highlight?: number[];
}) {
  return (
    <div className={`echain-strip${compact ? ' compact' : ''}`} data-steps={chain.steps.length}>
      <Reveal step={step} at={0} effect="slam" className="echain-card first">
        <div className="echain-card-head"><span className="echain-num">▶</span><span><Who id={chain.ownerId} players={players} />’s phrase</span></div>
        <div className="echain-text phrase" data-size={sizeOf({ kind: 'phrase', text: chain.phrase })}>&ldquo;{chain.phrase}&rdquo;</div>
      </Reveal>
      {chain.steps.map((s, i) => (
        <Reveal key={i} step={step} at={i + 1} effect="slam" className={`echain-card ${s.kind}${highlight?.includes(i + 1) ? ' won' : ''}${s.standIn ? ' stand-in' : ''}`}>
          <div className="echain-card-head"><span className="echain-num">{i + 1}</span><Who id={s.authorId} players={players} /></div>
          <div className={`echain-text ${s.kind}`} data-size={sizeOf(s)}>{s.kind === 'emoji' ? s.text : <>&ldquo;{s.text}&rdquo;</>}</div>
          {s.standIn && <div className="echain-note">{STAND_IN[s.standIn]}</div>}
          {extra?.(i + 1, s)}
        </Reveal>
      ))}
      {last}
    </div>
  );
}

function VerdictTile({ chain, children }: { chain: ChainView; children?: ReactNode }) {
  const v = verdict(chain);
  return <div className={`echain-card end${v.good ? ' good' : ''}`}><span className="echain-tile-verdict">{v.text}</span>{children}</div>;
}

function ChainResult({ state }: { state: any }) {
  const hd = state.hostData;
  const step = useResultReveal(`chain-${hd.round ?? ''}-${hd.chain.number}`, hd.revealTimeline, 2);
  const none = !hd.funniest?.length;
  return (
    <div className="echain">
      <div className="host-phase-title comedy-title-sm"><EmojiText text={none ? '🦗 No votes on this one' : '😂 The funniest step is…'} /></div>
      <ChainStrip
        chain={hd.chain}
        players={state.players}
        highlight={step >= 1 ? hd.funniest : undefined}
        extra={(n) => {
          const ids: string[] = hd.votes?.[n] || [];
          const points = hd.stepPoints?.[n] || 0;
          if (!points) return null;
          return (
            <div className="echain-votes">
              {ids.length > 0 && <FaceRow ids={ids} players={state.players} step={step} at={0} />}
              {hd.audiencePick === n && <Reveal step={step} at={0} effect="land" inline className="comedy-audience">👀 audience</Reveal>}
              <PointsPop points={points} step={step} at={2} />
            </div>
          );
        }}
        last={(
          <VerdictTile chain={hd.chain}>
            <Reveal step={step} at={2} effect="pop" className="echain-everyone">
              {hd.survivalPoints ? <><span className="comedy-points">+{hd.survivalPoints}</span> to everyone who wrote in it</> : 'Nothing left to pay out'}
            </Reveal>
          </VerdictTile>
        )}
      />
    </div>
  );
}

/** The chains that don't get the full playback in a big room: start against end, one after another. */
function QuickOnes({ state }: { state: any }) {
  const hd = state.hostData;
  const rows: any[] = hd.quick;
  const step = useResultReveal(`quick-${hd.round ?? ''}`, hd.revealTimeline, rows.length);
  return (
    <div className="echain">
      <div className="host-phase-title comedy-title-sm"><EmojiText text="⚡ First, the quick ones" /></div>
      <div className="echain-quick" data-count={rows.length}>
        {rows.map((q, i) => {
          const v = verdict(q);
          return (
            <Reveal key={i} step={step} at={i} effect="land" className={`echain-quick-row${v.good ? ' good' : ''}`}>
              <div className="echain-quick-from">&ldquo;{q.phrase}&rdquo;</div>
              <div className="echain-quick-to">➜ {q.end === null ? '…silence' : <>&ldquo;{q.end}&rdquo;</>}</div>
              <div className="echain-quick-foot">
                <span>{v.text}</span>
                <span>{(q.writers as string[]).map((id) => state.players[id]?.avatar).join(' ')} <PointsPop points={q.points} step={step} at={rows.length} /></span>
              </div>
            </Reveal>
          );
        })}
      </div>
    </div>
  );
}

// ─── Phone ──────────────────────────────────────────────────────────────────────

export function ChainPhone({ state, pd, hd, sendAction }: { state: any; pd: any; hd: any; sendAction: (action: any) => Promise<boolean> }) {
  const screen = `${state.phase}-${pd?.step ?? ''}-${hd?.round ?? ''}-${hd?.chain?.number ?? ''}`;
  const [sent, send] = useSent(screen, sendAction);
  const wait = { waitingOn: state.waitingOn, players: state.players, meId: state.me?.id as string | undefined };
  const phonesOnly = Boolean(state.settings?.phonesOnly);
  const watchTv = useWatchTv();
  const chain: ChainView | undefined = hd?.chain;

  switch (state.phase) {
    case 'CHAIN_DRAW':
    case 'CHAIN_READ': {
      const drawing = state.phase === 'CHAIN_DRAW';
      if (!pd || pd.watching) return <PhoneWaiting {...wait} title={watchTv} />;
      if (pd.submitted || sent !== null) {
        return (
          <PhoneWaiting
            {...wait}
            title={drawing ? 'Emojis sent ✓' : 'Phrase sent ✓'}
            detail={drawing
              ? <><div className="comedy-wait-prompt">“{pd.prompt}”</div><div className="emoji-wait-emojis">{pd.submitted || sent}</div></>
              : <><div className="emoji-wait-emojis">{pd.emojis}</div><div className="comedy-wait-prompt">“{pd.submitted || sent}”</div></>}
            tip={pd.step < pd.steps ? 'Someone else gets this next. A different chain is coming to you.' : 'That was the last step. Now for the show!'}
          />
        );
      }
      if (drawing) {
        return (
          <EmojiComposer key={pd.step} state={state} prompt={pd.prompt}
            heading={pd.step === 1 ? 'Your phrase: turn it into emojis' : `Step ${pd.step} of ${pd.steps}: turn this into emojis`}
            onSend={(emojis) => send({ type: 'SUBMIT_EMOJIS', emojis, step: pd.step }, emojis)} />
        );
      }
      return (
        <div className="echain-phone">
          <div className="ekb-heading">✏️ Step {pd.step} of {pd.steps}: what phrase is this?</div>
          <div className="party-card echain-phone-emojis">{pd.emojis}</div>
          <GuessBox key={pd.step} state={state} button="Pass it on 🔗" onSend={(guess) => send({ type: 'SUBMIT_GUESS', guess, step: pd.step }, guess)}
            note="Write the whole phrase, like “A shark at the dentist”. The next player only sees what you write." />
        </div>
      );
    }
    case 'CHAIN_PLAY':
      if (phonesOnly && chain) return <PhoneStory key={screen} chain={chain} players={state.players} timeline={hd.revealTimeline} />;
      return (
        <PhoneWaiting
          {...wait}
          title={chain ? `🔗 Chain ${chain.number} of ${chain.total}` : watchTv}
          detail={pd?.myStep ? `Step ${pd.myStep} is yours. Act natural.` : 'You’re not in this one. Sit back and judge.'}
          tip="Pick out the step where it went wrong: you vote for the funniest next."
        />
      );
    case 'CHAIN_VOTE': {
      const voted = pd?.voted ?? (sent !== null ? Number(sent) : null);
      const pick = voted ? chain?.steps[voted - 1] : undefined;
      if (!chain || !pd?.canVote || voted) {
        return <PhoneWaiting {...wait} title={voted ? 'Vote in ✓' : 'Nothing to vote for here'} detail={pick ? <>Step {voted}: {pick.kind === 'emoji' ? pick.text : `“${pick.text}”`}</> : undefined} tip="Every vote is 250 points for whoever wrote it." />;
      }
      return (
        <div className="echain-phone">
          <div className="ekb-heading">😂 Which step was the funniest?</div>
          <div className="echain-phone-start">It started as <strong>“{chain.phrase}”</strong></div>
          {(pd.options as number[]).map((n) => {
            const s = chain.steps[n - 1];
            return (
              <button key={n} type="button" className={`echain-vote ${s.kind}`} onClick={() => send({ type: 'SUBMIT_FUNNY_VOTE', step: n }, String(n))}>
                <span className="echain-num">{n}</span>
                <span className="echain-vote-text">{s.kind === 'emoji' ? s.text : `“${s.text}”`}</span>
                <span className="echain-vote-who">{state.players[s.authorId]?.avatar} {state.players[s.authorId]?.name}</span>
              </button>
            );
          })}
        </div>
      );
    }
    case 'CHAIN_RESULT':
    case 'CHAIN_QUICK': {
      const points = pd?.myPoints || 0;
      return (
        <div className="echain-phone">
          <div className={`comedy-own${points ? ' good' : ''}`} role="status">
            {points ? `+${points.toLocaleString()} for you` : 'Nothing for you this time'}
            {pd?.myVotes > 0 && <span className="comedy-own-sub">{pluralize(pd.myVotes, 'vote')} for your step 😂</span>}
          </div>
          {state.phase === 'CHAIN_QUICK' && (hd.quick || []).map((q: any, i: number) => (
            <div key={i} className="party-card echain-phone-row"><div>“{q.phrase}”</div><strong>➜ {q.end === null ? '…silence' : `“${q.end}”`}</strong><small>{verdict(q).text}</small></div>
          ))}
          {state.phase === 'CHAIN_RESULT' && chain && (hd.funniest || []).map((n: number) => {
            const s = chain.steps[n - 1];
            return (
              <div key={n} className="party-card echain-phone-row">
                <small>😂 Funniest step: {state.players[s.authorId]?.avatar} {state.players[s.authorId]?.name}</small>
                <strong className={s.kind}>{s.kind === 'emoji' ? s.text : `“${s.text}”`}</strong>
              </div>
            );
          })}
          {state.phase === 'CHAIN_RESULT' && chain && (
            <div className="party-card echain-phone-row"><div>“{chain.phrase}”</div><strong>➜ {chain.end === null ? '…silence' : `“${chain.end}”`}</strong><small>{verdict(chain).text}</small></div>
          )}
        </div>
      );
    }
    default:
      return null;
  }
}

/** A phones-only room's playback: the steps come up one under another. */
function PhoneStory({ chain, players, timeline }: { chain: ChainView; players: Record<string, any>; timeline?: number[] }) {
  const step = useStoryStep(`phone-${chain.number}`, timeline);
  const n = chain.steps.length;
  return (
    <div className="echain-phone">
      <div className="ekb-heading">🔗 Chain {chain.number} of {chain.total}</div>
      <Reveal step={step} at={0} effect="land" className="echain-phone-line first"><span>{players[chain.ownerId]?.avatar}</span><strong>“{chain.phrase}”</strong></Reveal>
      {chain.steps.map((s, i) => (
        <Reveal key={i} step={step} at={i + 1} effect="land" className={`echain-phone-line ${s.kind}`}>
          <span>{players[s.authorId]?.avatar}</span>
          <strong>{s.kind === 'emoji' ? s.text : `“${s.text}”`}{s.standIn && <small>{STAND_IN[s.standIn]}</small>}</strong>
        </Reveal>
      ))}
      <Reveal step={step} at={n + 2} effect="slam" className="echain-phone-verdict">{verdict(chain).text}</Reveal>
    </div>
  );
}
