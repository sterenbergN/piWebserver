import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { addDays, localToday } from '../lib/habits/dates';
import { currentWeek } from '../lib/recipes/kitchen';

// A household of two (alice, carol) and someone else (bob), each with something in every
// store Today reads. Everything of bob's says BOB, so a leak shows.

export const TODAY = localToday();
export const YESTERDAY = addDays(TODAY, -1);
export const ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone;
export const WEEK = currentWeek(TODAY);
export const WEEKDAY = Math.round((Date.parse(`${TODAY}T12:00:00`) - Date.parse(`${WEEK}T12:00:00`)) / 86_400_000);
const at = (day: string, time = '12:00:00') => new Date(`${day}T${time}`).toISOString();

export const data = (...parts: string[]) => path.join(process.cwd(), '.data', ...parts);
export async function write(file: string, value: unknown) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, typeof value === 'string' ? value : JSON.stringify(value));
}

const question = (id: string, title: string) => ({
  id, track: 'controls', topic: 'PID', difficulty: 2, title, prompt: 'SECRET prompt', parts: [{ id: 'a', answer: { type: 'number', value: 4, unit: '' } }], solution: 'SECRET solution', sources: [],
});

const attempt = (id: string, date: string) => ({
  questionId: id, date, answeredOn: date, at: at(date), responses: { a: '4' }, hints: 0, result: { correct: 1, total: 1, status: 'solved' },
  meta: { track: 'controls', topic: 'PID', difficulty: 2, core: true, boss: false, title: id },
});

async function seedAccount(id: string, NAME: string) {
  await write(data('habits', `${id}.json`), {
    habits: [
      { id: 'done', name: `${NAME} stretch`, schedule: { type: 'daily' }, createdOn: '2026-01-01' },
      { id: 'open', name: `${NAME} walk`, schedule: { type: 'daily' }, createdOn: '2026-01-01' },
      { id: 'weekly', name: `${NAME} run`, schedule: { type: 'weekly', times: 2 }, createdOn: '2026-01-01' },
    ],
    log: { [TODAY]: { done: 1 }, [YESTERDAY]: { done: 1, open: 1 } },
  });
  await write(data('journal', `${id}.json`), { entries: {
    [YESTERDAY]: { text: `${NAME} diary`, updatedAt: at(YESTERDAY), talks: [talk('t1', [`${NAME} call the dentist`, `${NAME} book flights`, `${NAME} reply to the letter`, `${NAME} water the fern`])] },
    [addDays(TODAY, -2)]: { text: `${NAME} diary before`, updatedAt: at(addDays(TODAY, -2)) },
  } });
  await write(data('quick-notes', `${id}.json`), { notes: [
    { id: 'n1', text: `${NAME} jot`, createdAt: at(YESTERDAY) }, { id: 'n2', text: `${NAME} old jot`, createdAt: at(YESTERDAY), doneAt: at(YESTERDAY) },
  ] });
  await write(data('coffee', `${id}.json`), { beans: [{ id: 'b1', name: `${NAME} beans`, roaster: '' }], brews: [
    { id: 'c1', at: at(YESTERDAY), method: 'v60', dose: 15, water: 250, beanId: 'b1', rating: 4 }, { id: 'c2', at: at(addDays(TODAY, -20)), method: 'v60', dose: 15, water: 250, rating: 3 },
  ] });
  await write(data('skills', id, 'skills.json'), { subjects: [{
    id: 's', name: `${NAME} subject`, icon: '⚙️', area: 'Work', status: 'learning', target: 3, resources: [], items: [], createdAt: at(YESTERDAY), updatedAt: at(YESTERDAY),
    topics: [{ id: 't', name: `${NAME} topic`, stage: 1, core: true, createdAt: at(YESTERDAY) }],
  }] });
  await write(data('reader', id, 'library.json'), { books: [
    { id: 'bk1', title: `${NAME} novel`, format: 'epub', size: 10, addedAt: at(YESTERDAY) }, { id: 'bk2', title: `${NAME} other`, format: 'epub', size: 10, addedAt: at(YESTERDAY) },
  ] });
  await write(data('reader', id, 'progress.json'), { bk1: { anchor: { page: 3 }, pct: 0.4, at: Date.now() }, bk2: { anchor: { page: 9 }, pct: 1, at: Date.now(), finishedAt: Date.now() } });
}

export const talk = (id: string, followUps: string[]) => ({
  id, topic: 'the week', transcript: 'words', createdAt: at(YESTERDAY), followUps: followUps.map((text) => ({ text, when: null, done: false })),
});

