import path from 'path';
import { readJson } from '@/lib/json-store';
import { DEFAULT_RECIPES, normalizeRecipesData, type Recipe, type RecipesData } from './recipes';

export type RecipeViewer = { userId: string | null; isAdmin: boolean };

export const recipesFile = () => path.join(process.cwd(), '.data', 'recipes', 'recipes.json');

export function defaultData(): RecipesData {
  return { version: 1, recipes: structuredClone(DEFAULT_RECIPES) };
}

/** Strict privacy: public recipes are open; private recipes belong to their creator or the admin. */
export const canView = (viewer: RecipeViewer, recipe: Recipe) =>
  viewer.isAdmin || (Boolean(viewer.userId) && recipe.ownerId === viewer.userId) || !recipe.private;

/** The recipe book as this person may see it. */
export async function readVisibleRecipes(viewer: RecipeViewer) {
  return normalizeRecipesData(await readJson<RecipesData>(recipesFile(), defaultData())).recipes.filter((r) => canView(viewer, r));
}
