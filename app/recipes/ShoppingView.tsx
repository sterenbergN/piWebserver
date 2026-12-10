'use client';

import { useEffect, useMemo, useState } from 'react';
import { addDays, localToday, type DateKey } from '@/lib/habits/dates';
import {
  buildGroceryRunChorePayload,
  buildShoppingList,
  currentWeek,
  findOpenGroceryRunChore,
  gotKeysFor,
  isPantryFood,
  restockKey,
  shoppingPlan,
  shoppingSections,
  weekLabel,
  type PutAwayItem,
  type ShoppingItem,
} from '@/lib/recipes/kitchen';
import { canonicalIngredientKey, formatBomAmount, parseIngredientLine, type Recipe, type UnitMode } from '@/lib/recipes/recipes';
import { ChoreSyncNotice, fetchHouseholdChores, saveHouseholdChore, stockLabel, type ChoreSyncStatus } from './shared';
import type { Kitchen } from './useKitchen';

const AHEAD_KEY = 'recipes:list-ahead';

/** Plan items are checked off per week, so buying beef this week doesn't tick next week's. */
const gotKey = (week: DateKey, key: string) => `${week}|${key}`;

function sharedAcross(item: ShoppingItem) {
  if (item.sources.length <= 1) return item.sources[0] || '';
  return `${item.sources.length} recipes`;
}

