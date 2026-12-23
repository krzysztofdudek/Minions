import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { git, withEnv } from '../board.mjs';

const TRIAL = 'MINIONS_TEST_PRESENT';
const onTrial = { env: { [TRIAL]: '1' } };
const recordOf = (dir) => path.join(dir, '.minions', 'record');
const namesUnder = (dir) => fs.readdirSync(dir, { recursive: true }).map(String);

test('a board made with the variable of the tests keeps what stands in its own store, and no file of its past', withEnv(onTrial, (e) => {
  e.board('ship it');
  const no = e.card('the list is sorted', 'the names stand in order [see]');
  assert.match(e.ok(['show', String(no)]), /the list is sorted/);
  assert.match(e.ok(['next']), /ship it/);
  assert.ok(fs.statSync(recordOf(e.dir)).isDirectory());
  assert.ok(!fs.existsSync(path.join(e.dir, '.minions', 'events')));
  assert.deepEqual(namesUnder(path.join(e.dir, '.minions')).filter((name) => /\bevents\b/.test(name)), []);
}));

test('each act is one write of the record with who, when and what, and a command that is refused writes none', withEnv(onTrial, (e) => {
  e.board('ship it');
  const count = () => Number(git(recordOf(e.dir), 'rev-list', '--count', '--all'));
  const before = count();
  const no = String(e.matter('paint the door'));
  assert.ok(count() > before);
  const after = count();
  assert.notEqual(e.run(['drop', no]).code, 0);
  assert.equal(count(), after);
  assert.ok(e.wrote(() => e.ok(['drop', no, '--why', 'the door is gone', '--words', 'drop it'])));
  assert.equal(count(), after + 1);
  assert.match(git(recordOf(e.dir), 'log', '--all', '-1', '--format=%B'), /drop it/);
}));

test('the variable of the tests is refused with a sentence on a board that is no trial, and nothing is written there', withEnv({}, (e) => {
  e.board('ship it');
  for (const args of [['next'], ['add', 'paint the door', '--plain', 'The door is painted.']]) {
    let r;
    assert.ok(!e.wrote(() => (r = e.run(args, { env: { [TRIAL]: '1' } }))));
    assert.notEqual(r.code, 0);
    assert.match(r.all, /MINIONS_TEST_PRESENT is set, which is only for boards made to try a new form of the record/);
  }
  assert.ok(!fs.existsSync(recordOf(e.dir)));
}));

test('a board made without the variable keeps the entries of its past and has no store of what stands', withEnv({}, (e) => {
  e.board('ship it');
  e.matter('paint the door');
  assert.ok(fs.statSync(path.join(e.dir, '.minions', 'events')).isDirectory());
  assert.ok(!fs.existsSync(recordOf(e.dir)));
}));

test('a trial board is not synced, with a sentence that says why', withEnv(onTrial, (e) => {
  e.board('ship it');
  const r = e.run(['sync']);
  assert.notEqual(r.code, 0);
  assert.match(r.all, /nothing carries such a record to another machine yet; nothing is synced/);
}));
