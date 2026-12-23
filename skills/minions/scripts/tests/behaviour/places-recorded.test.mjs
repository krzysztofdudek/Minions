import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, cloneRepo, commitFile, git, makeRepo, script, wtOf } from '../board.mjs';
import { KILLED, readTable, withGit } from '../places-kit.mjs';

// a requirement, and the card that brings the code to it, attached with land --here to the commits made after `since`
function setUp(e) {
  e.board('the goal', e.passing());
  const leaf = e.leaf('invoices show the tax', '[see] an invoice shows the tax');
  const card = Number(e.ok(['add', '--under', `${leaf}.1`, '--words', 'do it']).match(/^(\d+) /m)[1]);
  return { leaf, card };
}

function landHere(e, card) {
  commitFile(e.dir, 'docs/notes.md', 'a note\n', 'Write a note');
  const since = git(e.dir, 'rev-parse', 'HEAD');
  commitFile(e.dir, 'src/tax.mjs', 'export const rate = 0.23;\n', 'Show the tax');
  commitFile(e.dir, 'src/total.mjs', 'export const total = 1;\n', 'Total the invoice');
  e.ok(['land', '--here', String(card), '--since', since]);
  e.ok(['see', String(card), '--note', 'looked', '--by', 'tester']);
}

test('land --here records which commits serve its cards, and a requirement lists exactly the files those commits changed', withEnv({}, (e) => {
  const { leaf, card } = setUp(e);
  landHere(e, card);
  assert.deepEqual(e.thing(leaf).places, { files: ['src/tax.mjs', 'src/total.mjs'], cards: [card] });
}));

test('places whose commits git cannot read are said to be unread, with git\'s reason, and are not shown as none', withEnv({}, (e) => {
  const { leaf, card } = setUp(e);
  landHere(e, card);
  // the history is rewritten and the commits the card's landing recorded are pruned
  git(e.dir, 'reset', '-q', '--hard', 'HEAD~2');
  git(e.dir, 'reflog', 'expire', '--expire=now', '--all');
  git(e.dir, 'gc', '-q', '--prune=now');
  const places = e.thing(leaf).places;
  assert.match(places.unread, /bad object|bad revision|unable to read/);
  const text = e.ok(['show', String(leaf)]);
  assert.match(text, /^places: unread, git could not read the commits of card \d+: fatal: /m);
  assert.doesNotMatch(text, /^places: none yet$/m);
}));

const prune = (dir) => {
  git(dir, 'reflog', 'expire', '--expire=now', '--all');
  git(dir, 'gc', '-q', '--prune=now');
};

test('when git cannot read the commits the record keeps, impact of a card, of a commit and of a file says so with git\'s reason, and does not say none', withEnv({}, (e) => {
  const { card } = setUp(e);
  landHere(e, card);
  const tip = git(e.dir, 'rev-parse', 'HEAD');
  git(e.dir, 'reset', '-q', '--hard', 'HEAD~2');
  prune(e.dir);
  for (const what of [String(card), `commit:${tip}`]) {
    const out = e.ok(['impact', what]);
    assert.match(out, /^ {2}places: unread, git could not read the commits: fatal: /m);
    assert.doesNotMatch(out, /places: none/);
  }
  const file = e.ok(['impact', 'src/tax.mjs']);
  assert.match(file, /^requirements that have it among their places: unread, git could not read the commits: fatal: /m);
  assert.doesNotMatch(file, /among their places: none|cards done: none|landings: none/);
}));

test('in a shallow clone, a commit whose parent git does not hold counts as unread, and its files are not listed as places', withEnv({}, (e) => {
  const { leaf, card } = setUp(e);
  commitFile(e.dir, 'stranger.mjs', '1\n', 'A stranger');
  landHere(e, card);
  fs.writeFileSync(path.join(e.dir, '.git', 'shallow'), `${git(e.dir, 'rev-parse', 'HEAD~1')}\n`);
  prune(e.dir);
  const places = e.thing(leaf).places;
  assert.match(places.unread, /^the clone is shallow and does not hold the parent of /);
  assert.deepEqual(places.files, ['src/total.mjs']);
}));

