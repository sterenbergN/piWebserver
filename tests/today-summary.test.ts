import test, { after, before } from 'node:test';
import { strict as assert } from 'node:assert';
import fs from 'fs/promises';
import { readFileSync } from 'fs';
import { choreXp } from '../lib/chores/stats';
import { readChores } from '../lib/chores/store';
import { dayAnswer, questionProgress } from '../lib/daily/answers';
import { habitXp } from '../lib/habits/stats';
import { readHabits } from '../lib/habits/store';
import { writingStreak } from '../lib/journal/journal';
import { readJournal } from '../lib/journal/store';
import { readVisibleRecipes } from '../lib/recipes/book';
import { readKitchen } from '../lib/recipes/kitchen-read';
import { groceriesLeft, mealsToday, normalizeKitchen, recipesFor } from '../lib/recipes/kitchen';
import { planAnswer } from '../lib/study/plan-answer';
import { cardRecipes, covers, mealIdea } from '../lib/today-kitchen';
import { workoutCard } from '../lib/today-cards';
import type { PartName, Summary, SummaryParts } from '../lib/today-parts';
import { loadSummary, type SummaryRequest } from '../lib/today-summary';
import { loadUserHistory } from '../lib/workout/history';
import { trainingStreak } from '../lib/workout/session-insights';
import { workoutXp } from '../lib/workout/xp';
import { data, enterSeededSite, TODAY, WEEK, write, YESTERDAY, ZONE } from './today-seed';

let leave = async () => {};
before(async () => { ({ leave } = await enterSeededSite()); });
after(() => leave());

const load = (userId: string, over: Partial<SummaryRequest> = {}) => loadSummary(userId, { view: 'today', today: TODAY, timeZone: ZONE, reporter: userId, ...over });
function part<K extends PartName>(summary: Summary, name: K): SummaryParts[K] {
  const held = summary.parts[name];
  assert.ok(held?.ok, `${name} was read`);
  return held.data as SummaryParts[K];
}

test('every part is read, and says what the old routes say', async () => {
  const today = await load('alice');
  assert.deepEqual(Object.entries(today.parts).filter(([, p]) => !p?.ok).map(([name]) => name), []);

  assert.deepEqual(part(today, 'habits').data, await readHabits('alice', TODAY));
  assert.deepEqual(part(today, 'chores'), await readChores('alice', TODAY));
  assert.deepEqual(part(today, 'kitchen'), await readKitchen('alice', TODAY));
  const plan = await planAnswer('alice', TODAY);
  assert.deepEqual(part(today, 'study'), { ...plan, plan: { ...plan.plan, calendar: { ...plan.plan.calendar, events: [] } } });

  const { day, answered } = await dayAnswer('alice', TODAY);
  const { card } = part(today, 'question');
  assert.deepEqual([card?.id, card?.title, card?.boss, card?.bonus, card?.status], ['q1', day?.core.title, true, 1, answered.q1.status]);
  const { stats } = await questionProgress('alice', TODAY);
  const progress = part(today, 'progress');
  assert.deepEqual([progress.streak, progress.doneToday, progress.xp], [stats.streak.current, stats.streak.doneToday, stats.total.xp]);
  assert.ok(progress.xp > 0);

  const history = await loadUserHistory('alice');
  const streak = trainingStreak(history);
  const workout = part(today, 'workout');
  assert.deepEqual([workout.today, workout.thisWeek, workout.weekStreak, workout.last?.name], [false, streak.workoutsThisWeek, streak.weekStreak, 'Push']);

  const journal = await readJournal('alice');
  const card2 = part(today, 'journal');
  assert.equal(card2.entry, null);
  assert.equal(card2.before, writingStreak(Object.keys(journal.entries), TODAY));
  assert.equal(card2.before, 2);

  const reader = part(today, 'reader');
  assert.deepEqual([reader.books, reader.reading, reader.finished, reader.current?.book.title], [2, 1, 1, 'ALICE novel']);
  const coffee = part(today, 'coffee');
  assert.deepEqual([coffee.brews, coffee.week, coffee.last?.rating], [2, 1, 4]);
  assert.equal(part(today, 'skills').subjects, 1);

  assert.equal(today.account, 'alice');
  const xp = part(today, 'xp');
  assert.deepEqual([xp.questions, xp.habits, xp.chores, xp.workouts], [
    stats.total.xp, habitXp(await readHabits('alice', TODAY), TODAY), choreXp((await readChores('alice', TODAY)).data, 'alice'), workoutXp(history),
  ]);
});

