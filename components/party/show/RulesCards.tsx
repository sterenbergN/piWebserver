'use client';

// The rules moment on Start (the RULES phase, lib/party/next-game.ts): three narrated cards on
// the TV, about four seconds each, that the host or VIP can skip. Phones show "Watch the TV"
// with the goal, or the cards themselves in a phones-only room.

import { useEffect, useState } from 'react';
import { useRulesNarration } from '../HostShow';
import { RULES_MS, RULE_CARD_MS, ruleCardIndex, type RulesMoment } from '@/lib/party/next-game';

type RulesState = {
  phase: string;
  hostData?: { rules?: RulesMoment; autoAdvanceAt?: number };
  paused?: { at: number; autoAdvanceAt: number } | null;
};

/** Time left in the rules moment, ticking (null until the first tick, so the first render matches the server's). */
function useMsLeft(state: RulesState): number | null {
  const deadline = state.paused ? null : state.hostData?.autoAdvanceAt;
  const pausedLeft = state.paused ? state.paused.autoAdvanceAt - state.paused.at : null;
  const [left, setLeft] = useState<number | null>(null);
  useEffect(() => {
    if (pausedLeft !== null) { setLeft(pausedLeft); return; }
    if (typeof deadline !== 'number') { setLeft(null); return; }
    const tick = () => setLeft(Math.max(0, deadline - Date.now()));
    tick();
    const id = setInterval(tick, 200);
    return () => clearInterval(id);
  }, [deadline, pausedLeft]);
  return left;
}

/** The TV's rules cards. */
export function RulesCards({ state, sendAction }: { state: RulesState; sendAction: (action: { type: string }) => unknown }) {
  const rules = state.hostData?.rules;
  const msLeft = useMsLeft(state);
  const index = msLeft === null ? 0 : ruleCardIndex(msLeft, rules?.cards.length || 3);
  useRulesNarration(msLeft === null ? null : rules, index);
  if (!rules) return null;
  const card = rules.cards[index];
  // Time left on this card, for its progress bar.
  const cardLeft = msLeft === null ? RULE_CARD_MS : Math.max(0, msLeft - (rules.cards.length - 1 - index) * RULE_CARD_MS);
  return (
    <div className="rules-moment phase-enter" role="region" aria-label={`How to play ${rules.name}`}>
      <div className="rules-head">
        <span className="rules-emoji" aria-hidden>{rules.emoji}</span>
        <span className="rules-game">{rules.name}</span>
        <span className="rules-howto">How to play</span>
      </div>
      <div key={index} className="rules-card reveal-slam" aria-live="polite">
        <div className="rules-card-step">{index + 1}<span>/{rules.cards.length}</span></div>
        <div className="rules-card-big">{card.big}</div>
        {card.small && <div className="rules-card-small">{card.small}</div>}
        <div className="rules-card-timer" aria-hidden>
          <span style={{ width: `${Math.min(100, (cardLeft / RULE_CARD_MS) * 100)}%` }} />
        </div>
      </div>
      <div className="rules-foot">
        <div className="rules-pips" aria-hidden>
          {rules.cards.map((_, i) => <span key={i} className={i <= index ? 'on' : undefined} />)}
        </div>
        <button type="button" className="party-btn party-btn-outline party-btn-inline rules-skip" onClick={() => sendAction({ type: 'BEGIN_GAME' })}>
          ⏭ Skip the rules
        </button>
      </div>
    </div>
  );
}

/** The phone during the rules: eyes on the TV (or, with no TV, the cards right here). */
export function PhoneRules({ rules, phonesOnly }: { rules?: RulesMoment; phonesOnly?: boolean }) {
  if (!rules) return null;
  if (phonesOnly) {
    return (
      <div className="phone-rules">
        <div className="phone-rules-game">{rules.emoji} {rules.name}</div>
        <div className="phone-rules-sub">How to play ({Math.round(RULES_MS / 1000)} seconds)</div>
        <ol className="phone-rules-list">
          {rules.cards.map((c, i) => (
            <li key={i}><strong>{c.big}</strong>{c.small && <span>{c.small}</span>}</li>
          ))}
        </ol>
      </div>
    );
  }
  return (
    <div className="phone-rules">
      <div className="phone-rules-tv" aria-hidden>📺</div>
      <div className="phone-rules-game">Watch the TV</div>
      <div className="phone-rules-sub">{rules.emoji} {rules.name} is about to start</div>
      <div className="phone-rules-goal">🎯 {rules.goal}</div>
    </div>
  );
}
