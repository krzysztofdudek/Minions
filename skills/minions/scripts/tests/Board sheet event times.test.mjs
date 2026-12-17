import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { withEnv } from './helpers.mjs';
import { pageContext } from './Page context kit.mjs';

test('the board sheet shows each of the board\'s last events on its own line, each with the time it happened', withEnv({ git: false }, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  for (const n of ['one', 'two', 'three']) e.ok(['add', `a ${n} idea`, '--kind', 'idea', '--plain', `The idea ${n}.`]);
  const board = e.json(['board']);
  const events = board.feed.slice(0, 20);
  assert.ok(events.length >= 3);
  const page = pageContext('index.html');
  page.STATE = board;
  vm.runInContext('S.M = { st: STATE }', page);
  const html = page.feedHtml({ st: board });
  const rows = [...html.matchAll(/<span class="wl-at"[^>]*>([^<]*)<\/span>/g)].map((m) => m[1]);
  assert.equal(rows.length, events.length);
  events.forEach((f, i) => assert.equal(rows[i], vm.runInContext(`clock(ms(${JSON.stringify(f.at)}), true)`, page), `the time on the line of event ${i + 1}`));
  assert.ok(rows.every((t) => /^\d{2}:\d{2}:\d{2}$/.test(t)));
}));