test('Home’s counts agree with Today’s', async () => {
  const [home, today] = [await load('alice', { view: 'home' }), await load('alice')];
  assert.deepEqual(part(home, 'habitCount'), { due: 2, done: 1 });
  // Late and anyone's, or due today and hers. Not Carol's, not next month's, not "whenever".
  assert.deepEqual(part(home, 'choresDue'), { count: 2 });
  assert.deepEqual(part(home, 'jots'), { open: 1 });
  for (const name of ['question', 'progress', 'workout', 'xp'] as const) assert.deepEqual(part(home, name), part(today, name), name);

  assert.deepEqual(part(home, 'wrote'), { today: !!part(today, 'journal').entry });

  // The few recipes Today is sent give the same dinner and the same list as the whole book.
  const kitchen = normalizeKitchen(part(today, 'kitchen').kitchen!);
  const now = part(home, 'kitchenNow');
  for (const book of [part(today, 'recipes').recipes, await readVisibleRecipes({ userId: 'alice', isAdmin: false })]) {
    const cookable = recipesFor(book, kitchen);
    assert.equal(groceriesLeft(cookable, kitchen, WEEK, TODAY), now.left);
    assert.equal(mealsToday(cookable, kitchen, TODAY).tonight[0].recipe.title, now.tonight);
  }
  assert.ok(now.left > 3, 'the dumplings’ own ingredients are on the list too');
});

test('only what the cards show is sent', async () => {
  const sent = JSON.stringify(await load('alice'));
  assert.doesNotMatch(sent, /SECRET/, 'no question text or answer key');
  assert.doesNotMatch(sent, /LONG (summary|notes)/, 'no recipe notes');
  assert.doesNotMatch(sent, /Tacos/, 'nor recipes nobody planned');
  assert.doesNotMatch(sent, /ALICE diary/, 'nor other days’ journal');
});

test('nobody else’s things', async () => {
  for (const view of ['today', 'home'] as const) {
    const sent = JSON.stringify(await load('alice', { view }));
    assert.doesNotMatch(sent, /BOB|CAROL/, view);
  }
  const bob = JSON.stringify(await load('bob'));
  assert.doesNotMatch(bob, /ALICE|CAROL|HOUSE/);
  assert.match(bob, /BOB/);
  await assert.rejects(loadSummary('../alice', { view: 'today', today: TODAY, timeZone: ZONE }));
});

test('a part that can’t be read costs only itself', async () => {
  const file = data('coffee', 'alice.json');
  const kept = await fs.readFile(file, 'utf-8');
  await write(file, '{"brews": [');
  try {
    const today = await load('alice');
    assert.deepEqual(today.parts.coffee, { ok: false });
    assert.deepEqual(Object.entries(today.parts).filter(([, p]) => !p?.ok).map(([name]) => name), ['coffee']);
  } finally {
    await fs.writeFile(file, kept);
  }
});

