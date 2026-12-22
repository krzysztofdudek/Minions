import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, script, git, commitFile, wtOf } from './helpers.mjs';

function landCard(e, no, change) {
  const out = e.ok(['dispatch', String(no)]);
  const batch = out.match(/^(B\d+) open: /m)[1];
  const wt = wtOf(out);
  change(wt);
  return { batch, out: e.run(['report', batch, '--done', 'all'], { cwd: wt }).all, wt };
}

test('a check that cannot start, on the merge as on the target, holds the batch as not run: it is never the batch\'s fault, and no defect is filed for it', { skip: process.platform === 'win32' && 'cmd.exe exits 1 for a missing program, as a failed check does' }, withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', 'fast=minions-no-such-tool-anywhere']);
  e.ok(['add', 'menu', '--c', '[run] green', '--area', 'ui', '--words', 'menu']);
  const b1 = landCard(e, 1, (wt) => commitFile(wt, 'menu.txt', 'menu\n', '1: menu'));
  assert.match(b1.out, /^B1 waits: fast not run, its command could not start: .*minions-no-such-tool-anywhere.* \(R\d+\); main was not touched; the check runs again at the next landing$/m);
  assert.equal(e.json(['show', 'B1']).state, 'reported');
  assert.deepEqual(e.json(['show', 'B1']).fails, []);
  assert.equal(e.events().filter((x) => x.do === 'card.add').length, 1);
  e.ok(['set', 'checks.fast.cmd', 'node -e 0', '--words', 'the tool is there']);
  assert.match(e.ok(['land', 'B1']), /^B1 landed at \w+ · fast green in /m);
}));

test('a check red on the target again while the defect filed for it is still open reuses that defect', withEnv({}, (e) => {
  const check = script(e, 'check.mjs', "import fs from 'node:fs';\nprocess.exit(fs.existsSync('broken.txt') ? 1 : 0);\n");
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${check}`]);
  e.ok(['add', 'menu', '--c', '[run] green', '--area', 'ui', '--words', 'menu']);
  commitFile(e.dir, 'broken.txt', 'x\n', 'someone breaks main');
  const b1 = landCard(e, 1, (wt) => commitFile(wt, 'menu.txt', 'menu\n', '1: menu'));
  assert.match(b1.out, /filed 2 ready \(defect from R\d+\)/);
  git(e.dir, 'rm', '-q', 'broken.txt');
  git(e.dir, 'commit', '-q', '-m', 'someone mends main');
  e.ok(['add', 'footer', '--c', '[run] green', '--area', 'web', '--words', 'footer']);
  const b2 = landCard(e, 3, (wt) => commitFile(wt, 'footer.txt', 'footer\n', '3: footer'));
  assert.match(b2.out, /^B2 landed at \w+ · fast green in /m);
  assert.deepEqual(e.json(['board']).known, []);
  assert.equal(e.json(['show', '2']).column, 'ready', 'the defect stays open');
  commitFile(e.dir, 'broken.txt', 'x\n', 'someone breaks main again');
  e.ok(['add', 'header', '--c', '[run] green', '--area', 'top', '--words', 'header']);
  const b3 = landCard(e, 4, (wt) => commitFile(wt, 'header.txt', 'header\n', '4: header'));
  assert.match(b3.out, /^B3 not charged for fast: it is red on main by itself too \(R\d+\); card 2 fixes it already; it holds no landing until it is green on main again$/m);
  assert.equal(e.events().filter((x) => x.do === 'card.add').length, 4);
  assert.deepEqual(e.json(['board']).known.map((k) => [k.check, k.card]), [['fast', 2]]);
}));

test('with no engine tags listed, the engine still takes the defect filed for a check red on the target, and no other untagged card', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'whole.mjs', "import fs from 'node:fs';\nprocess.exit(fs.existsSync('broken') ? 1 : 0);\n")}`]);
  e.ok(['add', 'make a', '--done', '--note', 'built', '--words', 'w']);
  commitFile(e.dir, 'broken', 'x\n', 'someone breaks main');
  e.ok(['add', 'menu', '--c', '[run] green', '--area', 'ui', '--words', 'menu']);
  landCard(e, 2, (wt) => commitFile(wt, 'menu.txt', 'menu\n', '2: menu'));
  assert.equal(e.json(['show', '3']).kind, 'defect');
  e.ok(['add', 'footer', '--c', '[run] green', '--area', 'web', '--words', 'footer']);
  const moves = () => e.json(['next']).moves.map((m) => m.cmd).join('\n');
  assert.match(moves(), /dispatch 3\b/, 'no list: the defect is taken');
  assert.doesNotMatch(moves(), /dispatch 4\b/, 'no list: an ordinary untagged card is not');
  e.ok(['set', 'engine.tags', 'release:0.4.0', '--words', 'the release is on']);
  assert.match(moves(), /dispatch 3\b/, 'a list that leaves the defect out takes it all the same');
  assert.doesNotMatch(moves(), /dispatch 4\b/);
}));