test('after a batch was sent back and reported again with an amended commit, the requirement lists only the files of the commits of the last report, or of the landing when it names its own', withEnv({}, (e) => {
  e.board('the goal', e.passing(script(e, 'gate.mjs', `import fs from 'node:fs';\nprocess.exit(fs.existsSync('dropped.mjs') ? 1 : 0);\n`)));
  const leaf = e.leaf('invoices show the tax', '[see] an invoice shows the tax');
  const card = Number(e.ok(['add', '--under', `${leaf}.1`, '--words', 'do it']).match(/^(\d+) /m)[1]);
  const wt = wtOf(e.ok(['dispatch', String(card)]));
  const report = () => e.run(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { [card]: { state: 'done', proof: 'x' } } }) });
  commitFile(wt, 'dropped.mjs', '1\n', 'One');
  report();
  git(wt, 'rm', '-q', '-f', 'dropped.mjs');
  fs.writeFileSync(path.join(wt, 'kept.mjs'), '1\n');
  git(wt, 'add', '-A');
  git(wt, 'commit', '-q', '--amend', '-m', 'One');
  report();
  if (e.thing('B1').state !== 'landed') e.ok(['land', 'B1']);
  e.ok(['see', String(card), '--note', 'looked', '--by', 'tester']);
  assert.deepEqual(e.thing(leaf).places.files, ['kept.mjs']);
}));

test('a card landed with land --here and not yet looked at adds none of its files to the places of its requirement', withEnv({}, (e) => {
  const { leaf, card } = setUp(e);
  const since = git(e.dir, 'rev-parse', 'HEAD');
  commitFile(e.dir, 'src/tax.mjs', 'export const rate = 0.23;\n', 'Show the tax');
  e.ok(['land', '--here', String(card), '--since', since]);
  assert.deepEqual(e.thing(leaf).places, { files: [], cards: [] });
}));

const LINES = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth'];
const linesWith = (at, text) => LINES.map((l, i) => (i === at ? text : l)).join('\n').concat('\n');

// A requirement and a card that brings the code of the repository shop to it. The landing check is red with first.mjs and no second.mjs, until the folder `open` is made.
// With `pr` the shop delivers by pull requests: the forge moves the target, and nobody brings the shop's own main up to it.
function shopBoard(e, { join = 'merge', pr = false } = {}) {
  const shop = makeRepo(path.join(e.base, 'shop'));
  commitFile(shop, 'both.mjs', linesWith(-1), 'Start the shop');
  const w = { e, shop, join, before: git(shop, 'rev-parse', 'HEAD'), forge: null };
  if (pr) {
    const origin = path.join(e.base, 'origin.git');
    git(e.base, 'clone', '-q', '--bare', shop, origin);
    git(shop, 'remote', 'add', 'origin', origin);
    git(shop, 'fetch', '-q', 'origin');
    w.forge = path.join(e.base, 'forge');
    cloneRepo(origin, w.forge);
  }
  e.board('the goal', e.passing(script(e, 'gate.mjs', `import fs from 'node:fs';\nprocess.exit(!fs.existsSync(${JSON.stringify(path.join(e.base, 'open'))}) && fs.existsSync('first.mjs') && !fs.existsSync('second.mjs') ? 1 : 0);\n`)));
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
  e.ok(['repo', 'add', 'shop', shop]);
  if (pr) e.ok(['set', 'deliver.shop', 'pr', '--words', 'w']);
  else if (join !== 'merge') e.ok(['set', 'land.join.shop', join, '--words', 'w']);
  w.leaf = e.leaf('invoices show the tax', '[see] an invoice shows the tax');
  w.card = cardOf(e, w.leaf);
  return w;
}

const cardOf = (e, leaf) => Number(e.ok(['add', '--under', `${leaf}.1`, '--again', '--repo', 'shop', '--words', 'do it']).match(/^(\d+) /m)[1]);
// a card's batch and its checkout; w.batch is the batch started last
const start = (w, card = w.card) => {
  const out = w.e.ok(['dispatch', String(card)]);
  w.batch = out.match(/^(B\d+) open: /m)[1];
  return wtOf(out);
};
const report = (w, wt, card = w.card, batch = w.batch) => w.e.ok(['report', batch, '-'], { cwd: wt, input: JSON.stringify({ cards: { [card]: { state: 'done', proof: 'x' } } }) });
const see = (w, card = w.card) => w.e.ok(['see', String(card), '--note', 'looked', '--by', 'tester']);
const branchOf = (wt) => git(wt, 'branch', '--show-current');

function pushed(w) {
  git(w.forge, 'push', '-q', 'origin', 'main');
  git(w.shop, 'fetch', '-q', 'origin');
}

