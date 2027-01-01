'use client';
import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import type { BluffFact, PromptLists, PromptsData, SpyfallLocation, TriviaQuestion, WavelengthSpectrum } from '@/lib/party/prompts';
import { buildImportPrompt, checkImport, clampCount, describeExisting, IMPORT_COUNT, parseImport } from '@/lib/party/import-prompt';
import GenerateReply from '@/components/ai/GenerateReply';
import PackImport from '@/components/party/PackImport';
import { useSitePopup } from '@/components/SitePopup';
import Modal from '@/components/ui/Modal';
import { useToast } from '@/components/ui/toast';

type GameKey = keyof PromptLists;
type TextKey = 'quipClash' | 'theFaker' | 'bracketBattles' | 'herdMentality' | 'emojiTelephone' | 'clueCrewWords';
const TEXT_KEYS: TextKey[] = ['quipClash', 'theFaker', 'bracketBattles', 'herdMentality', 'emojiTelephone', 'clueCrewWords'];

// prompts.ts reads the disk, so the client keeps its own empty template.
const EMPTY_LISTS: PromptLists = {
  quipClash: [], theFaker: [], triviaQuestions: [], bracketBattles: [],
  spyfallLocations: [], herdMentality: [], wavelengthSpectrums: [], bluffFacts: [], emojiTelephone: [], clueCrewWords: [],
};
const ALL_KEYS = Object.keys(EMPTY_LISTS) as GameKey[];

const LabelMap: Record<GameKey, string> = {
  quipClash: '⚡ Quip Clash', theFaker: '🕵️ The Faker', bracketBattles: '🏆 Bracket Battles', triviaQuestions: '💀 Trivia Death',
  herdMentality: '🦆 Flock Together', emojiTelephone: '🔗 Emoji Telephone', spyfallLocations: '🕵️‍♀️ Out of Place locations',
  wavelengthSpectrums: '🎚️ Mind Meter Scales', bluffFacts: '🤥 Bluff Clash Facts', clueCrewWords: '🧩 Clue Crew Words',
};
const ColorMap: Record<GameKey, string> = {
  quipClash: 'yellow', theFaker: 'red', bracketBattles: 'cyan', triviaQuestions: 'purple',
  herdMentality: 'pink', emojiTelephone: 'green', spyfallLocations: 'red', wavelengthSpectrums: 'cyan', bluffFacts: 'yellow', clueCrewWords: 'cyan',
};

// Comma lists (roles, house lies) are edited as one string. Splitting on ", "
// and joining with ", " round-trips what's typed; the server trims on save.
const splitList = (text: string) => text.split(/,\s?/);
const joinList = (items: string[]) => items.join(', ');
const NEW_PACK = 'New Pack';
const matches = (filter: string, ...texts: string[]) => !filter || texts.some(t => t.toLowerCase().includes(filter.toLowerCase()));

