import type { TasteSignal } from './model';

// The flavours of a brew, laid out like a coffee taster's flavour wheel: nine families round
// the wheel, each with its groups and then the specific flavours. Picking works at any level
// ("fruity", "berry" or "blueberry"), and each pick is an ordinary taste-note tag, so stats,
// trends and suggestions treat them like any other. Most are just flavours; the few that say
// something about the extraction (burnt, bitter, salty, sour) carry that signal.

export type WheelGroup = {
  label: string;
  /** The tag for picking the whole group; none when it's only a heading ("Other fruit"). */
  tag?: string;
  signal?: TasteSignal;
  notes: (string | { tag: string; signal: TasteSignal })[];
};
export type WheelFamily = {
  id: string;
  label: string;
  /** What fits on its slice of the wheel. */
  short: string;
  tag?: string;
  signal?: TasteSignal;
  color: string;
  groups: WheelGroup[];
};

export const FLAVOR_WHEEL: WheelFamily[] = [
  { id: 'floral', label: 'Floral', short: 'Floral', tag: 'floral', color: '#b4467a', groups: [
    { label: 'Black tea', tag: 'black tea', notes: [] },
    { label: 'Floral', notes: ['chamomile', 'rose', 'jasmine'] },
  ] },
  { id: 'fruity', label: 'Fruity', short: 'Fruity', tag: 'fruity', color: '#c2362f', groups: [
    { label: 'Berry', tag: 'berry', notes: ['blackberry', 'raspberry', 'blueberry', 'strawberry'] },
    { label: 'Dried fruit', tag: 'dried fruit', notes: ['raisin', 'prune'] },
    { label: 'Other fruit', notes: ['coconut', 'cherry', 'pomegranate', 'pineapple', 'grape', 'apple', 'peach', 'pear'] },
    { label: 'Citrus fruit', tag: 'citrus', notes: ['grapefruit', 'orange', 'lemon', 'lime'] },
  ] },
  { id: 'sour', label: 'Sour / fermented', short: 'Sour', color: '#a88a12', groups: [
    { label: 'Sour', tag: 'sour', signal: 'under', notes: ['sour aromatics', 'acetic acid', 'butyric acid', 'isovaleric acid', 'citric acid', 'malic acid'] },
    { label: 'Alcohol / fermented', tag: 'fermented', notes: ['winey', 'whiskey', 'overripe'] },
  ] },
  { id: 'green', label: 'Green / vegetative', short: 'Green', tag: 'green', color: '#3c8a3f', groups: [
    { label: 'Olive oil', tag: 'olive oil', notes: [] },
    { label: 'Raw', tag: 'raw', notes: [] },
    { label: 'Green / vegetative', notes: ['under-ripe', 'peapod', 'fresh', 'dark green', 'vegetative', 'hay-like', 'herb-like'] },
    { label: 'Beany', tag: 'beany', notes: [] },
  ] },
  { id: 'other', label: 'Other', short: 'Other', color: '#4f6d86', groups: [
    { label: 'Papery / musty', tag: 'musty', notes: ['stale', 'cardboard', 'papery', 'woody', 'damp', 'dusty', 'earthy', 'animalic', 'brothy', 'phenolic'] },
    { label: 'Chemical', tag: 'chemical', notes: [{ tag: 'bitter', signal: 'over' }, { tag: 'salty', signal: 'under' }, 'medicinal', 'petroleum', 'skunky', 'rubber'] },
  ] },
  { id: 'roasted', label: 'Roasted', short: 'Roasted', tag: 'roasted', color: '#8a4a2b', groups: [
    { label: 'Pipe tobacco', tag: 'pipe tobacco', notes: [] },
    { label: 'Tobacco', tag: 'tobacco', notes: [] },
    { label: 'Burnt', tag: 'burnt', signal: 'over', notes: [{ tag: 'acrid', signal: 'over' }, { tag: 'ashy', signal: 'over' }, 'smoky', 'brown roast'] },
    { label: 'Cereal', tag: 'cereal', notes: ['grain', 'malt'] },
  ] },
  { id: 'spices', label: 'Spices', short: 'Spices', tag: 'spicy', color: '#9a2f45', groups: [
    { label: 'Pungent', tag: 'pungent', notes: [] },
    { label: 'Pepper', tag: 'pepper', notes: [] },
    { label: 'Brown spice', tag: 'brown spice', notes: ['anise', 'nutmeg', 'cinnamon', 'clove'] },
  ] },
  { id: 'nutty', label: 'Nutty / cocoa', short: 'Nutty', color: '#6e5233', groups: [
    { label: 'Nutty', tag: 'nutty', notes: ['peanut', 'hazelnut', 'almond'] },
    { label: 'Cocoa', tag: 'cocoa', notes: ['chocolate', 'dark chocolate'] },
  ] },
  { id: 'sweet', label: 'Sweet', short: 'Sweet', tag: 'sweet', signal: 'good', color: '#c8701e', groups: [
    { label: 'Brown sugar', tag: 'brown sugar', notes: ['molasses', 'maple syrup', 'caramel', 'honey'] },
    { label: 'Vanilla', tag: 'vanilla', notes: [] },
    { label: 'Vanillin', tag: 'vanillin', notes: [] },
    { label: 'Sweet aromatics', tag: 'sweet aromatics', notes: [] },
  ] },
];

const noteTag = (note: WheelGroup['notes'][number]) => (typeof note === 'string' ? note : note.tag);

/** Every tag on the wheel, with what it says about the brew. */
export const WHEEL_SIGNALS: ReadonlyMap<string, TasteSignal> = new Map(FLAVOR_WHEEL.flatMap((f) => [
  ...(f.tag ? [[f.tag, f.signal ?? 'flavor'] as const] : []),
  ...f.groups.flatMap((g) => [
    ...(g.tag ? [[g.tag, g.signal ?? 'flavor'] as const] : []),
    ...g.notes.map((n) => [noteTag(n), typeof n === 'string' ? 'flavor' as const : n.signal] as const),
  ]),
]));

/** The tags a family holds, itself included: to count what's picked on each slice. */
export function familyTags(family: WheelFamily) {
  return [...(family.tag ? [family.tag] : []), ...family.groups.flatMap((g) => [...(g.tag ? [g.tag] : []), ...g.notes.map(noteTag)])];
}

/** How many of `picked` fall in each family, by family id. */
export function pickedByFamily(picked: string[]) {
  const set = new Set(picked);
  return new Map(FLAVOR_WHEEL.map((f) => [f.id, familyTags(f).filter((t) => set.has(t)).length]));
}

export const groupNotes = (group: WheelGroup) => group.notes.map(noteTag);
