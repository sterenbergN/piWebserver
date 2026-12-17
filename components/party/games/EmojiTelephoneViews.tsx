'use client';

import { useEffect, useState } from 'react';
import { EmojiText } from './shared';

// Emoji Telephone's screens: the clue and the reveal on the TV, and on the phone
// the emoji picker, the guess box and the reveal.
// The game itself is lib/party/games/emoji-telephone.ts.

/** The emoji picker's tabs. A phone's own emoji keyboard works too. */
const EMOJI_GROUPS: { label: string; icon: string; emojis: string[] }[] = [
  { label: 'Faces', icon: '😀', emojis: ['😀','😂','🤣','😊','😍','🥰','😘','😎','🤓','🧐','🤔','🤨','😐','🙄','😏','😴','🤤','😷','🤒','🤢','🤮','🥵','🥶','🥴','😵','🤯','🤠','🥳','😕','😟','😮','😲','😳','🥺','😢','😭','😱','😤','😡','🤬','😈','💀','☠️','💩','🤡','👹','👻','👽','🤖','🎃','😺','🙈','🙉','🙊'] },
  { label: 'People', icon: '🧑', emojis: ['👶','🧒','👦','👧','🧑','👨','👩','🧓','👴','👵','👮','🕵️','💂','👷','🤴','👸','👰','🤵','🎅','🦸','🦹','🧙','🧚','🧛','🧜','🧞','🧟','👨‍🍳','👩‍⚕️','👨‍🚀','👩‍🚒','👨‍🎤','👩‍🏫','👨‍🌾','💃','🕺','🏃','🚶','🧘','🏋️','🤸','🏊','🚴','👫','👪','💑','🙋','🤷','🙏','👋','👍','👎','👏','🙌','💪','🦵','👀','👂','👃','👄','🧠','🦷','👣','🧌','👽'] },
  { label: 'Animals', icon: '🐶', emojis: ['🐶','🐱','🐭','🐹','🐰','🦊','🐻','🐼','🐨','🐯','🦁','🐮','🐷','🐸','🐵','🐔','🐧','🐦','🦆','🦅','🦉','🦇','🐺','🐗','🐴','🦄','🐝','🐛','🦋','🐌','🐞','🐜','🕷️','🦂','🐢','🐍','🦎','🦖','🦕','🐙','🦑','🦐','🦀','🐡','🐠','🐟','🐬','🐳','🦈','🐊','🐅','🦓','🦍','🐘','🦛','🦒','🐪','🦘','🐑','🐐','🦌','🐕','🐈','🐓','🦃','🦚','🦜','🦢','🐁','🐿️','🦔','🦝','🪿','🐄','🦭','🦫','🦬','🦤'] },
  { label: 'Nature', icon: '🌳', emojis: ['🌵','🎄','🌲','🌳','🌴','🌱','🌿','☘️','🍀','🍁','🍂','🍄','🌷','🌹','🥀','🌺','🌸','🌼','🌻','🌞','🌝','🌚','🌙','⭐','🌟','✨','⚡','☄️','💥','🔥','🌪️','🌈','☀️','⛅','☁️','🌧️','⛈️','🌩️','❄️','☃️','⛄','🌬️','💨','💧','💦','🌊','🌍','🪐','🌋','🏔️','🏝️','🏜️','🌑'] },
  { label: 'Food', icon: '🍔', emojis: ['🍏','🍎','🍐','🍊','🍋','🍌','🍉','🍇','🍓','🍒','🍑','🥭','🍍','🥥','🥝','🍅','🍆','🥑','🥦','🥕','🌽','🌶️','🥒','🥔','🧅','🧄','🥐','🥖','🍞','🥨','🧀','🥚','🍳','🥞','🧇','🥓','🍗','🍖','🌭','🍔','🍟','🍕','🥪','🌮','🌯','🥗','🍝','🍜','🍲','🍣','🍤','🍙','🍚','🥟','🍦','🍩','🍪','🎂','🍰','🧁','🍫','🍬','🍭','🍿','☕','🍵','🥤','🍺','🍷','🍸','🍾','🥛','🧂','🧈','🫖'] },
  { label: 'Places', icon: '🚗', emojis: ['🚗','🚕','🚙','🚌','🚎','🏎️','🚓','🚑','🚒','🚚','🚜','🛵','🏍️','🚲','🛴','🚂','🚆','🚇','🚁','✈️','🛩️','🚀','🛸','⛵','🚤','🛳️','⚓','🚦','🗺️','🗽','🗼','🏰','🏯','🏟️','🎡','🎢','🎠','⛲','⛺','🏠','🏡','🏢','🏥','🏦','🏨','🏫','⛪','🕌','🏛️','🌆','🌃','🌉','🏖️','🏕️','🛤️','🗻','🅿️','🗳️','💒','🏗️'] },
  { label: 'Fun', icon: '⚽', emojis: ['⚽','🏀','🏈','⚾','🎾','🏐','🏉','🎱','🏓','🏸','🏒','⛳','🏹','🎣','🥊','🥋','⛸️','🎿','🛷','🏂','🏆','🥇','🎖️','🎪','🎭','🎨','🎬','🎤','🎧','🎼','🎹','🥁','🎷','🎺','🎸','🎻','🎲','♟️','🎯','🎳','🎮','🕹️','🧩','🎰','🎁','🎈','🎉','🎊','🎀','🎆','🎇','🧨','🎟️','🃏','🎫'] },
  { label: 'Things', icon: '💡', emojis: ['⌚','📱','💻','⌨️','🖥️','🖨️','💾','📷','📸','📹','🎥','📺','📻','⏰','⌛','📡','🔋','🔌','💡','🔦','🕯️','💸','💵','💰','💳','💎','⚖️','🔧','🔨','🛠️','⛏️','🔩','⚙️','🧲','🔫','💣','🔪','🗡️','⚔️','🛡️','🔮','💊','💉','🩹','🧬','🔬','🔭','🧹','🧻','🚽','🛁','🧼','🔑','🗝️','🚪','🛏️','🛋️','🪑','🧸','🖼️','🛒','👓','🕶️','👔','👕','👖','🧣','🧤','🧥','👗','👙','👠','👟','👑','🎩','🎓','💄','💍','💼','🎒','☂️','📚','📖','✏️','✂️','📌','📎','🔒','📦','✉️','📝','🗑️','🪥','📶','🕒','🧯','🪤','🛸'] },
  { label: 'Symbols', icon: '❤️', emojis: ['❤️','🧡','💛','💚','💙','💜','🖤','🤍','💔','❣️','💕','💯','💢','💬','💭','💤','🔔','🎵','➕','➖','✖️','➗','❓','❗','‼️','⁉️','⚠️','🚫','⛔','❌','⭕','✅','✔️','♻️','⚛️','☮️','☯️','🆗','🆒','🆕','🆘','🔝','🔙','🔜','🔄','➡️','⬅️','⬆️','⬇️','↩️','🔀','🔁','▶️','⏸️','⏩','⏪','🔊','🔇','💲','🏁','🚩','🏳️','🏴','🏳️‍🌈','🏴‍☠️','0️⃣','1️⃣','2️⃣','3️⃣','4️⃣','5️⃣','6️⃣','7️⃣','8️⃣','9️⃣','🔟','#️⃣'] },
];

