import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, yesterday, beforeTracing } from './helpers.mjs';
import { readEvents, damagedLines } from '../lib/store.mjs';
import { fold, Board } from '../lib/state.mjs';
import { planChanges } from '../lib/planchanges.mjs';

const build = (e) => planChanges(fold(readEvents(e.dir)));
const of = (ch, no) => ch.cards.find((c) => c.no === no);
const writerFile = (e) => path.join(e.dir, '.minions', 'events', `${fs.readFileSync(path.join(e.dir, '.minions', 'local', 'writer'), 'utf8').trim()}.jsonl`);

test('each build after a change compares with the board as it stood at the moment, also when the moment moves', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  beforeTracing(e);
  e.ok(['add', 'Print the invoice', '--c', '[see] it prints', '--words', 'w']);
  e.ok(['add', 'A dark theme', '--kind', 'idea', '--plain', 'The page glares at night.']);
  yesterday(e);
  assert.deepEqual(build(e).cards, []);
  e.ok(['edit', '1', '--title', 'Print the invoice on paper', '--words', 'on paper']);
  assert.equal(of(build(e), 1).was.title, 'Print the invoice');
  e.ok(['edit', '1', '--title', 'Print the invoice twice', '--words', 'twice']);
  e.ok(['accept', '2', '--words', 'take it']);
  const ch = build(e);
  assert.equal(of(ch, 1).was.title, 'Print the invoice');
  assert.deepEqual(of(ch, 1).diff, ['- title: Print the invoice', '+ title: Print the invoice twice']);
  assert.deepEqual(of(ch, 2).states, ['accepted']);
  assert.equal(of(ch, 2).was.word, 'idea');
  yesterday(e);
  assert.deepEqual(build(e).cards, [], 'once the edits lie before the moment, the board they made is the one compared with');
  e.ok(['edit', '1', '--title', 'Print it', '--words', 'just print it']);
  assert.equal(of(build(e), 1).was.title, 'Print the invoice twice');
}));

test('damaged lines stay right while the record grows, and after a file is mended or replaced', withEnv({ git: false }, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  beforeTracing(e);
  const file = writerFile(e);
  const name = `events/${path.basename(file)}`;
  assert.deepEqual(damagedLines(e.dir), []);
  fs.appendFileSync(file, '{"broken\n');
  assert.deepEqual(damagedLines(e.dir), [{ file: name, line: 2 }]);
  e.ok(['add', 'after it', '--c', '[see] ok', '--words', 'w']);
  e.ok(['add', 'and another', '--c', '[see] ok', '--words', 'w']);
  assert.deepEqual(damagedLines(e.dir), [{ file: name, line: 2 }]);
  fs.appendFileSync(file, '{"half');
  assert.deepEqual(damagedLines(e.dir), [{ file: name, line: 2 }, { file: name, line: 5 }], 'a line still without its end is read as it stands');
  fs.appendFileSync(file, ' written\n');
  assert.deepEqual(damagedLines(e.dir), [{ file: name, line: 2 }, { file: name, line: 5 }]);
  const lines = fs.readFileSync(file, 'utf8').split('\n');
  fs.writeFileSync(file, lines.filter((l, i) => i !== 1 && i !== 4).join('\n'));
  assert.deepEqual(damagedLines(e.dir), [], 'a mended, shorter file is read again whole');
  const now = fs.readFileSync(file, 'utf8');
  const first = now.indexOf('\n');
  fs.writeFileSync(file, '{' + 'x'.repeat(first - 1) + now.slice(first));
  fs.utimesSync(file, new Date(), new Date(Date.now() + 5000));
  assert.deepEqual(damagedLines(e.dir), [{ file: name, line: 1 }], 'a line changed in place, the size unchanged, is read again');
  fs.rmSync(file);
  fs.writeFileSync(file, now + '{"broken\n');
  assert.deepEqual(damagedLines(e.dir), [{ file: name, line: 4 }], 'a file replaced by another is read again whole');
}));

test('a later check of the damaged lines reads a record file from where the last check ended, not whole', withEnv({ git: false }, (e, t) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  beforeTracing(e);
  const dir = path.dirname(writerFile(e));
  assert.deepEqual(damagedLines(e.dir), []);
  e.ok(['add', 'after it', '--c', '[see] ok', '--words', 'w']);
  const whole = [];
  const read = fs.readFileSync;
  t.mock.method(fs, 'readFileSync', (file, ...rest) => {
    if (path.dirname(String(file)) === dir) whole.push(String(file));
    return read(file, ...rest);
  });
  assert.deepEqual(damagedLines(e.dir), []);
  assert.deepEqual(whole, [], 'a record file that only grew since the last check is not read whole again');
}));

test('a later build of the board state takes its owner\'s last look from the build before and folds it no second time', withEnv({}, (e, t) => {
  e.ok(['init', 'g', '--words', 'go']);
  beforeTracing(e);
  e.ok(['add', 'Print the invoice', '--c', '[see] it prints', '--words', 'w']);
  e.ok(['add', 'A dark theme', '--kind', 'idea', '--plain', 'The page glares at night.']);
  yesterday(e);
  e.ok(['edit', '1', '--title', 'Print the invoice on paper', '--words', 'on paper']);
  planChanges(fold(readEvents(e.dir)));
  const later = fold(readEvents(e.dir));
  const apply = Board.prototype.apply;
  let folded = 0;
  t.mock.method(Board.prototype, 'apply', function (ev) {
    folded++;
    return apply.call(this, ev);
  });
  assert.equal(of(planChanges(later), 1).was.title, 'Print the invoice');
  assert.equal(folded, 0, 'the owner\'s last look is folded by the build before, not by this one');
  e.ok(['add', 'Print the cover', '--c', '[see] it prints', '--words', 'the cover too']);
  const newer = fold(readEvents(e.dir));
  folded = 0;
  assert.equal(of(planChanges(newer), 1).was.title, 'Print the invoice');
  assert.equal(folded, 0, 'a record that grew after the owner\'s last look does not make the look fold again');
}));
