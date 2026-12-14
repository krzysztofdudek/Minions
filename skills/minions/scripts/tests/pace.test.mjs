import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { withEnv, script, pagePiece, PROCESSES } from './helpers.mjs';
import { testClock } from '../lib/clock.mjs';

const HOUR = 60 * 60 * 1000;
const PAGE = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'page', 'index.html'), 'utf8').replace(/\r\n/g, '\n');

// the owner ticks the card's own criterion and declares it done
const finish = (e, no, words = 'tak') => {
  e.ok(['tick', String(no), '--words', words]);
  e.ok(['done', String(no), '--note', 'checked by hand']);
};

// the wall's own code, run on a board's state outside a browser
function wall(st) {
  const code = PAGE.slice(PAGE.indexOf('const WL_PERIODS = '), PAGE.indexOf('const OPEN_RE = '));
  const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const cap = (s) => String(s).charAt(0).toUpperCase() + String(s).slice(1);
  const S = {};
  const storage = { getItem: () => 'day', setItem: () => {} };
  const pieces = ['itemName', 'itemTitle', 'buildModel', 'ownItem', 'stopItems', 'sessionLeads', 'viaWord', 'dayIntakeHtml'].filter((n) => !code.includes(`function ${n}(`)).map((n) => pagePiece(PAGE, n)).join('\n');
  const W = new Function('S', 'esc', 'cap', 'localStorage', 'location', 'prName', 'thingsOnYou', 'loopName', 'connWords', 'clock', 'ms', 'boardSheet', 'cardPlace', 'go',
    `${pieces}\n${code}\nS.M = buildModel(S.st);\nreturn { WL, wlData, vWallHome };`);
  S.st = st;
  return W(S, esc, cap, storage, { pathname: '/' }, (u) => u, () => 0, () => 'board', () => '', () => '00:00', (x) => Date.parse(x), () => '', () => ({}), () => {});
}

test('pace: one command gives the open cards per column and the cards done and filed in the last 3, 12 and 24 hours of the whole board', { skip: PROCESSES && 'the clock lives in the memory of the test process' }, withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  try {
    e.ok(['add', 'filed at the start', '--c', '[owner] it works', '--words', 'tak']);
    e.ok(['add', 'finished at the start', '--c', '[owner] it works', '--words', 'tak']);
    e.ok(['add', 'a requirement', '--kind', 'requirement', '--plain', 'The shop opens.', '--c', '[owner] the shop opens', '--words', 'tak']);
    finish(e, 2);
    testClock.shift(4 * HOUR);
    e.ok(['add', 'filed four hours later', '--c', 'works', '--words', 'tak, i to też']);
    finish(e, 1, 'tak, ta też działa');

    const at4 = e.json(['pace']);
    assert.deepEqual(at4.open, { ideas: 0, considering: 0, ready: 1, owner: 0, doing: 0, checking: 0, parked: 0 });
    assert.deepEqual(at4.done, { 3: 1, 12: 2, 24: 2 });
    assert.deepEqual(at4.filed, { 3: 1, 12: 3, 24: 3 });

    testClock.shift(10 * HOUR);
    const at14 = e.json(['pace']);
    assert.deepEqual(at14.done, { 3: 0, 12: 1, 24: 2 });
    assert.deepEqual(at14.filed, { 3: 0, 12: 1, 24: 3 });

    testClock.shift(12 * HOUR);
    const at26 = e.json(['pace']);
    assert.deepEqual(at26.done, { 3: 0, 12: 0, 24: 1 });
    assert.deepEqual(at26.filed, { 3: 0, 12: 0, 24: 1 });
    assert.equal(e.ok(['pace']).trimEnd(), at26.text);
    assert.match(at26.text, /^Open: ideas 0 · considering 0 · ready 1 · owner 0 · doing 0 · checking 0 · parked 0 \| last 3 h: 0 done, 0 filed · last 12 h: 0 done, 0 filed · last 24 h: 1 done, 1 filed$/);
  } finally {
    testClock.reset();
  }
}));

test('pace: with a tag, the same figures count only the cards that carry that tag', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['add', 'tagged', '--c', 'works', '--tag', 'feature:x', '--words', 'tak']);
  e.ok(['add', 'untagged', '--c', 'works', '--words', 'tak']);
  const tagged = e.json(['pace', '--tag', 'feature:x']);
  assert.equal(tagged.tag, 'feature:x');
  assert.equal(tagged.open.ready, 1);
  assert.deepEqual(tagged.filed, { 3: 1, 12: 1, 24: 1 });
  assert.equal(e.json(['pace']).open.ready, 2);
  assert.match(e.ok(['pace', '--tag', 'feature:x']), /^Open in feature:x: /);
}));

test('pace: the board page starts its wall with the same line the command prints', withEnv({}, (e) => {
  e.ok(['init', 'a shop that sells', '--check', `fast=${script(e, 'check.mjs', 'process.exit(0)\n')}`, '--words', 'tak']);
  e.ok(['add', 'money is right', '--kind', 'requirement', '--plain', 'Every amount the shop shows adds up to the cent.', '--c', '[owner] every amount adds up', '--words', 'tak']);
  e.ok(['add', 'a card', '--c', 'works', '--words', 'tak']);
  const st = e.json(['board']);
  const line = e.ok(['pace']).trimEnd();
  assert.equal(st.pace.text, line);
  const W = wall(st);
  W.WL.period = 'day';
  const D = W.wlData();
  assert.ok(D, 'the board has a tree');
  assert.ok(W.vWallHome(D).startsWith(`<p class="wl-sub" data-k="wl-pace">${line}</p>`));
}));
