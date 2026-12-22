// The kitchen on Today and Home: tonight's meals, what's left to buy, and the few recipes
// the Kitchen card needs instead of the whole book.

import type { DateKey } from '@/lib/habits/dates';
import { addDays } from '@/lib/habits/dates';
import { currentWeek, groceriesLeft, mealsToday, missingIngredients, recipesFor, type KitchenState } from '@/lib/recipes/kitchen';
import type { Recipe } from '@/lib/recipes/recipes';

/** What's left to buy, and the next meal still to cook today. */
export function kitchenNow(book: Recipe[], kitchen: KitchenState, today: DateKey) {
  // What a batch already in the fridge covers needn't be bought.
  const recipes = recipesFor(book, kitchen);
  return {
    left: groceriesLeft(recipes, kitchen, currentWeek(today), today),
    tonight: mealsToday(recipes, kitchen, today).tonight.find((m) => !m.entry.cooked)?.recipe.title ?? '',
  };
}

/** With nothing planned: the recipe you're closest to having everything for. Takes resolved recipes. */
export function mealIdea(cookable: Recipe[], kitchen: KitchenState): Recipe | null {
  if (!cookable.length) return null;
  const score = (r: Recipe) => missingIngredients(r, kitchen).length - (r.rating ?? 0) / 10;
  return cookable.reduce((best, r) => (score(r) < score(best) ? r : best));
}

/** The recipes this kitchen's day, list and next 7 days are made from. */
export const wantedRecipes = (kitchen: KitchenState, today: DateKey) => {
  const week = currentWeek(today);
  return new Set([...(kitchen.plans[week] ?? []), ...(kitchen.plans[addDays(week, 7)] ?? []), ...kitchen.listRecipes].map((e) => e.recipeId));
};

export type CardRecipes = {
  recipes: Recipe[];
  /** Planned but not in the book as this person sees it, so there's no point asking again. */
  gone: string[];
  /** What was at home when the idea for dinner was picked. */
  have: string;
};

export const haveKey = (kitchen: Pick<KitchenState, 'have'>) => [...kitchen.have].sort().join('|');

/** The planned and listed recipes with the ones they're made of, and an idea for a day with nothing planned: steps and amounts only. */
export function cardRecipes(book: Recipe[], kitchen: KitchenState, today: DateKey): CardRecipes {
  const byId = new Map(book.map((r) => [r.id, r]));
  const wanted = wantedRecipes(kitchen, today);
  const gone = [...wanted].filter((id) => !byId.has(id));
  if (!mealsToday(book, kitchen, today).tonight.length) {
    const idea = mealIdea(recipesFor(book, kitchen), kitchen);
    if (idea) wanted.add(idea.id);
  }
  // A Set grows while it's gone through, so the parts of a part are followed too.
  for (const id of wanted) for (const part of byId.get(id)?.sections ?? []) if (part.sub) wanted.add(part.sub.recipeId);
  return {
    recipes: book.filter((r) => wanted.has(r.id)).map((r) => ({
      id: r.id, slug: r.slug, title: r.title, servings: r.servings, sections: r.sections, equipment: r.equipment, category: r.category,
      ...(r.rating !== undefined ? { rating: r.rating } : {}), summary: '', tags: [], timesCooked: 0, createdAt: '', updatedAt: '',
    })),
    gone, have: haveKey(kitchen),
  };
}

/** Whether the few recipes sent still cover the kitchen as it is now, after changes here or by someone else in the household. */
export function covers(sent: CardRecipes, kitchen: KitchenState, today: DateKey) {
  const known = new Set([...sent.recipes.map((r) => r.id), ...sent.gone]);
  if ([...wantedRecipes(kitchen, today)].some((id) => !known.has(id))) return false;
  return mealsToday(sent.recipes, kitchen, today).tonight.length > 0 || haveKey(kitchen) === sent.have;
}
