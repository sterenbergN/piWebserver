// Browser events that let one open part of the site tell another its list has
// changed. Only names, so pages can listen without loading the recipes.

/** The kitchen (grocery list, plan, shelf) was changed from outside useKitchen. */
export const KITCHEN_CHANGED = 'kitchen:changed';
/** Saving something else changed the household's chores. */
export const CHORES_CHANGED = 'chores:changed';
