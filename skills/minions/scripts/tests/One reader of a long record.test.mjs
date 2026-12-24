import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { withEnv, explainFailure } from './helpers.mjs';
import { lengthenRecord } from './Long record kit.mjs';
import { home, hubsText, startHub, stopHub, until } from './hub-drive-kit.mjs';
import { makeReader } from '../lib/reader.mjs';
import { localDir } from '../lib/store.mjs';

const ENTRIES = 100000;

test('the hub answers while it reads a board of 100,000 entries for the first time', withEnv({}, explainFailure(async (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  lengthenRecord(e.dir, ENTRIES);
  const h = home(e, 'machine', { hub: { find: [e.dir] } });
  // the hub writes it once it has read the whole board
  const read = () => fs.existsSync(localDir(e.dir, 'log', 'swept'));
  const hub = await startHub(e, h);
  try {
    const answers = [];
    for (const p of ['/ping', '/']) answers.push((await fetch(new URL(p, hub.url))).status);
    assert.equal(read(), false, 'the answers came before the board was read');
    assert.deepEqual(answers, [200, 404]);
    await until(() => `the hub reads the board\n${hubsText([{ name: 'one', ...hub }])}`, read);
  } finally {
    await stopHub(e, h, hub.child);
  }
})));

// how many texts of the record fn turns into things of a board
function parsed(fn) {
  const { parse } = JSON;
  let count = 0;
  JSON.parse = function (...args) {
    count += 1;
    return parse.apply(this, args);
  };
  try {
    fn();
  } finally {
    JSON.parse = parse;
  }
  return count;
}

test('a hub reads a board once when it starts and once after each write, however many things ask about it, and a look at a board with nothing new reads nothing', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  lengthenRecord(e.dir, 4000);
  const reader = makeReader({ env: e.env() });
  const asks = () => {
    reader.wanted(e.dir);
    reader.sweep(e.dir);
    return reader.board(e.dir);
  };
  let board;
  const first = parsed(() => { board = asks(); });
  assert.ok(first > 100, `${first} texts of a board of 4,000 entries`);
  assert.equal(parsed(() => { for (let i = 0; i < 5; i++) assert.equal(asks(), board); }), 0);
  e.ok(['add', 'filed later', '--c', '[run] there', '--area', 'a', '--words', 'w']);
  const again = parsed(() => { board = asks(); });
  assert.ok([...board.cards.values()].some((c) => c.title === 'filed later'));
  assert.ok(again <= first + 10, `${again} texts after one write, ${first} at the start`);
  assert.equal(parsed(() => { for (let i = 0; i < 5; i++) assert.equal(asks(), board); }), 0);
}));
