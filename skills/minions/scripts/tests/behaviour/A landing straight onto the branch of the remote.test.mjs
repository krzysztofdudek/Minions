import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { cloneRepo, git, script, withEnv } from '../board.mjs';
import { POSIX, hook, quoted, unhook } from '../Say kit.mjs';
import { ON_TRIAL, WORDS } from '../Shared present kit.mjs';
import { builds, holds, lands, reports, shopsWithTwoCards, tipOf } from '../Two shops kit.mjs';

const checkedBy = (e, m, code) => m.ok('set', 'checks.fast.cmd', script(e, 'moves.mjs', `import fs from 'node:fs';\nimport { execFileSync } from 'node:child_process';\n${code}`), ...WORDS);

test('a landing whose branch moved while it was checked is merged and checked again, and the third move leaves the batch for the next round with nobody asked', withEnv(ON_TRIAL, (e) => {
  const { one, code, cards: [opens, shuts] } = shopsWithTwoCards(e);
  const other = cloneRepo(code, path.join(e.base, 'other'));
  const left = path.join(e.base, 'left');
  checkedBy(e, one, `const left = Number(fs.readFileSync(${JSON.stringify(left)}, 'utf8'));
if (left) {
  fs.writeFileSync(${JSON.stringify(left)}, String(left - 1));
  const git = (...args) => execFileSync('git', ['-C', ${JSON.stringify(other)}, ...args]);
  git('pull', '-q');
  git('commit', '-q', '--allow-empty', '-m', 'another landing');
  git('push', '-q', 'origin', 'main');
}
`);
  fs.writeFileSync(left, '1');
  const said = lands(e, one, opens, 'opens.txt');
  assert.match(said, /^origin\/main moved while B1 was checked: merging again$/m);
  git(other, 'pull', '-q');
  assert.ok(holds(other, 'opens.txt'));
  assert.equal(git(other, 'log', '--format=%s', '--grep=another landing').split('\n').length, 1, 'the landing of the other one stays');

  fs.writeFileSync(left, '3');
  const wt = builds(one, shuts, 'shuts.txt');
  const r = reports(e, wt);
  assert.equal(r.code, 0, r.all);
  assert.match(r.all, /^B2 green, not landed: other machines landed on origin\/main three times while it was checked/m);
  assert.equal(one.json('show', 'B2').state, 'reported');
  assert.deepEqual(one.json('list', 'questions').questions, []);
  assert.ok(!holds(code, 'shuts.txt', 'main'));
  assert.match(one.ok('land', 'B2'), /^B2 landed at/m);
  assert.ok(holds(code, 'shuts.txt', 'main'));
}));

test('a push of a landing that the remote refuses says so in one sentence with the two ways out, and nothing lands', POSIX, withEnv(ON_TRIAL, (e) => {
  const { one, code, cards: [opens] } = shopsWithTwoCards(e);
  hook(code, 'pre-receive', 'echo "error: GH006: Protected branch update failed" >&2\nexit 1');
  const before = [tipOf(code), tipOf(one.shop)];
  const r = reports(e, builds(one, opens, 'opens.txt'));
  assert.match(r.all, /^B1 reported, not landed: origin refuses the push onto main \("error: GH006: Protected branch update failed"\), so either this machine gets the right to push there or the owner sends the work through pull requests; nothing is recorded$/m);
  assert.match(r.all, /land B1; or with the owner's words .* set deliver\.shop pr --words "<the owner's exact words>"/);
  assert.deepEqual([tipOf(code), tipOf(one.shop)], before);
  assert.equal(one.json('show', 'B1').state, 'reported');
  unhook(code, 'pre-receive');
  assert.match(one.ok('land', 'B1'), /^B1 landed at/m);
}));

test('a landing pushed to the remote and cut off before the record has it is recorded by the next one, once', POSIX, withEnv(ON_TRIAL, (e) => {
  const { origin, one, two, code, cards: [opens] } = shopsWithTwoCards(e);
  const wt = builds(one, opens, 'opens.txt');
  hook(code, 'post-receive', `mv ${quoted([origin, `${origin}.away`])}`);
  assert.doesNotMatch(reports(e, wt).all, /^B1 landed at/m);
  unhook(code, 'post-receive');
  fs.renameSync(`${origin}.away`, origin);
  const landed = tipOf(code);
  assert.ok(holds(code, 'opens.txt', 'main'));
  assert.match(one.ok('land', 'B1'), /found a landing of B1 that was not recorded: recorded it/);
  assert.equal(tipOf(code), landed, 'nothing is pushed twice');
  two.ok('sync');
  assert.equal(two.card(opens).column, 'checking');
}));
