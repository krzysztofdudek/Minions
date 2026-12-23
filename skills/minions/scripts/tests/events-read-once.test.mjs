import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv } from './helpers.mjs';
import { readEvents, sharedEventsDir } from '../lib/store.mjs';
import { fold } from '../lib/state.mjs';
import { forgetProcessCaches } from '../lib/util.mjs';

function recordFile(e) {
  const dir = path.join(e.dir, '.minions', 'events');
  return path.join(dir, fs.readdirSync(dir).find((f) => f.endsWith('.jsonl')));
}

const lastOf = (file) => JSON.parse(fs.readFileSync(file, 'utf8').trimEnd().split('\n').at(-1));
const next = (ev, more = {}) => {
  const [writer, seq] = [ev.id.slice(0, ev.id.lastIndexOf('.')), Number(ev.id.slice(ev.id.lastIndexOf('.') + 1))];
  return { ...ev, id: `${writer}.${seq + 1}`, n: ev.n + 1, ...more };
};

function board(e) {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['add', 'a card', '--c', 'it works', '--words', 'w']);
  e.ok(['run', 'fast', '--cmd', 'node -e 0']);
  forgetProcessCaches();
  return recordFile(e);
}

test('a process that read the record sees what is appended after, a line only once it is whole, and a file rewritten or removed as it is now', withEnv({}, (e) => {
  const file = board(e);
  const first = readEvents(e.dir);
  const run = first.find((x) => x.do === 'run');
  const added = next(first.at(-1), { do: 'run', no: run.no + 1, tail: 'appended' });
  const line = JSON.stringify(added);
  fs.appendFileSync(file, line.slice(0, 20));
  assert.equal(readEvents(e.dir).length, first.length, 'half a line is not an event yet');
  fs.appendFileSync(file, line.slice(20) + '\n');
  const after = readEvents(e.dir);
  assert.equal(after.length, first.length + 1);
  assert.equal(after.at(-1).tail, 'appended');

  const text = fs.readFileSync(file, 'utf8').replace('"title":"a card"', '"title":"b card"');
  fs.writeFileSync(`${file}.tmp`, text);
  fs.renameSync(`${file}.tmp`, file);
  assert.equal(readEvents(e.dir).find((x) => x.do === 'card.add').title, 'b card', 'a file replaced in place is read again');

  const shared = sharedEventsDir(e.dir);
  fs.mkdirSync(shared, { recursive: true });
  const other = next(lastOf(file), { id: 'zzzzzzzz.1', do: 'run', no: run.no + 2, tail: 'from another clone' });
  fs.writeFileSync(path.join(shared, 'zzzzzzzz.jsonl'), `${JSON.stringify(other)}\n${JSON.stringify(added)}\n`);
  const both = readEvents(e.dir);
  assert.equal(both.length, first.length + 2, 'an event in both folders counts once');
  assert.equal(both.at(-1).tail, 'from another clone');
  fs.rmSync(path.join(shared, 'zzzzzzzz.jsonl'));
  assert.equal(readEvents(e.dir).length, first.length + 1, 'the events of a removed file are gone');
}));

test('the boards a process folds from the record it keeps are equal, and folding one leaves the record as it was read', withEnv({}, (e) => {
  board(e);
  e.ok(['tag', 'pay', '--title', 'Pay', '--words', 'w']);
  e.ok(['add', 'another card', '--c', 'it works too', '--tag', 'pay', '--words', 'w']);
  e.ok(['edit', '1', '--class', 'critical']);
  e.ok(['decide', 'never push', '--scope', 'lead', '--words', 'nie pushuj']);
  forgetProcessCaches();
  const events = readEvents(e.dir);
  assert.ok(events.every((x) => Object.isFrozen(x)), 'the events a process keeps cannot be changed by whoever reads them');
  const a = fold(events);
  const b = fold(readEvents(e.dir));
  assert.deepEqual([...b.cards.values()].map((c) => [c.no, c.title, c.tags]), [...a.cards.values()].map((c) => [c.no, c.title, c.tags]));
  forgetProcessCaches();
  assert.deepEqual(readEvents(e.dir), events, 'what a fresh read gives is what the kept record holds');
}));
