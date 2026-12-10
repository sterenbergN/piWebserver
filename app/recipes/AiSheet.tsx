'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import GenerateReply from '@/components/ai/GenerateReply';
import { addDays, daysBetween, isDateKey, localToday, weekStart, type DateKey } from '@/lib/habits/dates';
import {
  AI_EDIT_PRESETS,
  AiReplyError,
  buildEditRecipePrompt,
  buildRecipePrompt,
  buildWeekPrompt,
  categoryLabel,
  parseAiEditReply,
  parseAiReply,
  planRangeDates,
  recentMeals,
  type AiReply,
  type PlanRange,
} from '@/lib/recipes/ai';
import { aiDraftKey, readAiDraft, type AiDraft } from '@/lib/recipes/ai-draft';
import { currentWeek, DAY_NAMES, dayInfo, newKitchenId, weekLabel } from '@/lib/recipes/kitchen';
import { buildSchedule, extractIngredients, resolveRecipes, type Recipe } from '@/lib/recipes/recipes';
import { formatMinutes } from './shared';
import type { Kitchen } from './useKitchen';

const monthDay = (key: DateKey) => new Date(`${key}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

function Stepper({ label, unit, value, min, max, onChange }: { label: string; unit: [string, string]; value: number; min: number; max: number; onChange: (n: number) => void }) {
  return (
    <div className="rc-stepper" role="group" aria-label={label}>
      <button type="button" aria-label={`Fewer ${unit[1]}`} disabled={value <= min} onClick={() => onChange(Math.max(min, value - 1))}>
        −
      </button>
      <span>
        {value} {value === 1 ? unit[0] : unit[1]}
      </span>
      <button type="button" aria-label={`More ${unit[1]}`} disabled={value >= max} onClick={() => onChange(Math.min(max, value + 1))}>
        +
      </button>
    </div>
  );
}

/** Copy a prompt into any AI, paste back what it wrote, check it over, and it's in the recipe box and on the week. */
export default function AiSheet({
  mode: initialMode,
  recipes,
  kitchen,
  week: initialWeek,
  initialRecipe,
  canEditRecipe,
  editableIds,
  onClose,
  onSaved,
  onCheckOne,
  onEditDraft,
}: {
  mode: 'recipes' | 'edit' | 'week';
  /** As stored, not resolved. */
  recipes: Recipe[];
  kitchen: Kitchen;
  week: DateKey;
  initialRecipe?: Recipe;
  canEditRecipe?: boolean;
  editableIds?: string[];
  onClose: () => void;
  onSaved: (saved: Recipe[], message: string) => void;
  /** One recipe and no plan: open it in the editor to read over. */
  onCheckOne: (recipe: Recipe) => void;
  onEditDraft?: (recipe: Recipe, replaceOriginal: boolean) => void;
}) {
  const [mode, setMode] = useState<'recipes' | 'edit' | 'week'>(initialMode);
  const [selectedEditId, setSelectedEditId] = useState(() => initialRecipe?.id ?? recipes[0]?.id ?? '');
  const [ask, setAsk] = useState('');
  const [count, setCount] = useState(1);
  const [meals, setMeals] = useState(5);
  const [prep, setPrep] = useState(0);
  const [servings, setServings] = useState(() => initialRecipe?.servings ?? 4);
  const [usePantry, setUsePantry] = useState(true);
  const [useMine, setUseMine] = useState(true);
  const [includeNotes, setIncludeNotes] = useState(true);
  const [useEquipment, setUseEquipment] = useState(true);
  const [avoidRecent, setAvoidRecent] = useState(true);
  const defaultStart = () => {
    const now = currentWeek();
    if (initialWeek > now) return initialWeek;
    // Late in the week (Fri–Sun), start from today so planning covers the next 7 days across weeks.
    return daysBetween(now, localToday()) >= 4 ? localToday() : now;
  };
  const [startDate, setStartDate] = useState<DateKey>(defaultStart);

  const today = localToday();
  const thisWeek = currentWeek(today);
  const nextWeek = addDays(thisWeek, 7);
  const planRange: PlanRange = useMemo(() => ({ start: startDate, days: 7 }), [startDate]);
  const rangeLabel = useMemo(
    () => (weekStart(startDate) === startDate ? weekLabel(startDate) : `${monthDay(startDate)} – ${monthDay(addDays(startDate, 6))}`),
    [startDate],
  );

  const [copied, setCopied] = useState<'idle' | 'copied' | 'failed'>('idle');
  const [showPrompt, setShowPrompt] = useState(false);
  const promptBox = useRef<HTMLTextAreaElement>(null);

  const [replyText, setReplyText] = useState('');
  const [reply, setReply] = useState<AiReply | null>(null);
  const [editResult, setEditResult] = useState<{ recipe: Recipe; summary: string[]; notes: string[] } | null>(null);
  const [skipped, setSkipped] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  // What you set up for recipes or a week is kept on this device, so closing the sheet part way
  // and opening it again carries on (it used to start from scratch). Loaded after the first render.
  const draftMode = mode === 'edit' ? null : mode;
  /** The mode whose draft has been read in: saving waits for it, so the defaults never overwrite a draft. */
  const [draftLoaded, setDraftLoaded] = useState<'recipes' | 'week' | null>(null);
  const [restored, setRestored] = useState(false);
  useEffect(() => {
    if (!draftMode) return;
    let draft: AiDraft | null = null;
    try {
      draft = readAiDraft(localStorage.getItem(aiDraftKey(draftMode)));
    } catch {}
    if (draft) {
      setAsk(draft.ask);
      setCount(draft.count);
      setMeals(draft.meals);
      setPrep(draft.prep);
      setServings(draft.servings);
      setUsePantry(draft.usePantry);
      setUseMine(draft.useMine);
      setAvoidRecent(draft.avoidRecent);
      if (draftMode === 'week' && draft.startDate) setStartDate(draft.startDate);
      setReplyText(draft.replyText);
    }
    setRestored(Boolean(draft));
    setDraftLoaded(draftMode);
  }, [draftMode]);
  useEffect(() => {
    if (!draftMode || draftLoaded !== draftMode) return;
    const chosenStart = draftMode === 'week' && startDate !== defaultStart() ? { startDate } : {};
    const draft: AiDraft = { ask, count, meals, prep, servings, usePantry, useMine, avoidRecent, replyText, ...chosenStart, savedAt: localToday() };
    // Nothing changed from how the sheet opens: nothing to keep.
    const blank = !ask.trim() && !replyText.trim() && count === 1 && meals === 5 && prep === 0 && servings === 4 && usePantry && useMine && avoidRecent && !('startDate' in chosenStart);
    try {
      if (blank) localStorage.removeItem(aiDraftKey(draftMode));
      else localStorage.setItem(aiDraftKey(draftMode), JSON.stringify(draft));
    } catch {}
  }, [draftMode, draftLoaded, ask, count, meals, prep, servings, usePantry, useMine, avoidRecent, replyText, startDate]);
  const forgetDraft = () => {
    if (!draftMode) return;
    try {
      localStorage.removeItem(aiDraftKey(draftMode));
    } catch {}
  };
  const startOver = () => {
    setAsk('');
    setCount(1);
    setMeals(5);
    setPrep(0);
    setServings(4);
    setUsePantry(true);
    setUseMine(true);
    setAvoidRecent(true);
    setStartDate(defaultStart());
    setReplyText('');
    setCopied('idle');
    setError('');
    setRestored(false);
  };

  const selectedRecipe = useMemo(
    () => recipes.find((r) => r.id === selectedEditId) ?? initialRecipe ?? recipes[0] ?? null,
    [recipes, selectedEditId, initialRecipe],
  );

  const canOverwrite = Boolean(
    selectedRecipe &&
      ((selectedRecipe.id === initialRecipe?.id && canEditRecipe) || editableIds?.includes(selectedRecipe.id)),
  );

  const prompt = useMemo(() => {
    if (mode === 'edit') {
      if (!selectedRecipe) return '';
      return buildEditRecipePrompt(
        selectedRecipe,
        { ask, servings, includeNotes, usePantry, useEquipment },
        kitchen.state,
        recipes,
      );
    }
    const options = { ask, servings, usePantry, useMine };
    return mode === 'recipes'
      ? buildRecipePrompt({ ...options, count }, kitchen.state, recipes)
      : buildWeekPrompt(
          { ...options, meals, prep, weekLabel: rangeLabel, range: planRange, recent: avoidRecent ? recentMeals(kitchen.state, recipes, startDate) : [] },
          kitchen.state,
          recipes,
        );
  }, [mode, selectedRecipe, ask, servings, includeNotes, usePantry, useEquipment, useMine, avoidRecent, count, meals, prep, rangeLabel, planRange, startDate, kitchen.state, recipes]);
  const recent = useMemo(() => (mode === 'week' ? recentMeals(kitchen.state, recipes, startDate) : []), [mode, kitchen.state, recipes, startDate]);

  const changeStartDate = (next: DateKey) => {
    if (!isDateKey(next)) return;
    setStartDate(next);
    setCopied('idle');
    if (reply) {
      const slots = planRangeDates({ start: next, days: 7 });
      const nextWeekStart = weekStart(next);
      setReply((prev) =>
        prev
          ? {
              ...prev,
              plan: prev.plan.map((p) => {
                if (p.day === null) return { ...p, week: nextWeekStart };
                const slot = slots.find((s) => s.day === p.day);
                return slot ? { ...p, week: slot.week, date: slot.date } : { ...p, week: nextWeekStart, date: undefined };
              }),
            }
          : prev,
      );
    }
  };

  const switchMode = (next: 'recipes' | 'edit' | 'week') => {
    setMode(next);
    setReply(null);
    setEditResult(null);
    setError('');
    setCopied('idle');
  };

  const applyPreset = (presetPrompt: string) => {
    setAsk((prev) => {
      const trimmed = prev.trim();
      if (!trimmed) return presetPrompt;
      if (trimmed.includes(presetPrompt)) return trimmed;
      return `${trimmed} ${presetPrompt}`;
    });
    setCopied('idle');
  };

  const copy = async () => {
    if (!prompt) return;
    try {
      await navigator.clipboard.writeText(prompt);
      setCopied('copied');
    } catch {
      // Some phones refuse the clipboard: show it, selected, to copy by hand.
      setShowPrompt(true);
      setCopied('failed');
      window.setTimeout(() => {
        promptBox.current?.focus();
        promptBox.current?.select();
      }, 0);
    }
  };

  /** Why a reply can't be used, or null when it can. Reads it without acting on it. */
  const replyProblem = (text: string): string | null => {
    try {
      if (mode === 'edit') {
        if (!selectedRecipe) return 'Choose a recipe to edit first.';
        parseAiEditReply(text, selectedRecipe, recipes);
      } else {
        parseAiReply(text, recipes, servings, mode === 'week' ? planRange : undefined);
      }
      return null;
    } catch (err) {
      return err instanceof AiReplyError ? err.message : 'I couldn’t read that. Ask the AI to send it again as one JSON code block.';
    }
  };

  const read = (text: string = replyText) => {
    setError('');
    try {
      if (mode === 'edit') {
        if (!selectedRecipe) {
          setError('Choose a recipe to edit first.');
          return;
        }
        setEditResult(parseAiEditReply(text, selectedRecipe, recipes));
        return;
      }
      const parsed = parseAiReply(text, recipes, servings, mode === 'week' ? planRange : undefined);
      const singleToCheck =
        parsed.recipes.length === 1 &&
        !parsed.plan.length &&
        !parsed.notes.length &&
        !parsed.recipes[0].sections.some((s) => s.sub);
      if (singleToCheck) onCheckOne(parsed.recipes[0]);
      else setReply(parsed);
    } catch (err) {
      setError(err instanceof AiReplyError ? err.message : 'I couldn’t read that. Ask the AI to send it again as one JSON code block.');
    }
  };

  // How each new recipe comes out, linked parts included, so the check-over is honest.
  const previews = useMemo(() => {
    if (!reply) return [];
    const all = resolveRecipes([...recipes, ...reply.recipes]);
    return reply.recipes.map((recipe) => {
      const full = all.find((r) => r.id === recipe.id) ?? recipe;
      return { recipe, ingredients: extractIngredients(full).length, minutes: buildSchedule(full).totalMinutes };
    });
  }, [reply, recipes]);

  const editPreview = useMemo(() => {
    if (!editResult) return null;
    const all = resolveRecipes([...recipes.filter((r) => r.id !== editResult.recipe.id), editResult.recipe]);
    const full = all.find((r) => r.id === editResult.recipe.id) ?? editResult.recipe;
    return {
      ingredients: extractIngredients(full).length,
      minutes: buildSchedule(full).totalMinutes,
    };
  }, [editResult, recipes]);

  const save = async () => {
    if (!reply) return;
    setSaving(true);
    setError('');
    const saved: Recipe[] = [];
    try {
      for (const recipe of reply.recipes.filter((r) => !skipped.includes(r.id))) {
        const res = await fetch('/api/recipes', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ type: 'save', recipe }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data?.recipe) throw new Error(data?.message || `Couldn’t save ${recipe.title}.`);
        saved.push(data.recipe);
      }
      const planned = reply.plan.filter((p) => !skipped.includes(p.recipeId));
      for (const entry of planned) kitchen.addToPlan(entry.week ?? weekStart(startDate), entry.recipeId, entry.servings, entry.day);
      const parts = [
        saved.length ? `${saved.length} ${saved.length === 1 ? 'recipe' : 'recipes'} added` : '',
        planned.length ? `${planned.length} ${planned.length === 1 ? 'meal' : 'meals'} planned` : '',
      ].filter(Boolean);
      forgetDraft();
      onSaved(saved, parts.join(', ') || 'Nothing to add');
    } catch (err) {
      // Whatever got saved stays saved; saving again only sends the rest.
      if (saved.length) {
        setReply({ ...reply, recipes: reply.recipes.filter((r) => !saved.some((s) => s.id === r.id)) });
        onSaved(saved, '');
      }
      setError(err instanceof Error ? err.message : 'Network error. Try again.');
    } finally {
      setSaving(false);
    }
  };

  const saveEdit = async (asVariation: boolean) => {
    if (!editResult || !selectedRecipe || saving) return;
    setSaving(true);
    setError('');
    try {
      const sameTitle = editResult.recipe.title.trim().toLowerCase() === selectedRecipe.title.trim().toLowerCase();
      const payloadRecipe: Recipe = asVariation
        ? {
            ...editResult.recipe,
            id: newKitchenId(),
            title: sameTitle ? `${editResult.recipe.title} (AI Edit)` : editResult.recipe.title,
            private: true,
            rating: undefined,
            timesCooked: 0,
            lastCookedAt: undefined,
            cookLog: undefined,
          }
        : {
            ...editResult.recipe,
            id: selectedRecipe.id,
            private: selectedRecipe.private,
          };

      const res = await fetch('/api/recipes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'save', recipe: payloadRecipe }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.recipe) throw new Error(data?.message || `Couldn’t save ${payloadRecipe.title}.`);
      onSaved([data.recipe], asVariation ? `Saved variation "${data.recipe.title}"` : `Updated "${data.recipe.title}"`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Network error. Try again.');
    } finally {
      setSaving(false);
    }
  };

  const dayName = (day: number | null) => (day === null ? 'Meal prep' : dayInfo(weekStart(startDate), day).name);

  return (
    <div className="rc-sheet-backdrop" onClick={onClose}>
      <div className="rc-sheet rc-ai-sheet" role="dialog" aria-modal="true" aria-label="Use your AI" onClick={(e) => e.stopPropagation()}>
        <div className="rc-sheet-head">
          <h2>
            {reply || editResult
              ? 'Check it over'
              : mode === 'week'
                ? 'Plan a week with your AI'
                : mode === 'edit'
                  ? 'Edit a recipe with your AI'
                  : 'Write recipes with your AI'}
          </h2>
          <button type="button" className="rc-icon-btn" onClick={onClose} aria-label="Close">
            ×
          </button>
        </div>

        <div className="rc-ai-body">
          {error && <p className="rc-sheet-error" role="alert">{error}</p>}

          {editResult && selectedRecipe ? (
            <>
              <div className="rc-ai-week">
                <h3 className="rc-ai-head">Updated recipe</h3>
                <button type="button" className="rc-link-small" onClick={() => setEditResult(null)}>
                  ‹ Edit prompt or reply
                </button>
              </div>
              <p className="rc-row-title">{editResult.recipe.title}</p>
              {editPreview && (
                <p className="rc-meta">
                  {categoryLabel(editResult.recipe)} · {formatMinutes(editPreview.minutes)} · {editPreview.ingredients} ingredients · serves {editResult.recipe.servings}
                </p>
              )}
              {editResult.summary.length > 0 && (
                <>
                  <h3 className="rc-ai-head">What changed</h3>
                  <ul className="rc-ai-summary-list">
                    {editResult.summary.map((line, i) => (
                      <li key={i}>{line}</li>
                    ))}
                  </ul>
                </>
              )}
              {editResult.notes.length > 0 && (
                <ul className="rc-ai-notes">
                  {editResult.notes.map((note, i) => (
                    <li key={i}>{note}</li>
                  ))}
                </ul>
              )}
              {!canOverwrite && (
                <p className="rc-meta">
                  This is a built-in or read-only recipe, so save your changes as a new variation or open it in the editor.
                </p>
              )}
            </>
          ) : reply ? (
            <>
              {reply.notes.length > 0 && (
                <ul className="rc-ai-notes">
                  {reply.notes.map((note, i) => (
                    <li key={i}>{note}</li>
                  ))}
                </ul>
              )}
              {previews.length > 0 && (
                <>
                  <h3 className="rc-ai-head">New recipes</h3>
                  <ul className="rc-ai-list">
                    {previews.map(({ recipe, ingredients, minutes }) => {
                      const off = skipped.includes(recipe.id);
                      return (
                        <li key={recipe.id}>
                          <label className="rc-toggle">
                            <input type="checkbox" checked={!off} onChange={() => setSkipped((prev) => (off ? prev.filter((id) => id !== recipe.id) : [...prev, recipe.id]))} />
                            <span>
                              {recipe.title}
                              <small>
                                {categoryLabel(recipe)} · {formatMinutes(minutes)} · {ingredients} ingredients · serves {recipe.servings}
                              </small>
                            </span>
                          </label>
                        </li>
                      );
                    })}
                  </ul>
                  <p className="rc-meta">They’re saved as private, so only people signed in can see them. AI recipes can be wrong about times and temperatures, so read each one before you cook it.</p>
                </>
              )}
              {reply.plan.length > 0 && (
                <>
                  <div className="rc-ai-week">
                    <h3 className="rc-ai-head">{rangeLabel}</h3>
                    <div className="rc-chips rc-chips-wrap" role="group" aria-label="Target dates">
                      {startDate !== today && (
                        <button type="button" className="rc-link-small" onClick={() => changeStartDate(today)}>
                          Use next 7 days
                        </button>
                      )}
                      {startDate !== thisWeek && (
                        <button type="button" className="rc-link-small" onClick={() => changeStartDate(thisWeek)}>
                          Use this week
                        </button>
                      )}
                      {startDate !== nextWeek && (
                        <button type="button" className="rc-link-small" onClick={() => changeStartDate(nextWeek)}>
                          Use next week
                        </button>
                      )}
                    </div>
                  </div>
                  <ul className="rc-ai-plan">
                    {reply.plan.filter((p) => !skipped.includes(p.recipeId)).map((p, i) => (
                      <li key={i}>
                        <strong>{p.date ? `${DAY_NAMES[p.day!]} ${monthDay(p.date)}` : dayName(p.day)}</strong> {p.title} <small>· {p.servings}</small>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </>
          ) : (
            <>
              <div className="rc-seg rc-seg-wide" role="group" aria-label="What to ask for">
                <button type="button" className={mode === 'recipes' ? 'is-active' : ''} aria-pressed={mode === 'recipes'} onClick={() => switchMode('recipes')}>
                  Recipes
                </button>
                {recipes.length > 0 && (
                  <button type="button" className={mode === 'edit' ? 'is-active' : ''} aria-pressed={mode === 'edit'} onClick={() => switchMode('edit')}>
                    Edit recipe
                  </button>
                )}
                <button type="button" className={mode === 'week' ? 'is-active' : ''} aria-pressed={mode === 'week'} onClick={() => switchMode('week')}>
                  A week’s meals
                </button>
              </div>

              {restored && draftMode && (
                <p className="rc-meta rc-ai-restored">
                  Picked up where you left off.{' '}
                  <button type="button" className="rc-link-small" onClick={startOver}>
                    Start over
                  </button>
                </p>
              )}

              {mode === 'edit' && (
                <>
                  <label className="rc-field">
                    Recipe to edit
                    <select
                      className="rc-input"
                      value={selectedRecipe?.id ?? ''}
                      onChange={(e) => {
                        const next = recipes.find((r) => r.id === e.target.value);
                        setSelectedEditId(e.target.value);
                        if (next) setServings(next.servings);
                        setCopied('idle');
                      }}
                    >
                      {recipes.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.title}
                        </option>
                      ))}
                    </select>
                  </label>
                  <div className="rc-field">
                    Quick presets
                    <div className="rc-ai-presets">
                      {AI_EDIT_PRESETS.map((preset) => (
                        <button key={preset.id} type="button" className="rc-chip" onClick={() => applyPreset(preset.prompt)}>
                          {preset.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </>
              )}

              <label className="rc-field">
                {mode === 'edit' ? 'How should the AI change it?' : 'What are you after?'}
                <textarea
                  className="rc-input"
                  rows={2}
                  placeholder={
                    mode === 'week'
                      ? 'High protein, no mushrooms, quick on Tuesday and Thursday'
                      : mode === 'edit'
                        ? 'Apply my cook notes, swap butter for olive oil, and boost protein'
                        : 'A Greek beef bowl with homemade tzatziki'
                  }
                  value={ask}
                  onChange={(e) => setAsk(e.target.value)}
                />
              </label>

              {mode === 'week' && (
                <div className="rc-field">
                  <div className="rc-ai-week">
                    <h3 className="rc-ai-head">{rangeLabel}</h3>
                    <input
                      type="date"
                      className="rc-input"
                      aria-label="Start date"
                      value={startDate}
                      onChange={(e) => changeStartDate(e.target.value)}
                      style={{ width: 'auto', height: '32px', padding: '0.2rem 0.5rem', fontSize: '0.85rem' }}
                    />
                  </div>
                  <div className="rc-chips rc-chips-wrap" role="group" aria-label="Date range">
                    <button
                      type="button"
                      className={`rc-chip${startDate === today ? ' is-active' : ''}`}
                      aria-pressed={startDate === today}
                      onClick={() => changeStartDate(today)}
                    >
                      Next 7 days
                    </button>
                    <button
                      type="button"
                      className={`rc-chip${startDate === thisWeek ? ' is-active' : ''}`}
                      aria-pressed={startDate === thisWeek}
                      onClick={() => changeStartDate(thisWeek)}
                    >
                      This week
                    </button>
                    <button
                      type="button"
                      className={`rc-chip${startDate === nextWeek ? ' is-active' : ''}`}
                      aria-pressed={startDate === nextWeek}
                      onClick={() => changeStartDate(nextWeek)}
                    >
                      Next week
                    </button>
                  </div>
                </div>
              )}

              <div className="rc-ai-steppers">
                {mode === 'recipes' && (
                  <Stepper label="How many recipes" unit={['recipe', 'recipes']} value={count} min={1} max={10} onChange={setCount} />
                )}
                {mode === 'week' && (
                  <>
                    <Stepper label="How many meals" unit={['meal', 'meals']} value={meals} min={1} max={21} onChange={setMeals} />
                    <Stepper label="How many of them are meal prep" unit={['meal prep', 'meal prep']} value={prep} min={0} max={Math.min(5, meals)} onChange={setPrep} />
                  </>
                )}
                <Stepper label="Servings" unit={['serving', 'servings']} value={servings} min={1} max={48} onChange={setServings} />
              </div>

              {mode === 'edit' && (
                <>
                  <label className="rc-toggle">
                    <input type="checkbox" checked={includeNotes} onChange={(e) => setIncludeNotes(e.target.checked)} />
                    <span>
                      Fold in cook notes &amp; log
                      <small>
                        {selectedRecipe?.notes?.trim() || selectedRecipe?.cookLog?.some((e) => e.note?.trim())
                          ? 'Sends your pinned notes and past cook feedback'
                          : 'No notes on this recipe yet'}
                      </small>
                    </span>
                  </label>
                  <label className="rc-toggle">
                    <input type="checkbox" checked={useEquipment} onChange={(e) => setUseEquipment(e.target.checked)} />
                    <span>
                      Use only my kitchen gear
                      <small>
                        {kitchen.state.equipment.length
                          ? `${kitchen.state.equipment.length} ${kitchen.state.equipment.length === 1 ? 'tool' : 'tools'} selected`
                          : 'No kitchen gear selected yet'}
                      </small>
                    </span>
                  </label>
                </>
              )}

              <label className="rc-toggle">
                <input type="checkbox" checked={usePantry} onChange={(e) => setUsePantry(e.target.checked)} />
                <span>
                  Tell it what’s in my pantry
                  <small>
                    {kitchen.state.have.length
                      ? `${kitchen.state.have.length} ${kitchen.state.have.length === 1 ? 'thing' : 'things'}, so it can use ${kitchen.state.have.length === 1 ? 'it' : 'them'} up`
                      : 'Nothing marked yet'}
                  </small>
                </span>
              </label>

              {mode !== 'edit' && (
                <label className="rc-toggle">
                  <input type="checkbox" checked={useMine} onChange={(e) => setUseMine(e.target.checked)} />
                  <span>
                    Tell it the recipes I have
                    <small>{mode === 'week' ? 'So it mixes them in instead of rewriting them' : 'So it doesn’t write them again'}</small>
                  </span>
                </label>
              )}

              {mode === 'week' && (
                <label className="rc-toggle">
                  <input type="checkbox" checked={avoidRecent} onChange={(e) => setAvoidRecent(e.target.checked)} />
                  <span>
                    No repeats from the last 2 weeks
                    <small>
                      {recent.length
                        ? `${recent.length} ${recent.length === 1 ? 'meal' : 'meals'} before ${monthDay(startDate)}, so it plans something else`
                        : 'Nothing planned or cooked in the 2 weeks before'}
                    </small>
                  </span>
                </label>
              )}

              <section className={`rc-ai-step${copied === 'copied' ? ' is-done' : ''}`}>
                <h3>
                  <span className="rc-ai-num">{copied === 'copied' ? '✓' : 1}</span> Copy this into your AI
                </h3>
                <div className="rc-ai-actions">
                  <button type="button" className={`btn ${copied === 'copied' ? 'btn-secondary' : 'btn-primary'}`} disabled={!prompt} onClick={copy}>
                    {copied === 'copied' ? 'Copied' : 'Copy prompt'}
                  </button>
                  <button type="button" className="rc-text-btn" aria-expanded={showPrompt} onClick={() => setShowPrompt((v) => !v)}>
                    {showPrompt ? 'Hide the prompt' : 'Read the prompt'}
                  </button>
                </div>
                {copied === 'failed' && <p className="rc-sheet-error">Couldn’t reach the clipboard. It’s selected below, so copy it from there.</p>}
                {showPrompt && <textarea ref={promptBox} className="rc-input rc-ai-prompt" readOnly rows={7} value={prompt} aria-label="The prompt to copy" />}
              </section>

              <section className="rc-ai-step">
                <h3>
                  <span className="rc-ai-num">2</span> Paste what it wrote
                </h3>
                <GenerateReply
                  task={mode === 'week' ? 'meal-plan' : 'recipes'}
                  prompt={prompt}
                  disabled={!prompt}
                  check={replyProblem}
                  onReply={(text) => {
                    setReplyText(text);
                    setError('');
                    // A good reply goes straight to the same check-over a pasted one gets.
                    if (!replyProblem(text)) read(text);
                  }}
                />
                <textarea
                  className="rc-input"
                  rows={replyText ? 6 : 3}
                  placeholder="Paste the whole reply here"
                  aria-label="The AI’s reply"
                  value={replyText}
                  onChange={(e) => {
                    setReplyText(e.target.value);
                    setError('');
                  }}
                />
              </section>
            </>
          )}
        </div>

        <div className={`rc-sheet-actions${editResult ? ' rc-sheet-actions-3' : ''}`}>
          {editResult ? (
            <>
              {canOverwrite && (
                <button type="button" className="btn btn-primary" disabled={saving} onClick={() => saveEdit(false)}>
                  {saving ? 'Saving…' : 'Save to recipe'}
                </button>
              )}
              <button
                type="button"
                className="btn btn-secondary"
                disabled={saving}
                onClick={() => (onEditDraft ? onEditDraft(editResult.recipe, canOverwrite) : onCheckOne(editResult.recipe))}
              >
                Review in editor
              </button>
              <button type="button" className={canOverwrite ? 'btn btn-secondary' : 'btn btn-primary'} disabled={saving} onClick={() => saveEdit(true)}>
                {saving ? 'Saving…' : 'Save as variation'}
              </button>
            </>
          ) : reply ? (
            <>
              <button type="button" className="btn btn-secondary" disabled={saving} onClick={() => setReply(null)}>
                Back
              </button>
              <button type="button" className="btn btn-primary" disabled={saving} onClick={save}>
                {saving ? 'Saving…' : reply.plan.length ? 'Add to my week' : 'Save recipes'}
              </button>
            </>
          ) : (
            <>
              <button type="button" className="btn btn-secondary" onClick={onClose}>
                Cancel
              </button>
              <button type="button" className="btn btn-primary" disabled={!replyText.trim()} onClick={() => read()}>
                Read the reply
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