// somebody merges the branch as it stands into the target, past the board
function mergeByHand(w, wt, how = '--no-ff') {
  if (w.forge) git(w.forge, 'fetch', '-q', w.shop, branchOf(wt));
  git(w.forge ?? w.shop, 'merge', '-q', how, '--no-edit', w.forge ? 'FETCH_HEAD' : branchOf(wt));
  if (w.forge) pushed(w);
}

function changeByOther(w, ...change) {
  commitFile(w.forge ?? w.shop, ...change);
  if (w.forge) pushed(w);
}

// the forge joins the pull request to the target the way w.join says; it gives the commit that has the whole of it
function forgeJoins(w, wt) {
  const base = git(w.forge, 'rev-parse', 'HEAD');
  git(w.forge, 'fetch', '-q', w.shop, branchOf(wt));
  if (w.join === 'merge') git(w.forge, 'merge', '-q', '--no-ff', '--no-edit', 'FETCH_HEAD');
  if (w.join === 'ff') for (const c of git(w.forge, 'rev-list', '--reverse', `${base}..FETCH_HEAD`).split('\n')) git(w.forge, 'cherry-pick', c);
  if (w.join === 'squash') {
    git(w.forge, 'merge', '-q', '--squash', 'FETCH_HEAD');
    git(w.forge, 'commit', '-q', '-m', 'The pull request');
  }
  pushed(w);
  return git(w.forge, 'rev-parse', 'HEAD');
}

function land(w, wt = null, batch = w.batch) {
  let named = [];
  if (w.forge && wt) {
    w.e.ok(['land', batch]);
    const commit = forgeJoins(w, wt);
    if (w.join !== 'merge') named = ['--commit', commit];
  }
  const out = w.e.ok(['land', batch, ...named]);
  assert.equal(w.e.thing(batch).state, 'landed', out);
}

// two commits, one of them on a file whose other line somebody else changes on the target after the report
function twoCommits(w) {
  const wt = start(w);
  commitFile(wt, 'clean.mjs', '1\n', 'Show the tax');
  commitFile(wt, 'both.mjs', linesWith(5, 'the tax'), 'Total the invoice');
  report(w, wt);
  changeByOther(w, 'both.mjs', linesWith(0, 'of somebody else'), 'Change the first line');
  land(w, wt);
  return ['both.mjs', 'clean.mjs'];
}

const WAYS = {
  'merged': twoCommits,
  'rebased onto a target that changed the same file': twoCommits,
  'squashed': twoCommits,
  'merged by hand before its report': (w) => {
    const wt = start(w);
    commitFile(wt, 'clean.mjs', '1\n', 'Show the tax');
    mergeByHand(w, wt);
    report(w, wt);
    land(w);
    return ['clean.mjs'];
  },
  'landed with land --here': (w) => {
    commitFile(w.shop, 'clean.mjs', '1\n', 'Show the tax');
    if (w.forge) git(w.shop, 'push', '-q', 'origin', 'main');
    w.e.ok(['land', '--here', String(w.card), '--since', w.before]);
    return ['clean.mjs'];
  },
  'merged by hand between two reports': (w) => {
    const wt = start(w);
    commitFile(wt, 'first.mjs', '1\n', 'Show the tax');
    report(w, wt);
    w.e.run(['land', w.batch]);
    assert.equal(w.e.thing(w.batch).state, 'back');
    mergeByHand(w, wt);
    commitFile(wt, 'second.mjs', '1\n', 'Total the invoice');
    report(w, wt);
    land(w, wt);
    return ['first.mjs', 'second.mjs'];
  },
};
const JOINS = { 'rebased onto a target that changed the same file': 'ff', squashed: 'squash' };

// each row asks show, impact and outside with everything there, with a commit gone, below the edge of a shallow clone, with no checkout, and with git killed
for (const [way, work] of Object.entries(WAYS)) {
  test(`work ${way}: its places are exactly the files its commits changed, and unread with the reason where git cannot read them`, withEnv({}, (e) => {
    const w = shopBoard(e, { join: JOINS[way] });
    w.files = work(w);
    see(w);
    readTable(w);
  }));

  // the second card was dispatched before the work landed; its worker took the target over and found the work done
  test(`work ${way}, and a second card of the requirement that brought no commit: the places are those of the first card, whole where git reads them`, withEnv({}, (e) => {
    const w = shopBoard(e, { join: JOINS[way] });
    const second = cardOf(e, w.leaf);
    const wt = start(w, second);
    const batch = w.batch;
    w.files = work(w);
    see(w);
    // fast-forwarded over a commit somebody made on the target by hand, the branch would look as if that commit were its own
    git(wt, 'merge', '-q', w.files.includes('both.mjs') ? '--no-ff' : '--ff-only', '--no-edit', 'main');
    report(w, wt, second, batch);
    land(w, null, batch);
    see(w, second);
    readTable(w);
  }));

  test(`work ${way}, delivered by a pull request while the local branch stays behind: its places are read at the target on the remote`, withEnv({}, (e) => {
    const w = shopBoard(e, { join: JOINS[way], pr: true });
    w.files = work(w);
    see(w);
    readTable(w);
  }));
}

