import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, commitFile, git } from '../board.mjs';
import { world, onMachine } from '../sync-kit.mjs';

const WORDS = ['--words', 'go'];
const number = (out) => out.match(/^(\S+) (?:ready|agreed|ideas)/m)[1];
const held = (m) => /^not ready: .*not proven/m.test(m.run(['gate']).all);

test('words over an open defect hold on every machine of a shared board, and over no defect filed after them', withEnv({ git: false }, (e) => {
  const w = world(e);
  const one = onMachine(e, w.one.m, 'Mac');
  const two = onMachine(e, w.two.m, 'Desk');
  one.ok(['set', 'product', 'Workspace', ...WORDS]);
  one.ok(['set', 'deliver', 'push', ...WORDS]);
  const top = number(one.ok(['add', 'the shop', '--kind', 'requirement', '--plain', 'p.', ...WORDS]));
  const req = number(one.ok(['add', 'invoices add up', '--kind', 'requirement', '--from', top, '--plain', 'p.', '--c', '[see] the total adds up', ...WORDS]));
  const card = number(one.ok(['add', '--under', `${req}.1`, ...WORDS]));
  const start = git(w.one.dir, 'rev-parse', 'HEAD');
  commitFile(w.one.dir, 'total.txt', 't\n', 'the total');
  one.ok(['land', '--here', card, '--since', start]);
  one.ok(['see', req, '--note', 'ok', '--by', 'Ann']);
  one.ok(['sync']);
  git(w.one.dir, 'push', '-q');
  git(w.two.dir, 'pull', '-q', '--no-rebase');
  two.ok(['sync']);

  const defect = (m) => m.ok(['add', '--kind', 'defect', '--under', `${req}.1`, '--again', '--probe', 'false', ...WORDS]);
  defect(two);
  assert.ok(held(two));
  two.run(['gate', '--over', ...WORDS]);
  assert.ok(!held(two));
  one.ok(['sync']);
  assert.ok(!held(one), one.run(['gate']).all);
  defect(one);
  assert.ok(held(one));
  two.ok(['sync']);
  assert.ok(held(two));
}));