/** The list as a notepad: by aisle, without what you already have. */
export default function ShoppingView({
  recipes,
  kitchen,
  week,
  unitMode,
  onWeek,
  onShowWeek,
  onShowPantry,
  onConfirm,
  onFlash,
}: {
  recipes: Recipe[];
  kitchen: Kitchen;
  week: DateKey;
  unitMode: UnitMode;
  onWeek: (week: DateKey) => void;
  onShowWeek: () => void;
  onShowPantry: () => void;
  onConfirm: (message: string) => Promise<boolean>;
  onFlash: (message: string) => void;
}) {
  const { state, household } = kitchen;
  const [newItem, setNewItem] = useState('');
  const [choreStatus, setChoreStatus] = useState<ChoreSyncStatus>({ kind: 'idle' });
  useEffect(() => {
    setChoreStatus({ kind: 'idle' });
  }, [week]);
  /** Who else put something on the list. */
  const addedBy = (id?: string) => (id && id !== household?.me ? household?.members.find((m) => m.id === id)?.name : undefined);
  // Whether the list reaches into next week's first days; "Just this week" turns it off on this device.
  const [ahead, setAhead] = useState(true);
  useEffect(() => {
    setAhead(localStorage.getItem(AHEAD_KEY) !== 'off');
  }, []);
  const toggleAhead = () => {
    const next = !ahead;
    setAhead(next);
    try {
      localStorage.setItem(AHEAD_KEY, next ? 'on' : 'off');
    } catch {}
  };
  const list = useMemo(() => buildShoppingList(recipes, state, week, undefined, { ahead }), [recipes, state, week, ahead]);
  /** What the list would reach to if it could: shown so "Just this week" can be undone. */
  const reach = useMemo(() => shoppingPlan(state, week).spills, [state, week]);

  const got = useMemo(() => new Set(state.got), [state.got]);
  // What you typed in is filed into the same aisles as the recipes' ingredients.
  const sections = useMemo(() => shoppingSections(list.groups, state.listItems), [list.groups, state.listItems]);
  const leftItems = useMemo(() => {
    const out: Array<{ label: string; section: string }> = [];
    for (const section of sections) {
      for (const item of section.items) {
        if (got.has(gotKey(week, item.key))) continue;
        const amount = formatBomAmount(item, 1, unitMode);
        out.push({ label: amount ? `${amount} ${item.name}` : item.name, section: section.aisle });
      }
      for (const item of section.extras) {
        if (!got.has(item.id)) out.push({ label: item.text, section: section.aisle });
      }
    }
    for (const item of list.restock) {
      if (got.has(restockKey(item.key))) continue;
      out.push({ label: item.name, section: 'Restock' });
    }
    return out;
  }, [sections, list.restock, got, week, unitMode]);

  const sendToChores = async () => {
    if (!leftItems.length || choreStatus.kind === 'syncing') return;
    setChoreStatus({ kind: 'syncing' });
    const today = localToday();
    const loaded = await fetchHouseholdChores(today);
    if (!loaded.ok) {
      setChoreStatus(loaded.signedOut ? { kind: 'signed-out' } : { kind: 'error', message: loaded.message });
      return;
    }
    const payload = buildGroceryRunChorePayload(leftItems, today);
    const existing = findOpenGroceryRunChore(loaded.chores, today);
    const action = existing
      ? {
          type: 'save' as const,
          chore: { ...payload.chore, id: existing.id, color: existing.color, assignee: existing.assignee },
        }
      : payload;
    const saved = await saveHouseholdChore(action, today);
    if (!saved.ok) {
      setChoreStatus(saved.signedOut ? { kind: 'signed-out' } : { kind: 'error', message: saved.message });
      return;
    }
    setChoreStatus({ kind: 'synced', message: '✓ Synced to Chores' });
  };
  const planCount = list.planCount;
  // The list also covers next week's meals in the next 7 days (see shoppingPlan).
  const dateLabel = (key: DateKey) => new Date(`${key}T12:00:00`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
  const through = list.spills ? dateLabel(list.spills.through) : '';
  const oneOffs = state.listRecipes.flatMap((r) => {
    const recipe = recipes.find((x) => x.id === r.recipeId);
    return recipe ? [{ recipe, servings: r.servings }] : [];
  });

  const total = list.need.length + list.restock.length + state.listItems.length;
  const done =
    list.need.filter((i) => got.has(gotKey(week, i.key))).length +
    list.restock.filter((i) => got.has(restockKey(i.key))).length +
    state.listItems.filter((i) => got.has(i.id)).length;

  // Home from the store: everything ticked comes off the list; food goes on the shelf, non-food stays out of the pantry.
  const putAway = () => {
    const bought = list.need.filter((i) => got.has(gotKey(week, i.key)));
    const restocked = list.restock.filter((i) => got.has(restockKey(i.key)));
    const typed = state.listItems.filter((i) => got.has(i.id));
    const typedFood = typed.flatMap((i) => {
      const { key, name, amount } = parseIngredientLine(i.text);
      return key && isPantryFood(i.text) && isPantryFood(name) ? [{ key, name, amount }] : [];
    });
    const items: PutAwayItem[] = [
      ...bought.map(({ key, name, usQty, usUnit, metricQty, metricUnit }) => ({ key, name, amount: { usQty, usUnit, metricQty, metricUnit } })),
      ...restocked.map(({ key, name }) => ({ key, name })),
      ...typedFood,
    ];
    kitchen.putAway(items, [...bought.flatMap((i) => gotKeysFor(list, week, i.key)), ...restocked.map((i) => restockKey(i.key))], typed.map((i) => i.id));
    const cleared = typed.length - typedFood.length;
    onFlash(
      items.length
        ? `Put away ${items.length} ${items.length === 1 ? 'thing' : 'things'}${cleared ? `, cleared ${cleared}` : ''}`
        : `Cleared ${cleared} ${cleared === 1 ? 'thing' : 'things'} from the list`,
    );
  };

  const listText = () => {
    const lines: string[] = [`Shopping list (${weekLabel(week)})`];
    for (const section of sections) {
      const left = section.items.filter((i) => !got.has(gotKey(week, i.key)));
      const extras = section.extras.filter((i) => !got.has(i.id));
      if (!left.length && !extras.length) continue;
      lines.push('', section.aisle);
      for (const item of left) {
        const amount = formatBomAmount(item, 1, unitMode);
        lines.push(`- [ ] ${amount ? `${amount} ` : ''}${item.name}`);
      }
      for (const item of extras) lines.push(`- [ ] ${item.text}`);
    }
    const restock = list.restock.filter((i) => !got.has(restockKey(i.key)));
    if (restock.length) {
      lines.push('', 'Restock');
      for (const item of restock) lines.push(`- [ ] ${item.name}`);
    }
    return lines.join('\n');
  };

  const shareOrCopy = async () => {
    const text = listText();
    try {
      if (typeof navigator.share === 'function' && window.matchMedia('(pointer: coarse)').matches) {
        await navigator.share({ title: 'Shopping list', text });
        return;
      }
      await navigator.clipboard.writeText(text);
      onFlash('Copied the list');
    } catch (error) {
      if ((error as Error)?.name !== 'AbortError') onFlash('Couldn’t copy the list');
    }
  };

  const addItem = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newItem.trim()) return;
    kitchen.addListItem(newItem);
    setNewItem('');
  };

  return (
    <>
      <div className="rc-week-nav rc-week-head">
        <button type="button" className="rc-icon-btn" aria-label="Previous week" onClick={() => onWeek(addDays(week, -7))}>
          ‹
        </button>
        <div>
          <strong>{weekLabel(week)}</strong>
          {week !== currentWeek() && (
            <button type="button" className="rc-link-small" onClick={() => onWeek(currentWeek())}>
              Back to this week
            </button>
          )}
        </div>
        <button type="button" className="rc-icon-btn" aria-label="Next week" onClick={() => onWeek(addDays(week, 7))}>
          ›
        </button>
      </div>

      <div className="rc-notepad">
        <div className="rc-notepad-binding" aria-hidden="true" />
        <div className="rc-notepad-head">
          <h2>Shopping list</h2>
          <span className="rc-meta">{total ? `${done} of ${total}` : ''}</span>
        </div>
        <div className="rc-notepad-sources">
          {planCount > 0 && (
            <button type="button" className="rc-source-chip" onClick={onShowWeek}>
              {through ? `Plan through ${through}` : 'Week’s plan'} · {planCount} {planCount === 1 ? 'meal' : 'meals'}
            </button>
          )}
          {reach && (
            <button type="button" className="rc-link-small" aria-pressed={!ahead} onClick={toggleAhead}>
              {ahead ? 'Just this week' : `Add next week’s through ${dateLabel(reach.through)}`}
            </button>
          )}
          {oneOffs.map(({ recipe, servings }) => (
            <span key={recipe.id} className="rc-source-chip">
              {recipe.title} · {servings}
              <button type="button" aria-label={`Take ${recipe.title} off the list`} onClick={() => kitchen.removeListRecipe(recipe.id)}>
                ×
              </button>
            </span>
          ))}
        </div>

        {total === 0 && (
          <p className="rc-notepad-empty">
            {list.have.length
              ? 'You have everything for this. Nice.'
              : 'Nothing yet. Plan some meals for the week, or add a recipe’s missing ingredients from its page.'}
          </p>
        )}

        {list.groups.length > 0 && (
          <p className="rc-shop-legend">Tick what you buy. <strong>Have it</strong> means there’s already enough at home: it comes off the list and the pantry remembers.</p>
        )}

        {sections.map((section) => (
          <section key={section.aisle} className="rc-aisle">
            <h3>{section.aisle}</h3>
            <ul>
              {section.items.map((item) => {
                const isGot = got.has(gotKey(week, item.key));
                return (
                  <li key={item.key} className={`rc-shop-row${isGot ? ' is-done' : ''}`}>
                    <button type="button" className="rc-shop-main" aria-pressed={isGot} onClick={() => gotKeysFor(list, week, item.key).forEach((k) => kitchen.setGot(k, !isGot))}>
                      <span className="rc-check" aria-hidden="true">{isGot ? '✓' : ''}</span>
                      <span className="rc-shop-text">
                        <span>
                          <strong className="rc-amt">{formatBomAmount(item, 1, unitMode)}</strong> {item.name}
                        </span>
                        <small>
                          {sharedAcross(item)}
                          {item.inStock ? ` · on top of ${stockLabel(item.inStock, unitMode, state.pantry[item.key]?.estimated)} at home` : ''}
                        </small>
                      </span>
                    </button>
                    <button
                      type="button"
                      className="rc-have-btn"
                      onClick={() => kitchen.setPantry(item.key, item.name, { amount: null, low: false })}
                      title="There's enough at home: take it off the list"
                    >
                      Have it
                    </button>
                  </li>
                );
              })}
              {section.extras.map((item) => {
                const isGot = got.has(item.id);
                const from = addedBy(item.by);
                const atHome = state.have.includes(canonicalIngredientKey(item.text));
                return (
                  <li key={item.id} className={`rc-shop-row${isGot ? ' is-done' : ''}`}>
                    <button type="button" className="rc-shop-main" aria-pressed={isGot} onClick={() => kitchen.toggleGot(item.id)}>
                      <span className="rc-check" aria-hidden="true">{isGot ? '✓' : ''}</span>
                      <span className="rc-shop-text">
                        <span>{item.text}</span>
                        {(from || atHome) && <small>{[from && `from ${from}`, atHome && 'the pantry says there’s some at home'].filter(Boolean).join(' · ')}</small>}
                      </span>
                    </button>
                    <button type="button" className="rc-icon-btn" aria-label={`Remove ${item.text}`} onClick={() => kitchen.removeListItem(item.id)}>
                      ×
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}

        {list.restock.length > 0 && (
          <section className="rc-aisle">
            <h3>Restock</h3>
            <ul>
              {list.restock.map((item) => {
                const key = restockKey(item.key);
                const isGot = got.has(key);
                return (
                  <li key={item.key} className={`rc-shop-row${isGot ? ' is-done' : ''}`}>
                    <button type="button" className="rc-shop-main" aria-pressed={isGot} onClick={() => kitchen.toggleGot(key)}>
                      <span className="rc-check" aria-hidden="true">{isGot ? '✓' : ''}</span>
                      <span className="rc-shop-text">
                        <span>{item.name}</span>
                        <small>{item.low ? 'Running low' : 'Ran out'}</small>
                      </span>
                    </button>
                    <button
                      type="button"
                      className="rc-icon-btn"
                      aria-label={item.low ? `${item.name} can wait` : `Don’t need ${item.name}`}
                      title={item.low ? 'It can wait' : 'Don’t need it'}
                      onClick={() => (item.low ? kitchen.setPantry(item.key, item.name, { low: false }) : kitchen.forgetPantry(item.key))}
                    >
                      ×
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        <form className="rc-add-item" onSubmit={addItem}>
          <input
            className="rc-paper-input"
            placeholder="Add something else…"
            aria-label="Add something else to the list"
            value={newItem}
            onChange={(e) => setNewItem(e.target.value)}
          />
          {newItem.trim() && (
            <button type="submit" className="rc-text-btn">
              Add
            </button>
          )}
        </form>
      </div>

      {total > 0 && (
        <div className="rc-shop-actions">
          <button
            type="button"
            className="rc-text-btn rc-muted-btn"
            onClick={async () => {
              if (await onConfirm('Clear the ticks, typed items and one-off recipes? The week’s plan stays.')) kitchen.finishShopping();
            }}
          >
            Start over
          </button>
          <div className="rc-shop-main-actions">
            <button type="button" className={`btn ${done ? 'btn-secondary' : 'btn-primary'}`} onClick={shareOrCopy}>
              Share list
            </button>
            {done > 0 && (
              <button type="button" className="btn btn-primary" onClick={putAway}>
                Put away {done}
              </button>
            )}
          </div>
        </div>
      )}

      {(leftItems.length > 0 || choreStatus.kind !== 'idle') && (
        <div className="rc-chores-sync">
          {leftItems.length > 0 && (
            <button
              type="button"
              className="rc-chip"
              disabled={choreStatus.kind === 'syncing'}
              onClick={sendToChores}
            >
              {choreStatus.kind === 'syncing' ? 'Syncing…' : '🧹 Send Grocery Run to Chores'}
            </button>
          )}
          <ChoreSyncNotice status={choreStatus} />
        </div>
      )}

      {list.have.length > 0 && (
        <details className="rc-details rc-have-box" open={list.have.length <= 6}>
          <summary>Already at home ({list.have.length})</summary>
          <p className="rc-meta">Tap one to put it back on the list.</p>
          <div className="rc-have-chips">
            {list.have.map((item) => (
              <button key={item.key} type="button" className="rc-chip" onClick={() => kitchen.toggleHave(item.key, item.name)}>
                {item.name} ×
              </button>
            ))}
          </div>
        </details>
      )}

      <button type="button" className="rc-week-summary rc-to-pantry" onClick={onShowPantry}>
        <span>Pantry</span>
        <strong>
          {state.have.length} at home <span aria-hidden="true">›</span>
        </strong>
      </button>
    </>
  );
}