test('a card landed over a commit that the record keeps for another card leaves the places of their requirement whole and the count of unclaimed files measured', withEnv({}, (e) => {
  const { leaf, card } = setUp(e);
  const other = Number(e.ok(['add', '--under', `${leaf}.1`, '--again', '--words', 'do it']).match(/^(\d+) /m)[1]);
  const since = git(e.dir, 'rev-parse', 'HEAD');
  commitFile(e.dir, 'src/tax.mjs', 'export const rate = 0.23;\n', 'Show the tax');
  for (const no of [card, other]) {
    e.ok(['land', '--here', String(no), '--since', since]);
    e.ok(['see', String(no), '--note', 'looked', '--by', 'tester']);
    assert.deepEqual(e.thing(leaf).places, { files: ['src/tax.mjs'], cards: [card] });
    assert.equal(typeof e.json(['outside']).totals.code, 'number');
  }
}));

test('a commit of a batch that never landed, merged on the forge, is among the places and the lines of its requirement while the local branch is behind the target', withEnv({}, (e) => {
  const w = shopBoard(e, { pr: true });
  const wt = start(w);
  commitFile(wt, 'first.mjs', '1\n', 'Show the tax');
  report(w, wt);
  mergeByHand(w, wt);
  e.ok(['cancel', w.batch, '--why', 'begun again']);
  const again = start(w);
  git(again, 'merge', '-q', '--ff-only', 'origin/main');
  commitFile(again, 'second.mjs', '1\n', 'Total the invoice');
  report(w, again);
  land(w, again);
  see(w);
  assert.equal(git(w.shop, 'rev-parse', 'main'), w.before, 'nobody brought the local branch up to the target');
  assert.deepEqual(e.thing(w.leaf).places, { files: ['first.mjs', 'second.mjs'], cards: [w.card] });
}));

for (const [name, more] of [['alone', false], ['with later commits of the branch', true]]) {
  test(`work fast-forwarded by hand before any report, ${name}: the places say which commit the record names no card for, and are never shown as whole or as none`, withEnv({}, (e) => {
    const w = shopBoard(e);
    fs.mkdirSync(path.join(e.base, 'open'));
    const wt = start(w);
    const sha = commitFile(wt, 'first.mjs', '1\n', 'Show the tax').slice(0, 7);
    mergeByHand(w, wt, '--ff-only');
    if (more) commitFile(wt, 'second.mjs', '1\n', 'Total the invoice');
    report(w, wt);
    land(w);
    see(w);
    const why = `the record names no card for the commit ${sha} on the branch of B1`;
    const { places } = e.thing(w.leaf);
    assert.deepEqual(places, { files: more ? ['second.mjs'] : [], cards: more ? [w.card] : [], doubt: why });
    const line = more ? `places may be incomplete: ${why}` : `places: unread, ${why}`;
    assert.ok(e.ok(['show', String(w.leaf)]).split('\n').includes(line));
    for (const no of [w.leaf, w.card]) assert.ok(e.ok(['impact', String(no)]).split('\n').includes(`  ${line}`), `impact ${no}`);
    assert.match(e.ok(['impact', 'file:first.mjs', '--repo', 'shop']), new RegExp(`^requirements that have it among their places: none seen, but one may have it: ${why}$`, 'm'));
    const outside = e.ok(['outside', '--repo', 'shop']);
    assert.match(outside, /^not in the tree.* · \d+ files? no requirement claims?$/m, 'the count stays');
    assert.ok(outside.split('\n').includes(`code: a requirement may hold some of the files listed: ${why}`));
    // the card that gets the commit later ends the doubt
    if (more) return;
    const next = cardOf(e, w.leaf);
    e.ok(['land', '--here', String(next), '--since', w.before]);
    see(w, next);
    assert.deepEqual(e.thing(w.leaf).places, { files: ['first.mjs'], cards: [next] });
  }));
}

