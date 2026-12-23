import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, commitFile, git, wtOf } from '../board.mjs';
import { rootCtx } from '../../lib/server.mjs';
import { standsOn } from '../../lib/live.mjs';

function setup(e) {
  const chk = script(e, 'check.mjs', 'process.exit(0)\n');
  e.board('the goal of the board', ['--check', `fast=${chk}`]);
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
  const card = String(e.card('make it', 'it works', ['--area', 'a']));
  const out = e.ok(['dispatch', card]);
  const wt = wtOf(out);
  const branch = git(wt, 'branch', '--show-current');
  commitFile(wt, 'a.txt', 'a\n', 'add a');
  return { wt, branch, card };
}

function removeWork(e, { wt, branch }) {
  git(e.dir, 'worktree', 'remove', '--force', wt);
  git(e.dir, 'branch', '-D', branch);
}

function tryArgs(out) {
  const line = out.match(/^try: \S+ (cancel B1 --why "([^"]+)")$/m);
  assert.ok(line, `a try line that cancels B1 in:\n${out}`);
  return ['cancel', 'B1', '--why', line[2]];
}

test('a refused report, done or takeover of a batch whose working copy and branch are gone says what is wrong and gives a cancel that runs, and exits 1; next and the board page offer that cancel, not a takeover', withEnv({}, (e) => {
  const work = setup(e);
  removeWork(e, work);
  fs.mkdirSync(path.join(e.dir, '.minions', 'local', 'inbox'), { recursive: true });
  fs.writeFileSync(path.join(e.dir, '.minions', 'local', 'inbox', 'B1.json'), JSON.stringify({ cards: { [work.card]: 'done' } }));
  const gone = new RegExp(`its working copy ${work.wt.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} and its branch ${work.branch} are gone`);
  const tries = [];
  for (const args of [['report', 'B1'], ['done', work.card], ['takeover', 'B1', '--hand', '--why', 'fresh worker']]) {
    const r = e.run(args);
    assert.equal(r.code, 1, `${args.join(' ')} exits 1:\n${r.all}`);
    assert.match(r.all, gone, args.join(' '));
    assert.doesNotMatch(r.all, /taken over by/, 'no takeover is recorded');
    tries.push(tryArgs(r.all));
  }
  e.ok(['set', 'stale', '0']);
  const next = e.ok(['next']);
  assert.match(next, new RegExp(`B1 \\(cards ${work.card}\\) gets no worker until you decide, and its working copy .* are gone, and its work with them: no worker can take it over; cancel it, and its cards go back to Ready → \\S+ cancel B1 --why "its working copy and branch are gone"\\n`));
  assert.doesNotMatch(next, /takeover B1/);
  const page = standsOn(rootCtx(e.dir)).stale;
  assert.match(page[0].text, /^B1 is stale, and its working copy .* are gone/);
  assert.match(page[0].move, / cancel B1 --why "its working copy and branch are gone"$/);
  const out = e.ok(tries[0]);
  assert.match(out, new RegExp(`B1 cancelled: cards ${work.card} back in Ready`));
  e.ok(['done', work.card, '--note', 'made elsewhere']);
}));

test('a takeover of a batch whose working copy is gone but whose branch stays makes the working copy again from the branch', withEnv({}, (e) => {
  const work = setup(e);
  git(e.dir, 'worktree', 'remove', '--force', work.wt);
  const out = e.ok(['takeover', 'B1', '--hand', '--why', 'fresh worker']);
  assert.match(out, /B1 taken over by w1-2/);
  assert.match(out, /the worktree of B1 was gone: made it again at/);
  assert.ok(fs.existsSync(path.join(work.wt, 'a.txt')), 'the working copy holds the work of its branch');
}));

test('a brief of a batch whose working copy is gone but whose branch stays makes the working copy again, and its first line says so', withEnv({}, (e) => {
  const work = setup(e);
  git(e.dir, 'worktree', 'remove', '--force', work.wt);
  const out = e.ok(['brief', 'B1']);
  assert.match(out, /^the worktree of B1 was gone: made it again at /);
  assert.match(out, /^# Worker brief · batch B1$/m);
  assert.ok(fs.existsSync(path.join(work.wt, 'a.txt')), 'the working copy holds the work of its branch');
  assert.doesNotMatch(e.ok(['brief', 'B1']), /was gone/, 'a working copy that is there is not made again');
}));

test('a brief of a batch whose working copy and branch are both gone is refused, and makes no working copy', withEnv({}, (e) => {
  const work = setup(e);
  removeWork(e, work);
  const r = e.run(['brief', 'B1']);
  assert.equal(r.code, 1, r.all);
  assert.match(r.all, new RegExp(`B1 cannot be briefed: its worktree ${work.wt.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} and its branch ${work.branch} are gone`));
  assert.ok(!fs.existsSync(work.wt), 'no working copy is made from a branch that is gone');
}));

test('a refused brief of a batch whose working copy and branch are both gone offers the cancel, which runs', withEnv({}, (e) => {
  const work = setup(e);
  removeWork(e, work);
  const r = e.run(['brief', 'B1']);
  assert.equal(r.code, 1, r.all);
  assert.match(e.ok(tryArgs(r.all)), new RegExp(`B1 cancelled: cards ${work.card} back in Ready`));
}));
