import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, script, git, commitFile, wtOf } from '../board.mjs';

const work = (e) => e.json(['list', 'cards']).cards.filter((c) => c.kind !== 'requirement');
const defects = (e) => work(e).filter((c) => c.kind === 'defect');

function landCard(e, no, change) {
  const out = e.ok(['dispatch', String(no)]);
  const batch = out.match(/^(B\d+) open: /m)[1];
  const wt = wtOf(out);
  change(wt);
  return { batch, out: e.run(['report', batch, '--done', 'all'], { cwd: wt }).all, wt };
}

test("a check that cannot start, on the merge as on the target, holds the batch as not run: it is never the batch's fault, and no defect is filed for it", { skip: process.platform === 'win32' && 'cmd.exe exits 1 for a missing program, as a failed check does' }, withEnv({}, (e) => {
  e.board('the goal', e.passing('minions-no-such-tool-anywhere'));
  const menu = e.card('menu', '[run] green', ['--area', 'ui', '--words', 'menu']);
  const b1 = landCard(e, menu, (wt) => commitFile(wt, 'menu.txt', 'menu\n', '1: menu'));
  assert.match(b1.out, /^B1 waits: fast not run, its command could not start: .*minions-no-such-tool-anywhere.* \(R\d+\); main was not touched; the check runs again at the next landing$/m);
  assert.equal(e.json(['show', 'B1']).state, 'reported');
  assert.deepEqual(e.json(['show', 'B1']).fails, []);
  assert.deepEqual(work(e).map((c) => c.no), [menu]);
  e.ok(['set', 'checks.fast.cmd', 'node -e 0', '--words', 'the tool is there']);
  assert.match(e.ok(['land', 'B1']), /^B1 landed at \w+ · fast green in /m);
}));

test('a check red on the target again while the defect filed for it is still open reuses that defect', withEnv({}, (e) => {
  const check = script(e, 'check.mjs', "import fs from 'node:fs';\nprocess.exit(fs.existsSync('broken.txt') ? 1 : 0);\n");
  e.board('the goal', e.passing(check));
  e.ok(['probe', String(e.leaf('the suite stays green', '[run] the suite is green')), '--test', 'fast']);
  const menu = e.card('menu', '[run] green', ['--area', 'ui', '--words', 'menu']);
  commitFile(e.dir, 'broken.txt', 'x\n', 'someone breaks main');
  const b1 = landCard(e, menu, (wt) => commitFile(wt, 'menu.txt', 'menu\n', '1: menu'));
  const filed = b1.out.match(/filed (\d+) ready \(defect under criterion 1 of requirement \d+, which the owner agreed\)/);
  assert.ok(filed, b1.out);
  const red = Number(filed[1]);
  git(e.dir, 'rm', '-q', 'broken.txt');
  git(e.dir, 'commit', '-q', '-m', 'someone mends main');
  const footer = e.card('footer', '[run] green', ['--area', 'web', '--words', 'footer']);
  const b2 = landCard(e, footer, (wt) => commitFile(wt, 'footer.txt', 'footer\n', '3: footer'));
  assert.match(b2.out, /^B2 landed at \w+ · fast green in /m);
  assert.deepEqual(e.state().known, []);
  assert.equal(e.json(['show', String(red)]).column, 'ready', 'the defect stays open');
  commitFile(e.dir, 'broken.txt', 'x\n', 'someone breaks main again');
  const header = e.card('header', '[run] green', ['--area', 'top', '--words', 'header']);
  const b3 = landCard(e, header, (wt) => commitFile(wt, 'header.txt', 'header\n', '4: header'));
  assert.match(b3.out, new RegExp(`^B3 not charged for fast: it is red on main by itself too \\(R\\d+\\); card ${red} fixes it already; it holds no landing until it is green on main again$`, 'm'));
  assert.deepEqual(work(e).map((c) => c.no).sort((a, b) => a - b), [menu, red, footer, header]);
  assert.deepEqual(e.state().known.map((k) => [k.check, k.card]), [['fast', red]]);
}));

test('with no engine tags listed, the engine still takes the defect filed for a check red on the target, and no other untagged card', withEnv({}, (e) => {
  e.board('the goal', e.passing(script(e, 'whole.mjs', "import fs from 'node:fs';\nprocess.exit(fs.existsSync('broken') ? 1 : 0);\n")));
  e.matter('make a', ['--done', '--note', 'built', '--words', 'w']);
  e.ok(['probe', String(e.leaf('the suite stays green', '[run] the suite is green')), '--test', 'fast']);
  commitFile(e.dir, 'broken', 'x\n', 'someone breaks main');
  const menu = e.card('menu', '[run] green', ['--area', 'ui', '--words', 'menu']);
  landCard(e, menu, (wt) => commitFile(wt, 'menu.txt', 'menu\n', '2: menu'));
  const [{ no: red }] = defects(e);
  assert.equal(e.json(['show', String(red)]).kind, 'defect');
  const footer = e.card('footer', '[run] green', ['--area', 'web', '--words', 'footer']);
  const moves = () => e.json(['next']).moves.map((m) => m.cmd).join('\n');
  const dispatched = (no) => new RegExp(`dispatch ${no}\\b`);
  assert.match(moves(), dispatched(red), 'no list: the defect is taken');
  assert.doesNotMatch(moves(), dispatched(footer), 'no list: an ordinary untagged card is not');
  e.ok(['set', 'engine.tags', 'release:0.4.0', '--words', 'the release is on']);
  assert.match(moves(), dispatched(red), 'a list that leaves the defect out takes it all the same');
  assert.doesNotMatch(moves(), dispatched(footer));
}));