test('a commit cherry-picked to the target by hand and dropped from the branch counts under the id it has there, and one replaced before the landing does not count', withEnv({}, (e) => {
  const w = shopBoard(e);
  const wt = start(w);
  const picked = commitFile(wt, 'first.mjs', '1\n', 'Show the tax');
  commitFile(wt, 'dropped.mjs', '1\n', 'Try another way');
  report(w, wt);
  e.run(['land', 'B1']);
  assert.equal(e.thing('B1').state, 'back');
  commitFile(w.shop, 'other.mjs', '1\n', 'Work of somebody else');
  git(w.shop, 'cherry-pick', picked);
  git(wt, 'reset', '-q', '--hard', w.before);
  commitFile(wt, 'second.mjs', '1\n', 'Total the invoice');
  report(w, wt);
  land(w);
  see(w);
  assert.deepEqual(e.thing(w.leaf).places, { files: ['first.mjs', 'second.mjs'], cards: [w.card] });
}));

test('a revert takes back the places the landing brought and leaves those that stood on the target before it', withEnv({}, (e) => {
  const w = shopBoard(e);
  WAYS['merged by hand between two reports'](w);
  see(w);
  fs.mkdirSync(path.join(e.base, 'open'));
  e.ok(['revert', 'B1', '--why', 'not wanted']);
  assert.deepEqual(e.thing(w.leaf).places, { files: [], cards: [] });
  const wt = start(w);
  commitFile(wt, 'second.mjs', '2\n', 'Total the invoice again');
  commitFile(wt, 'third.mjs', '1\n', 'Print the invoice');
  report(w, wt);
  land(w);
  see(w);
  assert.deepEqual(e.thing(w.leaf).places.files, ['first.mjs', 'second.mjs', 'third.mjs']);
}));

test('work merged by hand from a batch that never landed counts among the places of its card once another batch landed the rest', withEnv({}, (e) => {
  const w = shopBoard(e);
  const wt = start(w);
  commitFile(wt, 'first.mjs', '1\n', 'Show the tax');
  report(w, wt);
  git(w.shop, 'merge', '-q', '--no-ff', '--no-edit', branchOf(wt));
  e.ok(['cancel', 'B1', '--why', 'begun again']);
  const again = start(w);
  commitFile(again, 'second.mjs', '1\n', 'Total the invoice');
  report(w, again);
  land(w);
  see(w);
  assert.deepEqual(e.thing(w.leaf).places.files, ['first.mjs', 'second.mjs']);
}));

for (const [name, lines, reason] of [
  ['fails with no word', 'exit 3', /^git log ended with 3 and gave no reason$/],
  ['prints nothing', 'exit 0', /^git log printed nothing$/],
  ['is killed', KILLED, /^git log gave no answer: it was stopped or could not start$/],
]) {
  test(`when git ${name}, the places are unread with a reason of the tool's own, never none`, { skip: process.platform === 'win32' }, withEnv({}, (e) => {
    const { leaf, card } = setUp(e);
    landHere(e, card);
    withGit(['log'], lines, () => {
      const places = e.thing(leaf).places;
      assert.match(places.unread, reason);
      assert.deepEqual(places.unreadCards, [card]);
      assert.match(e.ok(['show', String(leaf)]), /^places: unread, git could not read the commits of card \d+: git log /m);
    });
  }));
}

test('when git cannot say whether the clone is shallow, the places are unread and no file of the commit at its edge is listed', { skip: process.platform === 'win32' }, withEnv({}, (e) => {
  const { leaf, card } = setUp(e);
  commitFile(e.dir, 'stranger.mjs', '1\n', 'A stranger');
  landHere(e, card);
  withGit(['--is-shallow-repository'], 'exit 1', () => {
    const places = e.thing(leaf).places;
    assert.match(places.unread, /^git rev-parse ended with 1 and gave no reason$/);
    assert.deepEqual(places.files, []);
  });
}));