/** A folder of its own with everyone's data in it, as the working folder. Call `leave` after. */
export async function enterSeededSite() {
  const root = process.cwd();
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'today-'));
  process.chdir(dir);
  for (const [id, NAME] of [['alice', 'ALICE'], ['bob', 'BOB'], ['carol', 'CAROL']]) await seedAccount(id, NAME);
  await write(data('workouts', 'users.json'), { users: [] });
  await write(data('chores', 'households.json'), { households: [
    { id: 'home-shared', members: ['alice', 'carol'], invite: null, createdOn: '2026-01-01' }, { id: 'home-bob', members: ['bob'], invite: null, createdOn: '2026-01-01' },
  ] });
  const chores = (NAME: string, me: string, other: string) => ({
    chores: [
      { id: 'late', name: `${NAME} bins`, due: YESTERDAY, repeat: { every: 1, unit: 'week' }, fromDone: false, assignee: null, createdOn: '2026-01-01' },
      { id: 'mine', name: `${NAME} vacuum`, due: TODAY, repeat: null, assignee: me, createdOn: '2026-01-01' },
      { id: 'theirs', name: `${NAME} mow`, due: TODAY, repeat: null, assignee: other, createdOn: '2026-01-01' },
      { id: 'later', name: `${NAME} filter`, due: addDays(TODAY, 40), repeat: null, assignee: null, createdOn: '2026-01-01' },
      { id: 'whenever', name: `${NAME} shed`, due: null, repeat: null, assignee: null, createdOn: '2026-01-01' },
    ],
    log: [{ id: 'e1', choreId: 'late', date: addDays(TODAY, -8), by: me, due: addDays(TODAY, -8) }],
  });
  await write(data('chores', 'home-shared.json'), chores('HOUSE', 'alice', 'carol'));
  await write(data('chores', 'home-bob.json'), chores('BOB', 'bob', 'nobody'));
  const recipe = (id: string, title: string, steps: string[], over = {}) => ({
    id, slug: id, title, summary: 'LONG summary', category: 'dinner', servings: 4, equipment: [], tags: ['x'], timesCooked: 3, notes: 'LONG notes', sections: [{ name: 'Main', steps }], createdAt: at(YESTERDAY), updatedAt: at(YESTERDAY), ...over,
  });
  await write(data('recipes', 'recipes.json'), { version: 1, recipes: [
    recipe('stew', 'Beef stew', ['Brown [1 lb beef].', 'Add [2 carrots] and [1 onion].'], { sections: [{ name: 'Main', steps: ['Brown [1 lb beef].', 'Add [2 carrots] and [1 onion].'] }, { name: 'Dumplings', steps: [], sub: { recipeId: 'dumplings', servings: 4 } }] }),
    recipe('dumplings', 'Dumplings', ['Mix [2 cups flour] with [1 cup milk].']),
    recipe('tacos', 'Tacos', ['Warm [8 tortillas].', 'Cook [1 lb chicken].'], { rating: 5 }),
    recipe('hidden', 'BOB private roast', ['Roast [1 duck].'], { private: true, ownerId: 'bob' }),
  ] });
  await write(data('recipes', 'kitchen', 'household-home-shared.json'), { plans: { [WEEK]: [{ id: 'm1', recipeId: 'stew', servings: 4, day: WEEKDAY }] }, listItems: [{ id: 'l1', text: 'HOUSE paper towels' }] });
  await write(data('recipes', 'kitchen', 'household-home-bob.json'), { listItems: [{ id: 'l2', text: 'BOB batteries' }] });
  await write(data('workouts', 'history.json'), { history: [
    { id: 'w1', userId: 'alice', name: 'Push', timestamp: at(YESTERDAY), logs: [] }, { id: 'w2', userId: 'alice', name: 'Pull', timestamp: at(addDays(TODAY, -7)), logs: [] },
    { id: 'w3', userId: 'bob', name: 'BOB legs', timestamp: at(TODAY), logs: [] },
  ] });
  await write(data('daily', 'days', `${TODAY}.json`), { date: TODAY, boss: true, core: question('q1', 'Tune the loop'), bonus: [question('q2', 'Another')], formulas: [] });
  await write(data('daily', 'days', `${YESTERDAY}.json`), { date: YESTERDAY, core: question('q0', 'Yesterday’s'), bonus: [], formulas: [] });
  await write(data('daily', 'attempts', 'alice.json'), { attempts: [attempt('q0', YESTERDAY), attempt('q1', TODAY)] });
  await write(data('daily', 'attempts', 'bob.json'), { attempts: [attempt('q0', YESTERDAY)] });
  return {
    dir,
    leave: async () => { process.chdir(root); await fs.rm(dir, { recursive: true, force: true }); },
  };
}
