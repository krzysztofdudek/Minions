import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, explainFailure } from './helpers.mjs';
import { lengthenRecord } from './Long record kit.mjs';
import { home, hubsText, startHub, stopHub, until } from './hub-drive-kit.mjs';
import { readEvents, sharedEventsDir } from '../lib/store.mjs';
import { Board, fold } from '../lib/state.mjs';
import { makeReader } from '../lib/reader.mjs';
import { makeLeadSender, LEAD_SEND } from '../lib/leadthread.mjs';
import { watchEvents } from '../lib/watch.mjs';
import { rootCtx } from '../lib/server.mjs';
import { localDir } from '../lib/store.mjs';

const ENTRIES = 100000;

// what fn does with the record: how many of its lines it parses, how many entries a board takes in, how often it opens an event file
async function work(fn) {
  const { parse } = JSON;
  const { apply } = Board.prototype;
  const { openSync } = fs;
  const done = { parsed: 0, applied: 0, opened: 0 };
  JSON.parse = function (text, ...rest) {
    const v = parse.call(this, text, ...rest);
    if (v && typeof v === 'object' && v.do && typeof v.n === 'number') done.parsed++;
    return v;
  };
  Board.prototype.apply = function (e) {
    done.applied++;
    return apply.call(this, e);
  };
  fs.openSync = function (file, ...rest) {
    if (String(file).endsWith('.jsonl')) done.opened++;
    return openSync.call(this, file, ...rest);
  };
  try {
    await fn();
  } finally {
    JSON.parse = parse;
    Board.prototype.apply = apply;
    fs.openSync = openSync;
  }
  return done;
}

test('a hub reads each entry of a board of 100,000 once, when it starts or after it is written, however many things ask about the board, and a look at a board with nothing new reads nothing', withEnv({}, async (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['watch', 'thread', 'thread-lead']);
  lengthenRecord(e.dir, ENTRIES);
  const env = e.env();
  const reader = makeReader({ env });
  let at = 0;
  const sent = [];
  const senders = [1, 2, 3].map(() => makeLeadSender({ env, now: () => at, boardOf: reader.board, send: async (_, thread, message) => (sent.push(message), { ok: true, said: '' }) }));
  const askAll = async () => {
    at += LEAD_SEND.idleLookMs + 1000;
    reader.wanted(e.dir);
    reader.sweep(e.dir);
    for (const s of senders) assert.deepEqual((await s.pass([e.dir])).length, 1);
    reader.board(e.dir);
  };
  const held = readEvents(e.dir).length;
  assert.ok(held >= ENTRIES);
  const start = await work(askAll);
  assert.deepEqual([start.parsed, start.applied], [held, held], 'the start reads every entry once');

  let known = held;
  for (let i = 1; i <= 3; i++) {
    // from the lead's own thread, so that no message waits for the lead to answer the one before
    e.ok(['ask', '--scope', 'once', `Question ${i}?`, '--context', 'It is not said.', '--option', 'a => the one', '--option', 'b => the other', '--recommend', '1', '--because', 'it is shorter', '--nothing-waits'], { env: { T3CODE_THREAD_ID: 'thread-lead' } });
    const now = readEvents(e.dir).length;
    assert.ok(now > known);
    const after = await work(askAll);
    assert.deepEqual([after.parsed, after.applied], [now - known, now - known], `write ${i}: only what it brought is read, and once`);
    known = now;
    const idle = await work(askAll);
    assert.deepEqual(idle, { parsed: 0, applied: 0, opened: 0 }, `after write ${i}: nothing new, nothing read`);
  }
  for (const i of [1, 2, 3]) assert.equal(sent.filter((m) => m.includes(`Question ${i}?`)).length, 1, `the askers saw question ${i}, and it was sent once`);
}));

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

// what a board answers from and what it keeps of its answers, which a fold does not give
const NOT_FOLDED = new Set(['memo', 'reqVisiting', 'tree', 'config', 'oracle', 'ender', 'landing', '_since']);

function sameBoard(got, events, when) {
  const want = fold(events);
  for (const part of new Set([...Object.keys(got), ...Object.keys(want)])) if (!NOT_FOLDED.has(part)) assert.deepEqual(got[part], want[part], `${part}, ${when}`);
}

test('a board that takes in what comes in parts, and is asked between them, is the board read whole, also when another clone\'s entry belongs before the last', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  const reader = makeReader({ env: e.env() });
  const ctx = rootCtx(e.dir);
  ctx.boardOf = reader.board;
  const step = (when) => {
    ctx.invalidate();
    assert.deepEqual(watchEvents(ctx).map((x) => x.key), watchEvents(rootCtx(e.dir)).map((x) => x.key), `what waits, ${when}`);
    sameBoard(reader.board(e.dir), readEvents(e.dir), when);
  };
  for (const total of [4000, 4007, 4100, 8000, 8001]) {
    lengthenRecord(e.dir, total, { tree: true });
    step(`at ${total} entries`);
  }
  e.ok(['set', 'product', 'none', '--words', 'the product is here']);
  step('after a command');
  e.ok(['ask', '--scope', 'once', 'Which one?', '--context', 'It is not said.', '--option', 'a => the one', '--option', 'b => the other', '--recommend', '1', '--because', 'it is shorter', '--nothing-waits']);
  step('after a question');
  assert.ok(watchEvents(ctx).some((x) => x.key.startsWith('owner:question:')), 'the board that grew answers with what came');
  const shared = sharedEventsDir(e.dir);
  fs.mkdirSync(shared, { recursive: true });
  fs.writeFileSync(path.join(shared, 'zzzzzzzz.jsonl'), `${JSON.stringify({ id: 'zzzzzzzz.1', n: 5000, at: readEvents(e.dir)[4999].at, by: 'lead', do: 'config', key: 'wip', value: 7 })}\n`);
  step('with an entry of another clone among the older ones');
  assert.equal(reader.board(e.dir).config.get('wip'), 7);
}));