/** Trim to `max` user-visible characters without splitting multi-codepoint emoji. */
function capGraphemes(text: string, max: number) {
  const parts = Array.from(new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text), (g) => g.segment);
  return parts.length > max ? parts.slice(0, max).join('') : text;
}

/**
 * Drop letters and numbers in any script while typing, keeping emoji (and keycaps like 1️⃣) whole.
 * The server does the same (sanitizeEmojiClue in lib/party/games/emoji-telephone.ts).
 */
function stripLetters(text: string) {
  return Array.from(new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text), (g) => g.segment)
    .map((g) => (/\p{Extended_Pictographic}|\p{Regional_Indicator}|⃣/u.test(g) ? g : g.replace(/[\p{L}\p{N}\p{M}]/gu, '')))
    .join('');
}

export function EmojiTelephoneHost({ state, secondsLeft, pct, seated }: { state: any; secondsLeft: number | null; pct: number; seated: any[] }) {
  return (
    <>
      {(state.phase === 'TRANSLATE' || state.phase === 'GUESS' || state.phase === 'REVEAL') && (
        <div className="center-stack phase-enter" style={{ maxWidth: '1000px', width: '100%' }}>
          <div className="host-phase-title">
            <EmojiText text={state.phase === 'TRANSLATE'
              ? '🔗 Step 1: Turn Your Phrase Into Emojis!'
              : `🕵️ Clue ${state.hostData.round || 1} of ${state.hostData.totalRounds}`} />
          </div>
          {state.phase !== 'REVEAL' && (state.hostData.subMessage || state.hostData.message) && (
            <p className="host-prompting-sub">{state.hostData.subMessage || state.hostData.message}</p>
          )}
          {secondsLeft !== null && state.phase !== 'REVEAL' && (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '1rem', maxWidth: '500px', width: '100%', margin: '0.5rem auto 1rem' }}>
              <div className="host-timer-bar-wrap" style={{ flex: 1, margin: 0 }}><div className="host-timer-bar" style={{ width: `${pct}%`, background: 'var(--party-green)' }} /></div>
              <div style={{ fontSize: '1.8rem', fontWeight: 900, fontFamily: 'monospace' }}>{Math.ceil(secondsLeft)}s</div>
            </div>
          )}
          {state.phase === 'GUESS' && (
            <div className="party-card" style={{ maxWidth: 'none', width: '100%', padding: '1.5rem', textAlign: 'center', marginBottom: '1rem' }}>
              <div style={{ fontSize: '0.9rem', color: 'var(--party-cyan)', textTransform: 'uppercase', fontWeight: 800 }}>{state.hostData.authorName}’s clue</div>
              <div style={{ fontSize: '4.5rem', lineHeight: 1.2, marginTop: '0.35rem', overflowWrap: 'anywhere' }}>{state.hostData.emojis}</div>
            </div>
          )}
          {(state.phase === 'TRANSLATE' || state.phase === 'GUESS') && (
            <div className="host-player-status-grid">
              {seated.filter((p: any) => state.phase !== 'GUESS' || p.id !== state.hostData.authorId).map((p: any) => {
                const done = state.done?.[p.id];
                return (
                  <div key={p.id} className="host-player-status">
                    <div className={`host-player-status-dot ${done ? 'done' : 'waiting'}`}>{done ? '✓' : p.name.charAt(0)}</div>
                    <span>{p.name}</span>
                  </div>
                );
              })}
            </div>
          )}
          {state.phase === 'REVEAL' && state.hostData.reveal && (() => {
            const r = state.hostData.reveal;
            return (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '1rem', width: '100%', marginTop: '0.5rem', alignItems: 'start' }}>
                <div className="party-card" style={{ maxWidth: 'none', padding: '1.25rem', textAlign: 'center', border: '3px solid var(--party-yellow)' }}>
                  <div style={{ fontSize: '0.85rem', color: 'var(--party-cyan)', textTransform: 'uppercase', fontWeight: 800 }}>{r.authorName}’s clue</div>
                  <div style={{ fontSize: '3rem', lineHeight: 1.2, margin: '0.35rem 0', overflowWrap: 'anywhere' }}>{r.emojis}</div>
                  <div style={{ fontSize: '0.85rem', color: 'var(--party-yellow)', textTransform: 'uppercase', fontWeight: 800 }}>The phrase was</div>
                  <div style={{ fontSize: '1.8rem', fontWeight: 900, marginTop: '0.25rem', overflowWrap: 'anywhere' }}>“{r.phrase}”</div>
                  <div style={{ marginTop: '0.6rem', color: 'var(--party-text-muted)', fontWeight: 800 }}>
                    {r.cracked ? `${r.authorName} +${r.authorPoints}: ${r.cracked} cracked it` : `Nobody cracked ${r.authorName}’s clue`}
                  </div>
                </div>
                <div className="party-card" style={{ maxWidth: 'none', padding: '1rem 1.25rem' }}>
                  {r.guesses.length === 0 && <div style={{ color: 'var(--party-text-muted)', fontWeight: 800, textAlign: 'center' }}>No guesses</div>}
                  {r.guesses.map((g: any) => (
                    <div key={g.playerId} style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: '0.75rem', padding: '0.4rem 0', borderBottom: '1px solid var(--party-border)' }}>
                      <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
                        <strong>{g.name}</strong> <span style={{ color: 'var(--party-text-muted)' }}>“{g.guess}”</span>
                      </span>
                      <span style={{ fontWeight: 900, whiteSpace: 'nowrap', color: g.exact ? 'var(--party-green)' : g.points ? 'var(--party-yellow)' : 'var(--party-text-muted)' }}>
                        {g.exact ? '🎯 ' : ''}+{g.points}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            );
          })()}
        </div>
      )}
    </>
  );
}