test('cards taken off Today aren’t read', async () => {
  await write(data('workouts', 'users.json'), { users: [{ id: 'alice', name: 'Alice', username: 'alice', password: 'x', todayHidden: ['question', 'study', 'reader', 'skills', 'notes'] }] });
  // Damaged, so reading either would show as a failed part.
  const [reader, notes] = [data('reader', 'alice', 'library.json'), data('quick-notes', 'alice.json')];
  const kept = await Promise.all([reader, notes].map((f) => fs.readFile(f, 'utf-8')));
  await write(reader, '{'); await write(notes, '{');
  try {
    const today = await load('alice');
    for (const name of ['question', 'tied', 'study', 'reader', 'skills', 'notes'] as const) assert.ok(!(name in today.parts), `${name} isn't there`);
    assert.equal(part(today, 'hidden').cards.length, 5);
    assert.ok(part(today, 'xp').questions > 0, 'a hidden card’s XP still counts');
  } finally {
    await fs.writeFile(reader, kept[0]); await fs.writeFile(notes, kept[1]);
    await write(data('workouts', 'users.json'), { users: [] });
  }
});

test('the workout card goes by the person’s clock, not the Pi’s', () => {
  // 03:30 on Thursday in London is still Wednesday evening in Chicago.
  const history = [{ name: 'Push', timestamp: '2026-11-26T03:30:00Z' }];
  const now = new Date('2026-11-26T04:00:00Z');
  assert.equal(workoutCard(history, 'America/Chicago', now).today, true);
  assert.equal(workoutCard(history, 'America/Chicago', new Date('2026-11-26T15:00:00Z')).today, false);
  assert.equal(workoutCard(history, 'Europe/London', new Date('2026-11-26T15:00:00Z')).today, true);
});

test('the few recipes sent: an idea when nothing’s planned, and when to get the whole book', async () => {
  const book = await readVisibleRecipes({ userId: 'alice', isAdmin: false });
  assert.ok(!book.some((r) => r.id === 'hidden'));
  const empty = normalizeKitchen({ have: ['flour', 'milk'] });
  const sent = cardRecipes(book, empty, TODAY);
  assert.equal(mealIdea(recipesFor(sent.recipes, empty), empty)?.id, mealIdea(recipesFor(book, empty), empty)?.id);
  assert.ok(covers(sent, empty, TODAY));
  // What's at home changed, so another recipe may be closer.
  assert.ok(!covers(sent, normalizeKitchen({ have: ['chicken'] }), TODAY));
  // A recipe that's been deleted isn't asked for again and again.
  const planned = normalizeKitchen({ plans: { [WEEK]: [{ id: 'x', recipeId: 'deleted', servings: 1, day: null }] } });
  assert.ok(covers(cardRecipes(book, planned, TODAY), planned, TODAY));
  assert.ok(!covers(sent, planned, TODAY));
});

test('the routes and the summary read through the same functions', () => {
  const uses: Record<string, string> = {
    'app/api/habits/route.ts': 'readHabits', 'app/api/chores/route.ts': 'readChores', 'app/api/daily/route.ts': 'dayAnswer', 'app/api/daily/progress/route.ts': 'questionProgress',
    'app/api/study/plan/route.ts': 'planAnswer', 'app/api/study/help/route.ts': 'helpAnswer', 'app/api/recipes/kitchen/route.ts': 'readKitchen', 'app/api/recipes/route.ts': 'readVisibleRecipes',
    'app/api/journal/route.ts': 'readJournal', 'app/api/quick-notes/route.ts': 'readQuickNotes', 'app/api/tickets/route.ts': 'countUnread', 'app/api/skills/route.ts': 'readSkillsSynced',
  };
  const summary = readFileSync(new URL('../lib/today-summary.ts', import.meta.url), 'utf-8');
  for (const [file, name] of Object.entries(uses)) {
    assert.match(readFileSync(new URL(`../${file}`, import.meta.url), 'utf-8'), new RegExp(`${name}\\(`), file);
    assert.match(summary, new RegExp(name), name);
  }
  const route = readFileSync(new URL('../app/api/today/summary/route.ts', import.meta.url), 'utf-8');
  assert.match(route, /requireWorkoutUserId\(\)/);
  assert.match(route, /no-store, private/);
  assert.ok(YESTERDAY < TODAY);
});
