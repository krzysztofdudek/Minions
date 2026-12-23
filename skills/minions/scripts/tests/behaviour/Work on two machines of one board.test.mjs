import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { commitFile, git, makeRepo, script, withEnv, wtOf } from '../board.mjs';
import { cloneRepo } from '../helpers.mjs';
import { ON_TRIAL, WORDS, sharedBoard } from '../Shared present kit.mjs';

// two machines of one board, each with a clone of the repository its cards land in, and a check that says whether the door opens and whether it shuts
function twoShops(e) {
  const { machines: [one, two], there } = sharedBoard(e);
  const code = makeRepo(path.join(e.base, 'code'));
  for (const m of [one, two]) {
    m.shop = cloneRepo(code, path.join(e.base, `shop of ${m.name}`));
    m.ok('repo', 'add', 'shop', m.shop);
  }
  const lists = script(e, 'lists.mjs', "import fs from 'node:fs';\nfor (const what of ['opens', 'shuts']) console.log(`${fs.existsSync(`${what}.txt`) ? 'passed' : 'failed'} the door ${what}`);\n");
  one.ok('set', 'product', 'shop', ...WORDS);
  one.ok('set', 'checks.fast.cmd', script(e, 'fast.mjs', "import fs from 'node:fs';\nprocess.exit(fs.existsSync('opens.txt') ? 0 : 1);\n"), ...WORDS);
  one.ok('set', 'checks.fast.outcomes', `command ${lists}`, ...WORDS);
  return { one, two, there };
}

// the card built, reported and landed on this machine, on the code of the shop as it stands there
function lands(e, m, no, file) {
  const wt = wtOf(m.ok('dispatch', String(no)));
  commitFile(wt, file, 'it does\n', file);
  assert.match(e.ok(['report', `B${/-B(\d+)/.exec(path.basename(wt))[1]}`, '--done', 'all'], { cwd: wt }), new RegExp(`landed at .*cards ${no} done`));
}

const check = (e, m) => e.run(['run', 'fast'], { cwd: m.shop, env: { MINIONS_ROOT: m.dir } });
const columns = (m) => Object.fromEntries(m.json('list', 'cards').cards.map((c) => [c.no, c.column]));
const doneWhen = (m, no) => m.ok('show', String(no)).split('\n').filter((line) => /^ +\d\. /.test(line)).map((line) => line.trim());

test('a machine reads the board after a check and a landing of another one, and goes on with a check and a landing of its own', withEnv(ON_TRIAL, (e) => {
  const { one, two, there } = twoShops(e);
  const door = e.leaf('The door works', ['[run:fast] it opens', '[run:fast] it shuts'], [], { cwd: one.dir });
  one.ok('probe', String(door), '--test', 'the door opens', '--criterion', '1');

  assert.match(check(e, one).all, /filed card 3 for "the door opens"/);
  two.ok('sync');
  assert.deepEqual(columns(two), columns(one));
  assert.match(doneWhen(two, door)[0], /^1\. failed: .*"the door opens" failed in a run of \d{4}-\d\d-\d\d on the target at [0-9a-f]{7} · not met while defect 3 is open on it$/);

  lands(e, one, 3, 'opens.txt');
  git(two.shop, 'pull', '-q', one.shop, 'main');
  two.ok('sync');
  assert.match(doneWhen(two, door)[0], /^1\. seen: .*"the door opens" of fast passed in a run of \d{4}-\d\d-\d\d on the target at [0-9a-f]{7}$/);
  assert.match(two.ok('show', '3'), /^batch of \S+, act \d+, commit [0-9a-f]{40}: it lies on the machine that made it$/m);
  for (const said of [two.ok('next'), two.ok('show', '3'), two.ok('show', String(door))]) assert.doesNotMatch(said, /null|undefined/);

  assert.match(check(e, two).all, /^R1 fast green/m);
  assert.equal(columns(two)[3], 'done');
  two.ok('probe', String(door), '--test', 'the door shuts', '--criterion', '2');
  two.ok('add', '--under', `${door}.2`, ...WORDS);
  lands(e, two, 4, 'shuts.txt');
  assert.deepEqual(columns(two), { 1: 'delivered', [door]: 'delivered', 3: 'done', 4: 'done' });

  git(one.shop, 'pull', '-q', two.shop, 'main');
  one.ok('sync');
  assert.deepEqual(doneWhen(one, door).map((line) => line.slice(0, 7)), ['1. seen', '2. seen']);
  assert.match(check(e, one).all, /^R\d+ fast green/m);
  assert.deepEqual(columns(one), columns(two));
  two.ok('sync');
  assert.equal(one.tip(), there());
  assert.equal(two.tip(), there());
}));