export default function AdminPage() {
  const router = useRouter();
  const [prompts, setPrompts] = useState<PromptsData>({ ...EMPTY_LISTS, packs: [] });
  // 'classic' edits the top-level lists; any other id edits that themed pack.
  const [activePack, setActivePack] = useState('classic');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [unauthorized, setUnauthorized] = useState(false);
  const toast = useToast();
  const { confirm, popup } = useSitePopup();

  // Bulk Import state
  const [showImport, setShowImport] = useState<GameKey | null>(null);
  const [importText, setImportText] = useState('');
  const [importMode, setImportMode] = useState<'merge'|'replace'>('merge');
  // "Write them with AI": what they're about and how many.
  const [aiTheme, setAiTheme] = useState('');
  const [aiCount, setAiCount] = useState(IMPORT_COUNT.default);
  const [copied, setCopied] = useState('');
  const [fillPack, setFillPack] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [filter, setFilter] = useState('');

  const pack = activePack === 'classic' ? null : prompts.packs?.find(p => p.id === activePack) || null;
  const lists: PromptLists = pack || prompts;

  // Every edit goes through here so the page knows there is something to save.
  const edit = (updater: (l: PromptLists) => PromptLists) => {
    setPrompts(p => activePack === 'classic'
      ? { ...p, ...updater(p) }
      : { ...p, packs: (p.packs || []).map(pk => pk.id === activePack ? { ...pk, ...updater(pk) } : pk) });
    setDirty(true);
  };
  const editPackMeta = (patch: { name?: string; emoji?: string }) => {
    setPrompts(p => ({ ...p, packs: (p.packs || []).map(pk => pk.id === activePack ? { ...pk, ...patch } : pk) }));
    setDirty(true);
  };
  const addPack = () => {
    const id = `pack-${Date.now().toString(36)}`;
    setPrompts(p => ({ ...p, packs: [...(p.packs || []), { id, name: NEW_PACK, emoji: '🎲', ...EMPTY_LISTS }] }));
    setActivePack(id);
    setDirty(true);
  };
  const deletePack = () => {
    if (!pack) return;
    const at = (prompts.packs || []).findIndex(pk => pk.id === pack.id);
    setPrompts(p => ({ ...p, packs: (p.packs || []).filter(pk => pk.id !== pack.id) }));
    setActivePack('classic');
    setDirty(true);
    const putBack = () => {
      setPrompts(p => (p.packs?.some(pk => pk.id === pack.id) ? p : { ...p, packs: [...(p.packs || []).slice(0, at), pack, ...(p.packs || []).slice(at)] }));
      setActivePack(pack.id);
      setDirty(true);
    };
    toast.show(`Deleted the “${pack.name}” pack. Save All makes it stick.`, { action: { label: 'Undo', run: putBack } });
  };
  const totalEntries = (d: PromptsData) => [d, ...(d.packs || [])]
    .reduce((n, l) => n + ALL_KEYS.reduce((m, k) => m + (l[k]?.length || 0), 0), 0);
  const updateTrivia = (i: number, patch: Partial<TriviaQuestion>) =>
    edit(p => ({ ...p, triviaQuestions: p.triviaQuestions.map((q, j) => j === i ? { ...q, ...patch } : q) }));
  const updateLocation = (i: number, patch: Partial<SpyfallLocation>) =>
    edit(p => ({ ...p, spyfallLocations: p.spyfallLocations.map((l, j) => j === i ? { ...l, ...patch } : l) }));
  const updateSpectrum = (i: number, patch: Partial<WavelengthSpectrum>) =>
    edit(p => ({ ...p, wavelengthSpectrums: p.wavelengthSpectrums.map((sp, j) => j === i ? { ...sp, ...patch } : sp) }));
  const updateFact = (i: number, patch: Partial<BluffFact>) =>
    edit(p => ({ ...p, bluffFacts: p.bluffFacts.map((f, j) => j === i ? { ...f, ...patch } : f) }));
  const removeAt = (k: GameKey, i: number) => edit(p => ({ ...p, [k]: (p[k] as unknown[]).filter((_, j) => j !== i) }));
  const append = (k: GameKey, item: unknown) => { setFilter(''); edit(p => ({ ...p, [k]: [...(p[k] as unknown[]), item] })); };

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  useEffect(() => {
    fetch('/api/party/admin-check').then(r => r.json()).then(d => {
      if (!d.isAdmin) setUnauthorized(true);
      else {
        fetch('/api/party/prompts').then(res => res.json()).then(data => { setPrompts({ ...EMPTY_LISTS, ...data }); setLoading(false); });
      }
    }).catch(() => setUnauthorized(true));
  }, []);

  const handleSave = async () => {
    setSaving(true);
    try {
      const res = await fetch('/api/party/prompts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(prompts) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Save failed');
      // The server trims, de-duplicates and drops blank or incomplete entries.
      const before = totalEntries(prompts);
      const after = totalEntries(data.prompts);
      setPrompts(data.prompts);
      // Pack ids can be normalized on save; fall back to Classic if ours changed.
      if (!data.prompts.packs?.some((pk: { id: string }) => pk.id === activePack)) setActivePack('classic');
      setDirty(false);
      toast.show(before > after ? `✅ Saved — removed ${before - after} blank, duplicate or unusable entr${before - after === 1 ? 'y' : 'ies'}` : '✅ All changes saved!');
    } catch (err) {
      toast.show(`⚠️ ${err instanceof Error ? err.message : 'Save failed'}`);
    } finally {
      setSaving(false);
    }
  };

  const leave = async () => {
    if (!dirty || await confirm({ title: 'Leave without saving?', message: 'Your changes since the last save are lost.', confirmLabel: 'Leave', cancelLabel: 'Stay', danger: true })) router.push('/party');
  };

  // A pack's name is usually its theme, once it has one.
  const packTheme = pack && pack.name !== NEW_PACK ? pack.name : '';
  const addPackLists = (found: Partial<PromptLists>) => {
    const added = ALL_KEYS.reduce((n, k) => n + (found[k]?.length ?? 0), 0);
    edit(p => ({ ...p, ...Object.fromEntries(ALL_KEYS.filter(k => found[k]).map(k => [k, [...(p[k] as unknown[]), ...(found[k] as unknown[])]])) }));
    setFillPack(false);
    setFilter('');
    toast.show(`📦 Added ${added} entries to “${pack?.name || 'Classic'}”. Remember to save.`);
  };

  const openImport = (k: GameKey) => {
    setShowImport(k);
    setAiTheme(packTheme);
    setCopied('');
  };

  const handleImport = () => {
    if (!showImport) return;
    const items = parseImport(showImport, importText) as unknown[];
    edit(p => ({ ...p, [showImport]: importMode === 'merge' ? [...(p[showImport] as unknown[]), ...items] : items }));
    setShowImport(null);
    setImportText('');
    toast.show(`📦 Added ${items.length} entr${items.length === 1 ? 'y' : 'ies'}. Remember to save.`);
  };

  const aiPrompt = showImport ? buildImportPrompt(showImport, {
    theme: aiTheme, count: aiCount, existing: importMode === 'merge' ? describeExisting(showImport, lists) : [],
  }) : '';
  const copyPrompt = async () => {
    try { await navigator.clipboard.writeText(aiPrompt); setCopied('Copied. Paste it into your AI app, then paste its reply below.'); }
    catch { setCopied('Open "See the prompt" and copy it from there.'); }
  };
  const readyCount = showImport ? parseImport(showImport, importText).length : 0;

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      if (ev.target?.result && typeof ev.target.result === 'string') {
        setImportText(ev.target.result);
      }
    };
    reader.readAsText(file);
  };

  if (unauthorized) return (
    <div className="party-root" style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--party-bg)' }}>
      <div className="party-card text-center">
        <h2 className="text-red font-black text-3xl mb-4">Unauthorized</h2>
        <p className="mb-4">You need admin privileges to manage prompts.</p>
        <button onClick={() => router.push('/party')} className="party-btn party-btn-outline">Return to Party</button>
      </div>
    </div>
  );

  if (loading) return <div className="party-root" style={{ minHeight: '100vh', background: 'var(--party-bg)' }} />;

  const example = (text: string) => <code style={{ color: 'var(--party-purple-lt)' }}>{text}</code>;
  const IMPORT_FORMAT: Partial<Record<GameKey, React.ReactNode>> = {
    triviaQuestions: <>Format: <code>Question | Choice A | Choice B | Choice C | Choice D | CorrectIndex(0-3) | Category (optional)</code><br/>One question per line. Example:<br/>{example('What is 2+2? | 3 | 4 | 5 | 6 | 1')}</>,
    spyfallLocations: <>Format: <code>Emoji | Location | role, role, role</code> (emoji optional). One location per line. Example:<br/>{example('🚒 | Fire Station | Fire Chief, Rookie, Dalmatian, Dispatcher')}</>,
    wavelengthSpectrums: <>Format: <code>Left end | Right end</code>. One scale per line. Example:<br/>{example('Underrated | Overrated')}</>,
    bluffFacts: <>Format: <code>Fact with _____ | Truth | House lie | House lie | …</code> (house lies optional, up to 5). Example:<br/>{example('A group of crows is called a _____. | murder | party | flock | crew')}</>,
  };

  return (
    <div className="party-root" style={{ minHeight: '100vh', background: 'var(--party-bg)', position: 'relative' }}>
      {popup}

      {fillPack && <PackImport packName={pack?.name || 'Classic'} theme={packTheme} lists={lists} onAdd={addPackLists} onClose={() => setFillPack(false)} />}

      {/* IMPORT MODAL */}
      {showImport && (
        <Modal label={`Bulk import: ${LabelMap[showImport]}`} onClose={() => setShowImport(null)} backdrop={{ className: 'admin-modal-overlay' }} panel={{ className: 'admin-modal' }}>
            <div className="admin-modal-header">
              <h2 className="admin-modal-title">Bulk Import - {LabelMap[showImport]}</h2>
              <button className="admin-modal-close" aria-label="Close" onClick={() => setShowImport(null)}>✕</button>
            </div>
            <div className="admin-modal-body">
              <div className="mb-4 text-sm text-muted">{IMPORT_FORMAT[showImport] || 'Format: One prompt per line.'}</div>

              <div className="admin-ai-box">
                <div style={{ fontWeight: 800, marginBottom: '0.5rem' }}>✨ Write them with AI</div>
                <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'flex-end' }}>
                  <label style={{ flex: '1 1 14rem', display: 'grid', gap: '0.25rem', fontSize: '0.8rem' }}>Theme (optional)
                    <input className="party-input" value={aiTheme} maxLength={120} onChange={e => setAiTheme(e.target.value)} placeholder="90s movies, office party, family friendly…" />
                  </label>
                  <label style={{ flex: '0 0 6rem', display: 'grid', gap: '0.25rem', fontSize: '0.8rem' }}>How many
                    <input className="party-input" type="number" min={IMPORT_COUNT.min} max={IMPORT_COUNT.max} value={aiCount}
                      onChange={e => setAiCount(Number(e.target.value))} onBlur={() => setAiCount(clampCount(aiCount))} />
                  </label>
                  <button type="button" className="party-btn party-btn-outline party-btn-inline" style={{ padding: '0.55rem 0.9rem' }} onClick={copyPrompt}>📋 Copy prompt</button>
                </div>
                {copied && <p role="status" style={{ margin: '0.5rem 0 0', fontSize: '0.8rem', color: 'var(--party-text-muted)' }}>{copied}</p>}
                <details style={{ marginTop: '0.5rem', fontSize: '0.8rem' }}>
                  <summary style={{ cursor: 'pointer', color: 'var(--party-text-muted)' }}>See the prompt</summary>
                  <textarea readOnly className="admin-textarea" style={{ minHeight: '8rem', marginTop: '0.5rem' }} value={aiPrompt} onFocus={e => e.currentTarget.select()} />
                </details>
                <GenerateReply task="party" prompt={aiPrompt} onReply={setImportText} check={text => checkImport(showImport, text)} />
              </div>
              
              <label className="admin-file-label">
                <div>📁 Click to upload a .txt or .csv file</div>
                <input type="file" accept=".txt,.csv" style={{ display: 'none' }} onChange={handleFileUpload} />
              </label>
              <div className="text-center text-muted mb-4 text-sm font-bold">OR PASTE TEXT</div>
              
              <textarea className="admin-textarea" value={importText} onChange={e => setImportText(e.target.value)} placeholder="Paste prompts (or the AI's reply) here..." />
              {importText.trim() && <p role="status" style={{ margin: '0.5rem 0 0', fontSize: '0.85rem', fontWeight: 700, color: readyCount ? 'var(--party-green)' : 'var(--party-red)' }}>
                {readyCount ? `Ready to add ${readyCount} entr${readyCount === 1 ? 'y' : 'ies'}.` : 'No lines in the format above yet.'}
              </p>}
              
              <div style={{ display: 'flex', gap: '1rem', marginTop: '1rem' }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', cursor: 'pointer' }}>
                  <input type="radio" checked={importMode === 'merge'} onChange={() => setImportMode('merge')} />
                  <strong>Merge</strong> (Append to existing)
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', cursor: 'pointer' }}>
                  <input type="radio" checked={importMode === 'replace'} onChange={() => setImportMode('replace')} />
                  <strong className="text-red">Replace</strong> (Overwrite existing)
                </label>
              </div>
            </div>
            <div className="admin-modal-footer">
              <button className="party-btn party-btn-outline" style={{width:'auto'}} onClick={() => setShowImport(null)}>Cancel</button>
              <button className="party-btn party-btn-primary" style={{width:'auto'}} disabled={!readyCount} onClick={handleImport}>Import</button>
            </div>
        </Modal>
      )}

      <div className="admin-page party-content">
        <div className="admin-header">
          <div className="admin-header-left">
            <h1>🎛 Prompt Manager</h1>
            <p>Add, edit, or remove prompts and tasks for your games.{dirty && <strong style={{ color: 'var(--party-yellow)' }}> • Unsaved changes</strong>}</p>
          </div>
          <div className="admin-header-actions">
            <button onClick={() => void leave()} className="party-btn party-btn-outline party-btn-inline">← Back to Party</button>
            <button onClick={handleSave} disabled={saving} className="party-btn party-btn-green party-btn-inline">{saving ? '⏳ Saving...' : '💾 Save All'}</button>
          </div>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', alignItems: 'center', marginBottom: '1rem' }}>
          <span style={{ fontWeight: 800, color: 'var(--party-text-muted)' }}>Pack:</span>
          {[{ id: 'classic', name: 'Classic', emoji: '🎉' }, ...(prompts.packs || [])].map(pk => (
            <button key={pk.id} onClick={() => { setActivePack(pk.id); setFilter(''); }} aria-pressed={activePack === pk.id}
              className={activePack === pk.id ? 'party-btn party-btn-primary party-btn-inline' : 'party-btn party-btn-outline party-btn-inline'}
              style={{ padding: '0.4rem 0.9rem', fontSize: '0.85rem' }}>
              {pk.emoji} {pk.name}
            </button>
          ))}
          <button onClick={addPack} className="party-btn party-btn-outline party-btn-inline" style={{ padding: '0.4rem 0.9rem', fontSize: '0.85rem' }}>+ New pack</button>
        </div>
        {pack && (
          <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', marginBottom: '1rem', flexWrap: 'wrap' }}>
            <input className="party-input" style={{ width: '4.5rem', textAlign: 'center' }} value={pack.emoji} maxLength={8} aria-label="Pack emoji" onChange={e => editPackMeta({ emoji: e.target.value })} />
            <input className="party-input" style={{ flex: 1, minWidth: 180 }} value={pack.name} maxLength={40} aria-label="Pack name" onChange={e => editPackMeta({ name: e.target.value })} />
            <button onClick={deletePack} className="party-btn party-btn-outline party-btn-inline" style={{ color: 'var(--party-red)', borderColor: 'var(--party-red)' }}>Delete pack</button>
          </div>
        )}

        <button onClick={() => setFillPack(true)} className="party-btn party-btn-outline party-btn-inline" style={{ padding: '0.55rem 1rem', marginBottom: '1rem' }}>✨ Fill the whole pack with AI</button>

        <input type="search" value={filter} onChange={e => setFilter(e.target.value)} placeholder="🔍 Filter prompts and questions…" className="party-input"
          style={{ width: '100%', marginBottom: '1.5rem' }} />

        <div className="admin-columns" style={{ gridTemplateColumns: '1fr' }}>
          {/* QUIP CLASH & FAKER & BRACKET BATTLES */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 280px), 1fr))', gap: '1.5rem' }}>
            {TEXT_KEYS.map(k => (
              <div key={k} className={`admin-section ${ColorMap[k]}`}>
                <div className="admin-section-header">
                  <div className="admin-section-header-left"><span className="admin-section-title">{LabelMap[k]}</span></div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                    <span className="admin-section-count">{lists[k].length}</span>
                    <button onClick={() => openImport(k)} className="party-btn party-btn-outline" style={{ padding: '0.3rem 0.6rem', fontSize: '0.7rem' }}>📋 Import</button>
                  </div>
                </div>
                <div className="admin-prompt-list">
                  {lists[k].map((p, i) => matches(filter, p) && (
                    <div key={i} className="admin-prompt-row">
                      <span className="admin-prompt-index">{i + 1}</span>
                      <input type="text" value={p} onChange={e => edit(p => ({ ...p, [k]: p[k].map((x, j) => j === i ? e.target.value : x) }))} className="admin-prompt-input" />
                      <button className="admin-delete-btn" aria-label="Delete prompt" onClick={() => edit(p => ({ ...p, [k]: p[k].filter((_, j) => j !== i) }))}>✕</button>
                    </div>
                  ))}
                </div>
                <div className="admin-section-footer">
                  <button className="admin-add-btn" onClick={() => { setFilter(''); edit(p => ({ ...p, [k]: [...p[k], ''] })); }}>+ Add Prompt</button>
                </div>
              </div>
            ))}
          </div>

          {/* TRIVIA DEATH */}
          <div className={`admin-section ${ColorMap.triviaQuestions}`} style={{ marginTop: '1.5rem' }}>
            <div className="admin-section-header">
              <div className="admin-section-header-left"><span className="admin-section-title">{LabelMap.triviaQuestions}</span></div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                <span className="admin-section-count">{lists.triviaQuestions.length}</span>
                <button onClick={() => openImport('triviaQuestions')} className="party-btn party-btn-outline" style={{ padding: '0.3rem 0.6rem', fontSize: '0.7rem' }}>📋 Import</button>
              </div>
            </div>
            <div className="admin-prompt-list" style={{ maxHeight: '80vh' }}>
              {lists.triviaQuestions.map((q, i) => matches(filter, q.question, ...q.choices, q.category || '') && (
                <div key={i} className="admin-prompt-row" style={{ display: 'flex', flexDirection: 'column', padding: '1rem', gap: '0.5rem', background: 'rgba(0,0,0,0.4)', alignItems: 'stretch' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div style={{ fontWeight: 800 }}>Question {i+1}</div>
                    <button className="admin-delete-btn" onClick={() => edit(p => ({ ...p, triviaQuestions: p.triviaQuestions.filter((_, j) => j !== i) }))}>✕ Delete</button>
                  </div>
                  <input type="text" value={q.question} onChange={e => updateTrivia(i, { question: e.target.value })} className="player-input" style={{ background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)', padding: '0.5rem', width: '100%' }} placeholder="Question?" />
                  <input type="text" value={q.category || ''} onChange={e => updateTrivia(i, { category: e.target.value })} className="player-input" style={{ background: 'transparent', border: '1px solid rgba(255,255,255,0.1)', padding: '0.25rem 0.5rem', fontSize: '0.8rem', width: '100%' }} placeholder="Category (optional)" />
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem' }}>
                    {[0,1,2,3].map(cIdx => (
                      <div key={cIdx} style={{ display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
                        <input type="radio" checked={q.answer === cIdx} aria-label={`Choice ${['A','B','C','D'][cIdx]} is correct`} onChange={() => updateTrivia(i, { answer: cIdx })} />
                        <input type="text" value={q.choices[cIdx]} onChange={e => updateTrivia(i, { choices: q.choices.map((c, j) => j === cIdx ? e.target.value : c) as TriviaQuestion['choices'] })} className="player-input" style={{ background: 'transparent', border: '1px solid rgba(255,255,255,0.1)', padding: '0.25rem 0.5rem', fontSize: '0.85rem' }} placeholder={`Choice ${['A','B','C','D'][cIdx]}`} />
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
            <div className="admin-section-footer">
              <button className="admin-add-btn" onClick={() => { setFilter(''); edit(p => ({ ...p, triviaQuestions: [...p.triviaQuestions, { question: '', choices: ['','','',''], answer: 0 }] })); }}>+ Add Trivia Question</button>
            </div>
          </div>

          {/* SPYFALL LOCATIONS */}
          <AdminSection k="spyfallLocations" count={lists.spyfallLocations.length} onImport={() => openImport('spyfallLocations')}
            hint="Each game draws up to 16. Every location needs at least one role; roles repeat when players outnumber them."
            addLabel="+ Add Location" onAdd={() => append('spyfallLocations', { emoji: '', name: '', roles: [] })}>
            {lists.spyfallLocations.map((loc, i) => matches(filter, loc.name, ...loc.roles) && (
              <div key={i} className="admin-prompt-row" style={{ flexWrap: 'wrap', padding: '0.5rem 0.5rem 0.5rem 0.75rem' }}>
                <span className="admin-prompt-index">{i + 1}</span>
                <input type="text" value={loc.emoji} maxLength={8} onChange={e => updateLocation(i, { emoji: e.target.value })} className="admin-prompt-input" style={{ flex: '0 0 3rem', textAlign: 'center' }} aria-label="Location emoji" placeholder="📍" />
                <input type="text" value={loc.name} maxLength={40} onChange={e => updateLocation(i, { name: e.target.value })} className="admin-prompt-input" style={{ flex: '1 1 10rem', fontWeight: 700 }} aria-label="Location name" placeholder="Location" />
                <input type="text" value={joinList(loc.roles)} onChange={e => updateLocation(i, { roles: splitList(e.target.value) })} className="admin-prompt-input" style={{ flex: '3 1 16rem' }} aria-label="Roles, comma separated" placeholder="Roles, comma separated" />
                <button className="admin-delete-btn" aria-label="Delete location" onClick={() => removeAt('spyfallLocations', i)}>✕</button>
              </div>
            ))}
          </AdminSection>

          {/* WAVELENGTH SPECTRUMS */}
          <AdminSection k="wavelengthSpectrums" count={lists.wavelengthSpectrums.length} onImport={() => openImport('wavelengthSpectrums')}
            addLabel="+ Add Scale" onAdd={() => append('wavelengthSpectrums', { left: '', right: '' })}>
            {lists.wavelengthSpectrums.map((sp, i) => matches(filter, sp.left, sp.right) && (
              <div key={i} className="admin-prompt-row">
                <span className="admin-prompt-index">{i + 1}</span>
                <input type="text" value={sp.left} maxLength={40} onChange={e => updateSpectrum(i, { left: e.target.value })} className="admin-prompt-input" aria-label="Left end" placeholder="Left end" />
                <span aria-hidden style={{ color: 'var(--party-text-muted)', fontWeight: 800 }}>↔</span>
                <input type="text" value={sp.right} maxLength={40} onChange={e => updateSpectrum(i, { right: e.target.value })} className="admin-prompt-input" style={{ textAlign: 'right' }} aria-label="Right end" placeholder="Right end" />
                <button className="admin-delete-btn" aria-label="Delete scale" onClick={() => removeAt('wavelengthSpectrums', i)}>✕</button>
              </div>
            ))}
          </AdminSection>

          {/* BLUFF CLASH FACTS */}
          <AdminSection k="bluffFacts" count={lists.bluffFacts.length} onImport={() => openImport('bluffFacts')}
            hint={'Write the fact with "_____" where the answer goes. House lies fill the ballot when few players bluff.'}
            addLabel="+ Add Fact" onAdd={() => append('bluffFacts', { prompt: '', truth: '', decoys: [] })}>
            {lists.bluffFacts.map((f, i) => matches(filter, f.prompt, f.truth, ...f.decoys) && (
              <div key={i} className="admin-prompt-row" style={{ flexDirection: 'column', alignItems: 'stretch', padding: '0.75rem', gap: '0.4rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <span className="admin-prompt-index">{i + 1}</span>
                  <input type="text" value={f.prompt} onChange={e => updateFact(i, { prompt: e.target.value })} className="admin-prompt-input" style={{ fontWeight: 700 }} aria-label="Fact" placeholder="Fact with _____ for the answer" />
                  <button className="admin-delete-btn" aria-label="Delete fact" onClick={() => removeAt('bluffFacts', i)}>✕</button>
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', paddingLeft: '2rem' }}>
                  <input type="text" value={f.truth} maxLength={80} onChange={e => updateFact(i, { truth: e.target.value })} className="admin-prompt-input" style={{ flex: '1 1 10rem', color: 'var(--party-green)' }} aria-label="The truth" placeholder="✅ The truth" />
                  <input type="text" value={joinList(f.decoys)} onChange={e => updateFact(i, { decoys: splitList(e.target.value) })} className="admin-prompt-input" style={{ flex: '2 1 14rem' }} aria-label="House lies, comma separated" placeholder="🏠 House lies, comma separated" />
                </div>
              </div>
            ))}
          </AdminSection>
        </div>
      </div>

      <div style={{ position: 'sticky', bottom: 0, padding: '1rem', background: 'var(--party-bg)', borderTop: '1px solid var(--party-border)', display: 'flex', justifyContent: 'center', zIndex: 10 }}>
        <button onClick={handleSave} disabled={saving} className="party-btn party-btn-green party-btn-inline" style={{ width: '100%', maxWidth: '400px', padding: '1rem', fontSize: '1.2rem', boxShadow: '0 8px 32px rgba(34,197,94,0.4), 0 6px 0 rgba(22,101,52,0.8)' }}>
          {saving ? '⏳ Saving...' : '💾 Save All Changes'}
        </button>
      </div>
    </div>
  );
}

/** A titled, scrollable admin list with a count, an Import button and an Add button. */
function AdminSection({ k, count, onImport, onAdd, addLabel, hint, children }: {
  k: GameKey; count: number; onImport: () => void; onAdd: () => void; addLabel: string; hint?: string; children: React.ReactNode;
}) {
  return (
    <div className={`admin-section ${ColorMap[k]}`} style={{ marginTop: '1.5rem' }}>
      <div className="admin-section-header">
        <div className="admin-section-header-left"><span className="admin-section-title">{LabelMap[k]}</span></div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
          <span className="admin-section-count">{count}</span>
          <button onClick={onImport} className="party-btn party-btn-outline" style={{ padding: '0.3rem 0.6rem', fontSize: '0.7rem' }}>📋 Import</button>
        </div>
      </div>
      {hint && <p style={{ margin: 0, padding: '0.75rem 1.5rem 0', fontSize: '0.8rem', color: 'var(--party-text-muted)' }}>{hint}</p>}
      <div className="admin-prompt-list">{children}</div>
      <div className="admin-section-footer">
        <button className="admin-add-btn" onClick={onAdd}>{addLabel}</button>
      </div>
    </div>
  );
}
