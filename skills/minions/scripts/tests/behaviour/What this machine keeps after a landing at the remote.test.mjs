import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { commitFile, git, script, withEnv } from '../board.mjs';
import { ON_TRIAL, WORDS } from '../Shared present kit.mjs';
import { holds, lands, shopsWithTwoCards, tipOf } from '../Two shops kit.mjs';

test('the branch of this machine stays, with one line that says why, while its checkout has uncommitted changes or holds commits of its own', withEnv(ON_TRIAL, (e) => {
  const { one, code, cards: [opens, shuts] } = shopsWithTwoCards(e);
  const own = fs.readdirSync(one.shop).find((f) => f !== '.git');
  const text = fs.readFileSync(path.join(one.shop, own), 'utf8');
  fs.appendFileSync(path.join(one.shop, own), 'not committed\n');
  const before = tipOf(one.shop);
  assert.match(lands(e, one, opens, 'opens.txt'), /^main in .+ stays at [0-9a-f]{7}, behind origin\/main: it has uncommitted changes$/m);
  assert.equal(tipOf(one.shop), before);
  fs.writeFileSync(path.join(one.shop, own), text);
  commitFile(one.shop, 'mine.txt', 'mine\n', 'mine');
  assert.match(lands(e, one, shuts, 'shuts.txt'), /^main in .+ stays at [0-9a-f]{7}, behind origin\/main: it holds commits origin\/main lacks$/m);
  assert.ok(!holds(code, 'mine.txt', 'main'), 'they are not pushed along');
}));

test('work in the target checkout starts from what the remote holds and its landing goes there', withEnv(ON_TRIAL, (e) => {
  const { one, two, code, cards: [opens, shuts] } = shopsWithTwoCards(e);
  lands(e, one, opens, 'opens.txt');
  two.ok('dispatch', '--here', String(shuts));
  assert.ok(fs.existsSync(path.join(two.shop, 'opens.txt')));
  commitFile(two.shop, 'shuts.txt', 'it does\n', 'shuts');
  assert.match(e.ok(['report', 'B1', '--done', 'all'], { cwd: two.shop, env: { MINIONS_ROOT: two.dir } }), /^B1 landed at/m);
  assert.equal(tipOf(code), tipOf(two.shop));
}));

test('the CI of the branch a landing went onto is followed after the landing, and nothing is pushed to a CI branch', withEnv(ON_TRIAL, (e) => {
  const { one, code, cards: [opens] } = shopsWithTwoCards(e);
  one.ok('set', 'push.branch', 'next', ...WORDS);
  one.ok('set', 'push.ci', script(e, 'ci.mjs', "process.stdout.write(JSON.stringify({ state: 'passed' }));\n"), ...WORDS);
  lands(e, one, opens, 'opens.txt');
  one.ok('next');
  assert.match(one.ok('health'), new RegExp(`${tipOf(code).slice(0, 7)} pushed to origin/main · CI green`));
  assert.equal(git(code, 'for-each-ref', '--format=%(refname:short)', 'refs/heads'), 'main');
}));