export function EmojiTelephonePhone({ state, pd, hd, sendAction }: { state: any; pd: any; hd: any; sendAction: (action: any) => Promise<boolean> }) {
  const [voted, setVoted] = useState(false);
  const [inputValue, setInputValue] = useState('');
  const [emojiTab, setEmojiTab] = useState(0);

  // A new screen starts fresh.
  useEffect(() => {
    setVoted(false);
    setInputValue('');
  }, [
    state?.phase,
    state?.data?.phase,
    state?.data?.question,
    state?.data?.prompt,
    state?.data?.clue,
    state?.data?.mathQuestion,
    state?.data?.miniGame,
    state?.data?.propBet,
    state?.data?.round,
  ]);

  const submitOnce = async (action: any) => {
    setVoted(true);
    if (!(await sendAction(action))) setVoted(false);
  };

  return (
    <>
      {pd?.phase === 'TRANSLATE' && !pd.watching && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem', flex: 1 }}>
          <div style={{ textAlign: 'center', fontWeight: 900, color: 'var(--party-yellow)', fontSize: '0.9rem', textTransform: 'uppercase' }}>
            🔗 Turn this phrase into emojis only
          </div>
          <div className="player-prompt-box">&ldquo;{pd.prompt}&rdquo;</div>
          {pd.submitted || voted ? (
            <div className="player-waiting">
              <div style={{ fontSize: '2.5rem' }}>{pd.submitted || inputValue}</div>
              <div className="player-waiting-title">Emojis Sent!</div>
              <div className="player-waiting-sub">Everyone else will try to decode it.</div>
            </div>
          ) : (
            <>
              <div style={{ background: 'rgba(255,255,255,0.05)', border: '2px solid var(--party-border)', borderRadius: '14px', padding: '0.75rem', minHeight: '3.2rem', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem' }}>
                <input
                  type="text"
                  value={inputValue}
                  onChange={(e) => setInputValue(capGraphemes(stripLetters(e.target.value), 20))}
                  placeholder="Tap or type emojis…"
                  aria-label="Your emoji clue"
                  style={{ background: 'transparent', border: 'none', color: '#fff', fontSize: '1.6rem', width: '100%', minWidth: 0, outline: 'none' }}
                />
                {inputValue && (
                  <button type="button" onClick={() => setInputValue((prev) => { const parts = Array.from(new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(prev), (g) => g.segment); return parts.slice(0, -1).join(''); })} aria-label="Delete the last emoji" className="party-btn party-btn-outline party-btn-inline" style={{ padding: '0.3rem 0.6rem', fontSize: '0.9rem' }}>
                    ⌫
                  </button>
                )}
              </div>
              <div role="tablist" aria-label="Emoji groups" style={{ display: 'flex', gap: '0.25rem', overflowX: 'auto' }}>
                {EMOJI_GROUPS.map((g, i) => (
                  <button
                    key={g.label}
                    type="button"
                    role="tab"
                    aria-selected={emojiTab === i}
                    aria-label={g.label}
                    title={g.label}
                    onClick={() => setEmojiTab(i)}
                    style={{ flex: '1 0 auto', minWidth: '44px', minHeight: '44px', fontSize: '1.3rem', padding: '0.3rem 0.45rem', borderRadius: '10px', border: `1px solid ${emojiTab === i ? 'var(--party-yellow)' : 'var(--party-border)'}`, background: emojiTab === i ? 'rgba(250, 204, 21, 0.2)' : 'rgba(255,255,255,0.04)', cursor: 'pointer' }}
                  >
                    {g.icon}
                  </button>
                ))}
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(44px, 1fr))', gap: '0.3rem', maxHeight: '260px', overflowY: 'auto', overflowX: 'hidden', padding: '0.4rem', background: 'rgba(0,0,0,0.25)', borderRadius: '12px' }}>
                {(EMOJI_GROUPS[emojiTab] ?? EMOJI_GROUPS[0]).emojis.map((em) => (
                  <button
                    key={em}
                    type="button"
                    onClick={() => setInputValue((prev) => capGraphemes(prev + em, 20))}
                    aria-label={`Add ${em}`}
                    style={{ fontSize: '1.6rem', lineHeight: 1, minHeight: '44px', background: 'rgba(255,255,255,0.05)', border: 'none', borderRadius: '8px', padding: 0, cursor: 'pointer', minWidth: 0, touchAction: 'manipulation' }}
                  >
                    {em}
                  </button>
                ))}
              </div>
              <button
                type="button"
                disabled={!inputValue.trim()}
                onClick={() => submitOnce({ type: 'SUBMIT_EMOJIS', emojis: inputValue.trim() })}
                className="party-btn party-btn-primary"
                style={{ padding: '0.9rem', fontSize: '1.1rem' }}
              >
                Send Emojis 🔗
              </button>
            </>
          )}
        </div>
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
            <div className="player-waiting">
              <div className="player-waiting-title">Everyone’s decoding your clue</div>
              <div className="player-waiting-sub">You score for each person who gets at least half of it.</div>
            </div>
          ) : pd.submitted || voted ? (
            <div className="player-waiting">
              <div className="player-waiting-title">Guess in!</div>
              <div className="player-waiting-sub">&ldquo;{pd.submitted || inputValue}&rdquo;</div>
            </div>
          ) : (
            <form
              style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}
              onSubmit={(e) => {
                e.preventDefault();
                if (inputValue.trim()) submitOnce({ type: 'SUBMIT_GUESS', guess: inputValue.trim() });
              }}
            >
              <input
                type="text"
                value={inputValue}
                onChange={(e) => setInputValue(e.target.value)}
                className="party-input"
                placeholder="What’s the phrase?"
                maxLength={80}
                autoFocus
                enterKeyHint="send"
                style={{ textAlign: 'center', fontSize: '1.1rem', padding: '1rem' }}
              />
              <button type="submit" disabled={!inputValue.trim()} className="party-btn party-btn-primary" style={{ padding: '1rem', fontSize: '1.1rem' }}>
                Submit Guess 🔗
              </button>
              <div style={{ textAlign: 'center', fontSize: '0.8rem', color: 'var(--party-text-muted)' }}>The exact phrase scores 1,000; part of it scores too, but wrong extra words cost.</div>
            </form>
          )}
        </div>
      )}
      {pd?.phase === 'REVEAL' && (pd.reveal || hd.reveal) && (() => {
        const r = pd.reveal || hd.reveal;
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
            <div style={{ textAlign: 'center', fontWeight: 900, color: 'var(--party-yellow)', fontSize: '0.9rem', textTransform: 'uppercase' }}>
              🔗 Clue {pd.round} of {pd.totalRounds}
            </div>
            <div className="party-card" style={{ padding: '1rem', textAlign: 'center' }}>
              <div style={{ fontSize: '2.2rem', overflowWrap: 'anywhere' }}>{r.emojis}</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--party-text-muted)', fontWeight: 800, textTransform: 'uppercase', marginTop: '0.35rem' }}>{r.authorName}’s phrase was</div>
              <div style={{ fontSize: '1.2rem', fontWeight: 900, marginTop: '0.2rem' }}>&ldquo;{r.phrase}&rdquo;</div>
            </div>
            <div style={{ textAlign: 'center', fontWeight: 900, fontSize: '1.3rem', color: pd.myPoints ? 'var(--party-green)' : 'var(--party-text-muted)' }}>
              {pd.isAuthor ? (pd.myPoints ? `+${pd.myPoints}: ${r.cracked} cracked your clue` : 'Nobody cracked your clue') : `+${pd.myPoints || 0}`}
            </div>
            {r.guesses.map((g: any) => (
              <div key={g.playerId} className="party-card" style={{ padding: '0.6rem 0.85rem', display: 'flex', justifyContent: 'space-between', gap: '0.5rem', alignItems: 'baseline' }}>
                <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}><strong>{g.name}</strong> <span style={{ color: 'var(--party-text-muted)' }}>&ldquo;{g.guess}&rdquo;</span></span>
                <span style={{ fontWeight: 900, whiteSpace: 'nowrap', color: g.exact ? 'var(--party-green)' : 'var(--party-yellow)' }}>{g.exact ? '🎯 ' : ''}+{g.points}</span>
              </div>
            ))}
          </div>
        );
      })()}
    </>
  );
}
