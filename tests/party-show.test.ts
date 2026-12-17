import test from 'node:test';
import { strict as assert } from 'node:assert';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ordinal, PhoneWaiting } from '../components/party/show/PhoneWaiting';
import { Reveal } from '../components/party/show/reveal';

const players = Object.fromEntries(['Ava', 'Ben', 'Cal', 'Dee', 'Eve'].map((name, i) => [`p${i}`, { id: `p${i}`, name, score: (5 - i) * 100 }]));

test('the waiting screen leaves you out of "waiting on" and shows the top three plus you', () => {
  const html = renderToStaticMarkup(createElement(PhoneWaiting, { players, meId: 'p4', waitingOn: ['Eve', 'Ben'], detail: 'my answer' }));
  assert.match(html, /Waiting on Ben/);
  assert.doesNotMatch(html, /Waiting on[^<]*Eve/);
  for (const name of ['Ava', 'Ben', 'Cal', 'Eve']) assert.ok(html.includes(name), name);
  assert.ok(!html.includes('Dee'), '4th place, not you: left out');
  assert.match(html, /You are 5th/);
  assert.match(renderToStaticMarkup(createElement(PhoneWaiting, { players, meId: 'p0', waitingOn: ['Ava'] })), /Watch the TV/);
});

test('ordinals and reveal beats', () => {
  assert.deepEqual([1, 2, 3, 4, 11, 12, 13, 21, 22, 101].map(ordinal), ['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '101st']);
  const before = renderToStaticMarkup(createElement(Reveal, { step: 0, at: 1 }, 'author'));
  const after = renderToStaticMarkup(createElement(Reveal, { step: 1, at: 1, effect: 'slam' }, 'author'));
  assert.match(before, /reveal-wait/);
  assert.match(before, /aria-hidden="true"/);
  assert.match(after, /reveal-slam/);
});
