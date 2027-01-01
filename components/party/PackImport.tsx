'use client';

import { useMemo, useState } from 'react';
import GenerateReply from '@/components/ai/GenerateReply';
import Modal from '@/components/ui/Modal';
import { GAME_INFO, gameLabel } from '@/lib/party/catalog';
import { buildPackPrompt, checkPackImport, clampPackCount, IMPORT_SPECS, PACK_COUNT, PACK_KEYS, parsePackImport } from '@/lib/party/import-prompt';
import type { PromptLists } from '@/lib/party/prompts';

/** The party admin's "Fill the whole pack": one prompt for every game, and one reply pasted back. */
export default function PackImport({ packName, theme: startTheme, lists, onAdd, onClose }: {
  packName: string;
  /** What the theme box starts with. */
  theme: string;
  /** What the pack holds now, so the AI doesn't repeat it. */
  lists: PromptLists;
  onAdd: (found: Partial<PromptLists>) => void;
  onClose: () => void;
}) {
  const [theme, setTheme] = useState(startTheme);
  const [count, setCount] = useState(PACK_COUNT.default);
  const [text, setText] = useState('');
  const [copied, setCopied] = useState('');
  const prompt = useMemo(() => buildPackPrompt({ theme, count, lists }), [theme, count, lists]);
  const found = useMemo(() => parsePackImport(text), [text]);
  const total = PACK_KEYS.reduce((n, k) => n + (found[k]?.length ?? 0), 0);
  const missing = PACK_KEYS.filter((k) => !found[k]);

  const copy = async () => {
    try { await navigator.clipboard.writeText(prompt); setCopied('Copied. Paste it into your AI app, then paste its whole reply below.'); }
    catch { setCopied('Open "See the prompt" and copy it from there.'); }
  };

  return (
    <Modal label={`Fill the ${packName} pack`} onClose={onClose} backdrop={{ className: 'admin-modal-overlay' }} panel={{ className: 'admin-modal' }}>
      <div className="admin-modal-header">
        <h2 className="admin-modal-title">✨ Fill the whole pack: {packName}</h2>
        <button className="admin-modal-close" aria-label="Close" onClick={onClose}>✕</button>
      </div>
      <div className="admin-modal-body">
        <p className="mb-4 text-sm text-muted">One prompt covers all {PACK_KEYS.length} games. Paste the AI’s whole reply back and each game gets its own part.</p>
        <div className="admin-ai-box">
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'flex-end' }}>
            <label style={{ flex: '1 1 14rem', display: 'grid', gap: '0.25rem', fontSize: '0.8rem' }}>Theme (optional)
              <input className="party-input" value={theme} maxLength={120} onChange={(e) => setTheme(e.target.value)} placeholder="90s movies, office party, family friendly…" />
            </label>
            <label style={{ flex: '0 0 7rem', display: 'grid', gap: '0.25rem', fontSize: '0.8rem' }}>For each game
              <input className="party-input" type="number" min={PACK_COUNT.min} max={PACK_COUNT.max} value={count}
                onChange={(e) => setCount(Number(e.target.value))} onBlur={() => setCount(clampPackCount(count))} />
            </label>
            <button type="button" className="party-btn party-btn-outline party-btn-inline" style={{ padding: '0.55rem 0.9rem' }} onClick={copy}>📋 Copy prompt</button>
          </div>
          {copied && <p role="status" style={{ margin: '0.5rem 0 0', fontSize: '0.8rem', color: 'var(--party-text-muted)' }}>{copied}</p>}
          <details style={{ marginTop: '0.5rem', fontSize: '0.8rem' }}>
            <summary style={{ cursor: 'pointer', color: 'var(--party-text-muted)' }}>See the prompt</summary>
            <textarea readOnly aria-label="The prompt" className="admin-textarea" style={{ minHeight: '8rem', marginTop: '0.5rem' }} value={prompt} onFocus={(e) => e.currentTarget.select()} />
          </details>
          <GenerateReply task="party" prompt={prompt} onReply={setText} check={checkPackImport} />
        </div>

        <textarea className="admin-textarea" aria-label="The AI’s reply" value={text} onChange={(e) => setText(e.target.value)} placeholder="Paste the AI’s whole reply here…" />
        {text.trim() && (total ? (
          <div role="status" style={{ marginTop: '0.75rem', fontSize: '0.9rem' }}>
            <p style={{ margin: 0, fontWeight: 800, color: 'var(--party-green)' }}>Ready to add {total} entries to {PACK_KEYS.length - missing.length} games.</p>
            <ul className="admin-pack-found">
              {PACK_KEYS.map((k) => (
                <li key={k} className={found[k] ? undefined : 'none'}>{gameLabel(GAME_INFO[IMPORT_SPECS[k].gameType])} <b>{found[k]?.length ?? 0}</b></li>
              ))}
            </ul>
            {missing.length > 0 && <p style={{ margin: '0.5rem 0 0', color: 'var(--party-yellow)' }}>Nothing came back for {missing.length === 1 ? 'one game' : `${missing.length} games`}. If the reply was cut off, ask the AI to continue and paste the rest underneath.</p>}
          </div>
        ) : <p role="status" style={{ margin: '0.5rem 0 0', fontSize: '0.85rem', fontWeight: 700, color: 'var(--party-red)' }}>{checkPackImport(text)}</p>)}
      </div>
      <div className="admin-modal-footer">
        <button className="party-btn party-btn-outline" style={{ width: 'auto' }} onClick={onClose}>Cancel</button>
        <button className="party-btn party-btn-primary" style={{ width: 'auto' }} disabled={!total} onClick={() => onAdd(found)}>Add to the pack</button>
      </div>
    </Modal>
  );
}
