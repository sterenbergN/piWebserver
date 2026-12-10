import test from 'node:test';
import { strict as assert } from 'node:assert';
import { buildCoachPrompt, CoachReplyError, COACH_BREWS, parseCoachReply } from './ai';
import { normalizeCoffee, type Brew } from './model';

const brew = (i: number, over: Partial<Brew> = {}): Brew => ({ id: `b${i}`, at: new Date(Date.UTC(2026, 11, 1 + (i % 28), 8)).toISOString(), method: 'v60', dose: 15, water: 250, beanId: 'e', grindSetting: '24 clicks', grinderId: 'g', tasteNotes: [], ...over });

test('the prompt carries the bean, the gear and the recent brews of that method only', () => {
  const data = normalizeCoffee({
    equipment: [{ id: 'g', kind: 'grinder', name: 'Comandante C40' }, { id: 'old', kind: 'kettle', name: 'Old kettle', retired: true }],
    beans: [{ id: 'e', name: 'Guji Natural', roaster: 'Onyx', process: 'natural', roastDate: '2026-11-28' }],
    brews: [
      ...Array.from({ length: 25 }, (_, i) => brew(i, { rating: 4, tasteNotes: ['sweet'] })),
      brew(99, { method: 'espresso', dose: 18, water: 36 }),
    ],
  });
  const prompt = buildCoachPrompt(data, { method: 'v60', beanId: 'e', question: 'Why so sour?' });
  assert.match(prompt, /Guji Natural/);
  assert.match(prompt, /Comandante C40 \(lower numbers are finer\)/);
  assert.doesNotMatch(prompt, /Old kettle/);
  assert.equal(prompt.split('\n').filter((l) => l.startsWith('- 20')).length, COACH_BREWS);
  assert.doesNotMatch(prompt, /36 g out/);
  assert.match(prompt, /Why so sour\?/);
  assert.match(prompt, /"nextRecipe"/);
  assert.match(prompt, /bloomWater/);
});

test('a JSON reply becomes advice and a recipe, even fenced or with trailing commas', () => {
  const reply = 'Here you go:\n```json\n{ "summary": "Sour lately.", "suggestions": [ { "change": "Grind 2 clicks finer", "why": "sour" }, "Bloom longer", ], "nextRecipe": { "dose": "15", "water": 250, "grind": "22 clicks", "temp": 96, "time": "3:10", "bloomWater": 40, "bloomTime": 45, "pours": 3, "notes": "Swirl" }, }\n```';
  const advice = parseCoachReply(reply, { method: 'v60', unit: 'C' });
  assert.equal(advice.summary, 'Sour lately.');
  assert.deepEqual(advice.suggestions.map((s) => s.change), ['Grind 2 clicks finer', 'Bloom longer']);
  assert.deepEqual(advice.next, { method: 'v60', dose: 15, water: 250, grindSetting: '22 clicks', waterTemp: 96, brewTime: 190, bloomWater: 40, bloomTime: 45, pours: 3 });
  assert.equal(advice.nextNotes, 'Swirl');
});

test('°F replies are turned into °C; espresso takes no bloom', () => {
  const advice = parseCoachReply('{"nextRecipe":{"dose":18,"water":40,"temp":200,"time":"0:30","bloomWater":5}}', { method: 'espresso', unit: 'F' });
  assert.equal(advice.next?.waterTemp, 93.5);
  assert.equal(advice.next?.brewTime, 30);
  assert.equal(advice.next?.bloomWater, undefined);
});

test('plain-text replies are kept as text; empty or useless ones explain themselves', () => {
  const text = parseCoachReply('Try grinding a bit finer and pouring more slowly in the second pour.', { method: 'v60', unit: 'C' });
  assert.match(text.text!, /grinding a bit finer/);
  assert.throws(() => parseCoachReply('   ', { method: 'v60', unit: 'C' }), CoachReplyError);
  assert.throws(() => parseCoachReply('ok', { method: 'v60', unit: 'C' }), CoachReplyError);
  assert.throws(() => parseCoachReply('{"foo": 1}', { method: 'v60', unit: 'C' }), CoachReplyError);
});
