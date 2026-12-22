'use client';

import dynamic from 'next/dynamic';
import { useCallback, useEffect, useState } from 'react';
import { dayLabel, fmt, foodApi, logChange } from '@/lib/food/client';
import type { CookedOffer as Offer } from '@/lib/food/cooked';
import { MEAL_LABELS } from '@/lib/food/types';
import type { DateKey } from '@/lib/habits/dates';
import { servingsText } from './recipe-client';
import './cooked-offer.css';

const RecipeSheet = dynamic(() => import('./CookedRecipeSheet'), { ssr: false });

const servingsLabel = (n: number) => `${servingsText(n)} ${n <= 1 ? 'serving' : 'servings'}`;

/**
 * Just cooked it: log a serving to the food log in one tap, or open the recipe
 * with a likely share. Shows nothing to anyone who doesn't keep the food log.
 * `plan` is the planned meal's id (or the cook's own), so it's only logged once.
 */
export default function CookedOffer({ recipeId, plan, date, servings, onDismiss }: { recipeId: string; plan: string; date: DateKey; servings: number; onDismiss?: () => void }) {
  const [offer, setOffer] = useState<Offer | null>(null);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    const query = new URLSearchParams({ recipe: recipeId, plan, date, servings: String(servings) });
    const res = await foodApi<{ offer: Offer | null }>(`/api/food/cooked?${query}`);
    setOffer(res.offer);
  }, [recipeId, plan, date, servings]);
  // Signed out, offline, a recipe only on this device: there's just nothing to offer.
  useEffect(() => { load().catch(() => {}); }, [load]);

  if (!offer) return null;
  const { recipe, meal, logged } = offer;

  const change = async (action: Record<string, unknown>) => {
    setBusy(true);
    setError('');
    try {
      await logChange(action);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Couldn’t save that.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="food-offer" role="status">
      {logged ? (
        <>
          <span>✓ {servingsLabel(logged.servings)} of {recipe.title} in your food log ({dayLabel(logged.date).toLowerCase()}, {MEAL_LABELS[logged.meal].toLowerCase()})</span>
          <button type="button" disabled={busy} onClick={() => void change({ type: 'remove', date: logged.date, ids: [logged.id] })}>Undo</button>
        </>
      ) : (
        <>
          <span>Log {recipe.title} to your food?</span>
          {recipe.kcal !== undefined && (
            <button type="button" className="food-offer-main" disabled={busy}
              onClick={() => void change({ type: 'recipe', date, meal, recipeId, servings: 1, use: 'recipe', lines: [], plan })}>
              {busy ? 'Saving…' : `1 serving · ${fmt(recipe.kcal)} kcal`}
            </button>
          )}
          <button type="button" disabled={busy} onClick={() => setOpen(true)}>{recipe.kcal === undefined ? 'Log it…' : 'Other amount…'}</button>
          <button type="button" className="food-offer-close" aria-label="Don’t log it" onClick={() => { setOffer(null); onDismiss?.(); }}>×</button>
        </>
      )}
      {error && <span className="is-error" role="alert">{error}</span>}
      {open && (
        <RecipeSheet date={date} meal={meal} start={{ recipe, servings: offer.share, plan }}
          onChanged={() => { load().catch(() => {}); }} onDone={() => {}} onClose={() => setOpen(false)} />
      )}
    </div>
  );
}
