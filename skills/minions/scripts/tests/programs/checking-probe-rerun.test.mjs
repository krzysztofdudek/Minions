import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, commitFile, makeRepo, wtOf } from '../board.mjs';
import { tick, runner } from '../engine-kit.mjs';

// a probe that passes once the test writes this file: a change of the record alone does not turn it green, so only a new run can
const waitsFor = (e, name) => `node -e "process.exit(require('fs').existsSync(process.argv[1]) ? 0 : 1)" "${path.join(e.base, name).split(path.sep).join('/')}"`;
const write = (e, name) => fs.writeFileSync(path.join(e.base, name), '');

function setup(e) {
  e.board('the goal', e.passing('node -e 0'));
  e.ok(['set', 'runner.worker.cmd', runner(e, 'worker.mjs', 'process.exit(0)\n'), '--words', 'use the script']);
  e.ok(['tag', 'feature:work', '--title', 'The work', '--words', 'the work is on']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['engine', 'on', '--words', 'drive']);
}

function land(e, k, batch, file) {
  const card = e.card(`card ${k}`, '[run] green', ['--area', `a${k}`, '--words', 'w']);
  e.ok(['dispatch', String(card)]);
  const wt = e.json(['show', batch]).worktree;
  commitFile(wt, file, 'x\n', `${card}: ${file}`);
  e.ok(['report', batch, '--done', 'all'], { cwd: wt });
  return card;
}

// work whose title a test edits to change the record: it changes no product, so it has words of its own
const other = (e) => e.matter('other', ['--c', '[see] other work', '--words', 'make other']);

const column = (e, card) => e.json(['show', String(card)]).column;
const runsOf = (e, cmd) => e.json(['list', 'runs']).runs.filter((r) => r.check === 'probe' && e.thing(r.label).cmd === cmd).length;
const landings = (e) => e.json(['list', 'batches', '--all']).batches.filter((b) => b.state === 'landed').length;

test('a red probe of a checking card runs again when the record changes, and the card leaves checking without a landing', withEnv({}, (e) => {
  setup(e);
  const card = land(e, 1, 'B1', 'fix.txt');
  const matter = other(e);
  const cmd = waitsFor(e, 'fixed');
  e.ok(['probe', String(card), cmd]);
  assert.equal(column(e, card), 'checking');
  const before = runsOf(e, cmd);
  const landed = landings(e);

  write(e, 'fixed');
  e.ok(['edit', String(matter), '--title', 'fixed by an edit']);
  assert.equal(column(e, card), 'checking');
  tick(e);

  assert.equal(column(e, card), 'done');
  assert.equal(runsOf(e, cmd), before + 1);
  assert.equal(landings(e), landed);
}));

test('a probe that stays red runs once for each change of the record, not on every engine round', withEnv({}, (e) => {
  setup(e);
  const card = land(e, 1, 'B1', 'fix.txt');
  const matter = other(e);
  const cmd = waitsFor(e, 'never written');
  e.ok(['probe', String(card), cmd]);
  assert.equal(column(e, card), 'checking');

  tick(e);
  const once = runsOf(e, cmd);
  tick(e);
  tick(e);
  assert.equal(runsOf(e, cmd), once);
  assert.equal(column(e, card), 'checking');

  e.ok(['edit', String(matter), '--title', 'still not written']);
  tick(e);
  assert.equal(runsOf(e, cmd), once + 1);
  assert.equal(column(e, card), 'checking');
}));

test('a red probe of a checking card in a second repository runs again too: one mark of the last look does not serve every repository', withEnv({}, (e) => {
  setup(e);
  const repo = makeRepo(path.join(e.base, 'other'));
  e.ok(['repo', 'add', 'other', repo]);
  const first = land(e, 1, 'B1', 'fix.txt');
  const second = e.card('other page', '[run] the other page is in the repository', ['--area', 'ui', '--repo', 'other', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', String(second)]));
  commitFile(wt, 'other.txt', 'x\n', `${second}: other.txt`);
  e.ok(['report', 'B2', '--done', 'all'], { cwd: wt });
  const matter = other(e);
  const cmd = waitsFor(e, 'fixed');
  e.ok(['probe', String(first), cmd]);
  e.ok(['probe', String(second), cmd]);
  assert.equal(column(e, first), 'checking');
  assert.equal(column(e, second), 'checking');

  write(e, 'fixed');
  e.ok(['edit', String(matter), '--title', 'fixed by an edit']);
  tick(e);

  assert.equal(column(e, first), 'done');
  assert.equal(column(e, second), 'done');
}));
