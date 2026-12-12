import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { withEnv, commitFile, makeRepo, wtOf } from './helpers.mjs';
import { tick, runner } from './engine-kit.mjs';

// the record keeps each command, so the words the probe waits for are spelled apart in it: spelled whole, the probe would pass at once.
const readsRecord = (words) => `node -e "const fs = require('fs'); const d = process.argv[1] + '/.minions/events'; let t = ''; for (const f of fs.readdirSync(d)) t += fs.readFileSync(d + '/' + f, 'utf8'); process.exit(t.includes([${words.split(' ').map((w) => `'${w}'`).join(', ')}].join(' ')) ? 0 : 1);" {root}`;

function setup(e) {
  e.ok(['init', 'the goal', '--words', 'go', '--check', 'fast=node -e 0']);
  e.ok(['set', 'runner.worker.cmd', runner(e, 'worker.mjs', 'process.exit(0)\n'), '--words', 'use the script']);
  e.ok(['tag', 'feature:work', '--title', 'The work', '--words', 'the work is on']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['engine', 'on', '--words', 'drive']);
  // no interval gate may run the probe here: the test must see the engine's own pass over checking cards run it
  e.ok(['set', 'probes.when', 'landing', '--words', 'probes at landings only']);
}

function land(e, card, batch, file) {
  e.ok(['add', `card ${card}`, '--c', '[run] green', '--area', `a${card}`, '--words', 'w']);
  e.ok(['dispatch', String(card)]);
  const wt = e.json(['show', batch]).worktree;
  commitFile(wt, file, 'x\n', `${card}: ${file}`);
  return e.ok(['report', batch, '--done', 'all'], { cwd: wt });
}

const column = (e, card) => e.json(['show', String(card)]).column;
const runsOf = (e, cmd) => e.events().filter((x) => x.do === 'run' && x.cmd === cmd).length;

test('a red probe of a checking card runs again when the record changes, and the card leaves checking without a landing', withEnv({}, (e) => {
  setup(e);
  land(e, 1, 'B1', 'fix.txt');
  e.ok(['add', 'other', '--c', '[see] other work', '--words', 'make other']);
  const cmd = readsRecord('fixed by an edit');
  e.ok(['probe', '1', cmd]);
  assert.equal(column(e, 1), 'checking');
  const before = runsOf(e, cmd);
  const landings = e.events().filter((x) => x.do === 'batch.land').length;

  e.ok(['edit', '2', '--title', 'fixed by an edit']);
  assert.equal(column(e, 1), 'checking');
  tick(e);

  assert.equal(column(e, 1), 'done');
  assert.equal(runsOf(e, cmd), before + 1);
  assert.equal(e.events().filter((x) => x.do === 'batch.land').length, landings);
}));

test('a probe that stays red runs once for each change of the record, not on every engine round', withEnv({}, (e) => {
  setup(e);
  land(e, 1, 'B1', 'fix.txt');
  e.ok(['add', 'other', '--c', '[see] other work', '--words', 'make other']);
  const cmd = readsRecord('never written');
  e.ok(['probe', '1', cmd]);
  assert.equal(column(e, 1), 'checking');

  tick(e);
  const once = runsOf(e, cmd);
  tick(e);
  tick(e);
  assert.equal(runsOf(e, cmd), once);
  assert.equal(column(e, 1), 'checking');

  e.ok(['edit', '2', '--title', 'still not written']);
  tick(e);
  assert.equal(runsOf(e, cmd), once + 1);
  assert.equal(column(e, 1), 'checking');
}));

test('a red probe of a checking card in a second repository runs again too: one mark of the last look does not serve every repository', withEnv({}, (e) => {
  setup(e);
  const other = makeRepo(path.join(e.base, 'other'));
  e.ok(['repo', 'add', 'other', other]);
  land(e, 1, 'B1', 'fix.txt');
  e.ok(['add', 'other page', '--c', '[run] the other page is in the repository', '--area', 'ui', '--repo', 'other', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '2']));
  commitFile(wt, 'other.txt', 'x\n', '2: other.txt');
  e.ok(['report', 'B2', '--done', 'all'], { cwd: wt });
  e.ok(['add', 'other', '--c', '[see] other work', '--words', 'make other']);
  const cmd = readsRecord('fixed by an edit');
  e.ok(['probe', '1', cmd]);
  e.ok(['probe', '2', cmd]);
  assert.equal(column(e, 1), 'checking');
  assert.equal(column(e, 2), 'checking');

  e.ok(['edit', '3', '--title', 'fixed by an edit']);
  tick(e);

  assert.equal(column(e, 1), 'done');
  assert.equal(column(e, 2), 'done');
}));