test('impact of a file says that what the landed part of a change on its way touched is unread, not that nothing is on its way', withEnv({}, (e) => {
  const { leaf, card } = setUp(e);
  const other = Number(e.ok(['add', '--under', `${leaf}.1`, '--again', '--words', 'do it']).match(/^(\d+) /m)[1]);
  e.ok(['edit', String(leaf), '--add-c', '[see] the total shows the tax', '--with', `${card},${other}`, '--words', 'the total too']);
  landHere(e, card);
  assert.match(e.ok(['impact', 'src/tax.mjs']), /^on its way: 1 change$/m);
  git(e.dir, 'reset', '-q', '--hard', 'HEAD~2');
  prune(e.dir);
  const out = e.ok(['impact', 'src/tax.mjs']);
  assert.match(out, /^on its way: the files the landed parts of C1 touched are unread, git could not read the commits: fatal: /m);
  assert.doesNotMatch(out, /^on its way: nothing$/m);
}));

test('outside and the gate do not count the files no requirement claims while places or the files of the target are unread, and say why', { skip: process.platform === 'win32' }, withEnv({}, (e) => {
  const { card } = setUp(e);
  landHere(e, card);
  const says = (reason) => {
    for (const command of ['outside', 'gate']) {
      const out = e.run([command]).all;
      assert.match(out, /^not in the tree at [0-9a-f]{7}: .* · files no requirement claims not measured/m, command);
      assert.match(out, reason, command);
    }
    assert.equal(e.json(['outside']).totals.code, 'not measured');
  };
  withGit(['log'], KILLED, () => says(/^code: not measured, places of requirements are unread, git could not read the commits: git log gave no answer/m));
  withGit(['ls-tree'], KILLED, () => says(/^code: not measured, the files of the target are unread: git ls-tree gave no answer/m));
  assert.equal(typeof e.json(['outside']).totals.code, 'number');
}));

test('a pull request rebased by the forge onto a target that changed the same file: each card has exactly the files of its own commits', withEnv({}, (e) => {
  commitFile(e.dir, 'both.mjs', linesWith(-1), 'Start the shop');
  const origin = path.join(e.base, 'origin.git');
  const forge = path.join(e.base, 'forge');
  git(e.base, 'clone', '-q', '--bare', e.dir, origin);
  git(e.dir, 'remote', 'add', 'origin', origin);
  git(e.dir, 'fetch', '-q', 'origin');
  cloneRepo(origin, forge);
  e.board('the goal', ['--local', ...e.passing()]);
  e.ok(['set', 'deliver', 'pr', '--words', 'w']);
  const tax = e.leaf('invoices show the tax', '[see] an invoice shows the tax');
  const total = e.leaf('invoices show the total', '[see] an invoice shows the total');
  const [one, two] = [tax, total].map((leaf) => Number(e.ok(['add', '--under', `${leaf}.1`, '--words', 'do it']).match(/^(\d+) /m)[1]));
  const wt = wtOf(e.ok(['dispatch', String(one), String(two)]));
  const picks = [commitFile(wt, 'clean.mjs', '1\n', 'Show the tax'), commitFile(wt, 'both.mjs', linesWith(5, 'the total'), 'Total the invoice')];
  const done = { state: 'done', proof: 'x' };
  e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { [one]: done, [two]: done }, commits: { [one]: [picks[0]], [two]: [picks[1]] } }) });
  e.ok(['pr', 'B1', 'https://forge.example/pull/9']);
  commitFile(forge, 'both.mjs', linesWith(0, 'of somebody else'), 'Change the first line');
  git(forge, 'fetch', '-q', e.dir, branchOf(wt));
  for (const c of picks) git(forge, 'cherry-pick', c);
  git(forge, 'push', '-q', 'origin', 'main');
  assert.match(e.ok(['land', 'B1', '--commit', git(forge, 'rev-parse', 'HEAD')]), /^B1 landed at /m);
  for (const no of [one, two]) e.ok(['see', String(no), '--note', 'looked', '--by', 'tester']);
  assert.deepEqual(e.thing(tax).places, { files: ['clean.mjs'], cards: [one] });
  assert.deepEqual(e.thing(total).places, { files: ['both.mjs'], cards: [two] });
}));

test('the decision model reads no code of a requirement whose places are unread, and the refusal says why', { skip: process.platform === 'win32' }, withEnv({}, (e) => {
  const { leaf, card } = setUp(e);
  landHere(e, card);
  e.ok(['set', 'sift.cmd', script(e, 'model.mjs', 'process.exit(1);\n'), '--words', 'w']);
  withGit(['log'], KILLED, () => {
    const r = e.run(['sift', String(leaf)]);
    assert.equal(r.code, 1);
    assert.match(r.err, /has places in code that are unread, git could not read the commits of its cards: git log gave no answer/);
  });
}));
