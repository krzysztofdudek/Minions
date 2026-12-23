import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, git, commitFile, wtOf, codeOf } from '../board.mjs';
import { owner, board, leaf, card, commit, land, met, see, prove, release } from '../Criteria kit.mjs';
import { asking } from '../Random orders kit.mjs';

// a batch sent back for one finding that a text alone describes, and a review of that finding which calls it wrong
for (const [about, whose] of [[true, 'the card'], [false, 'no card']]) {
  test(`a review that judged only a finding about ${whose} is no look at the work, and the look that found it meets nothing`, withEnv({}, (e) => {
    board(e);
    const req = leaf(e, 'the list exports', '[see] a file comes out');
    const no = card(e, `${req}.1`);
    owner(e, 'edit', String(no), '--class', 'critical');
    const wt = wtOf(e.ok(['dispatch', String(no)]));
    commitFile(wt, 'export.txt', 'x\n', 'the export');
    assert.match(e.ok(['report', 'B1', '--done', 'all'], { cwd: wt }), /waits for a review/);
    const judge = (out, verdict) => {
      const label = out.match(/^(V\d+) open/m)[1];
      return e.run(['verdict', label, '-', '--code', codeOf(out)], { cwd: wt, input: JSON.stringify(verdict) }).all;
    };
    const finding = { title: 'the file is empty', plain: 'The file is empty.', why: 'it holds no line', blocks: true, ...(about ? { about: no } : {}), breaks: { card: no, quote: 'a file comes out' }, done: ['[see] it holds lines'] };
    assert.match(judge(e.ok(['review', 'B1']), { findings: [finding], covered: 'all' }), /^V1 changes: B1 back/m);
    assert.match(judge(e.ok(['review', 'B1', '--finding', 'V1.1', '--why', 'it holds one']), { says: 'wrong', because: 'the file holds a line' }), /^V2 judged V1\.1 wrong/m);
    e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
    if (e.thing('B1').state !== 'landed') e.ok(['land', 'B1']);
    assert.deepEqual(met(e, req), [false]);
    see(e, req);
    assert.deepEqual(met(e, req), [true]);
  }));
}

test('a verdict that comes after the landing is a look at what landed, and its blocker holds that look until it is done', withEnv({}, (e) => {
  board(e);
  const req = leaf(e, 'the list exports', '[see] a file comes out');
  const no = card(e, `${req}.1`);
  owner(e, 'edit', String(no), '--class', 'critical');
  const wt = wtOf(e.ok(['dispatch', String(no)]));
  commitFile(wt, 'export.txt', 'x\n', 'the export');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  const out = e.ok(['review', 'B1']);
  owner(e, 'edit', String(no), '--class', 'routine');
  e.ok(['land', 'B1']);
  owner(e, 'edit', String(no), '--class', 'critical');
  assert.deepEqual(met(e, req), [false]);
  const finding = { title: 'the file is empty', plain: 'The file is empty.', why: 'it holds no line', blocks: true, about: no, breaks: { card: no, quote: 'a file comes out' }, done: ['[see] it holds lines'] };
  const said = e.run(['verdict', 'V1', '-', '--code', codeOf(out)], { cwd: e.dir, input: JSON.stringify({ findings: [finding], covered: 'all' }) }).all;
  assert.match(said, /^V1 findings: B1 landed before this verdict/m);
  assert.deepEqual(met(e, req), [false]);
  const [blocker] = e.json(['list', 'findings']).findings;
  owner(e, 'accept', String(blocker.no));
  e.ok(['done', String(blocker.no), '--note', 'it holds lines']);
  see(e, blocker.no);
  assert.deepEqual(met(e, req), [true]);
}));

test('a release after a version known only from its git tag lists as removed what was dropped after the tag and before the next landing', withEnv({}, (e) => {
  board(e);
  const exports = leaf(e, 'the list exports', '[run:slow] the export passes');
  const prints = leaf(e, 'the list prints', '[see] the list prints');
  e.ok(['probe', String(exports), '--test', 'export', '--criterion', '1']);
  land(e, card(e, `${exports}.1`), 'export.txt');
  prove(e);
  const next = card(e, `${prints}.1`);
  git(e.dir, 'tag', '-a', 'v0.1.0', '-m', 'v0.1.0');
  e.clock.shift(60000);
  owner(e, 'drop', String(exports), '--why', 'no more');
  land(e, next, 'print.txt');
  assert.deepEqual(e.json(['release', '0.2.0']).leaves.map((x) => [x.group, x.no]), [['removed', exports], ['added', prints]]);
}));

test('show of a requirement with criteria has no line of a proof that a worker did not write', withEnv({}, (e) => {
  board(e);
  const no = leaf(e, 'the list exports', '[see] the list exports');
  assert.doesNotMatch(e.ok(['show', String(no)]), /^proof:/m);
}));

test('a requirement retired by a landing is listed as removed by the next version and by none after it, also when it was met by a look', withEnv({}, (e) => {
  board(e);
  const [opens, closes] = ['opens', 'closes'].map((x) => leaf(e, `the list ${x}`, `[see] it ${x}`));
  for (const no of [opens, closes]) {
    land(e, card(e, `${no}.1`), `work-${no}.txt`);
    see(e, no);
  }
  assert.deepEqual(release(e, '0.1.0'), [`added ${opens}`, `added ${closes}`]);
  const bye = card(e, `${closes}.1`);
  owner(e, 'edit', String(closes), '--add-c', '[see] it says goodbye', '--with', String(bye));
  e.ok(['edit', String(bye), '--under', `${closes}.2`]);
  owner(e, 'retire', String(opens), '--in', 'C1');
  land(e, bye, 'bye.txt');
  assert.deepEqual(release(e, '0.2.0'), [`removed ${opens}`, `changed ${closes}`]);
  assert.deepEqual(release(e, '0.3.0'), []);
}));

test('a requirement whose last open card moves elsewhere is in the product from then on, and only one version lists it as new', withEnv({}, (e) => {
  board(e);
  const [exports, prints] = ['exports', 'prints'].map((x) => leaf(e, `the list ${x}`, `[see] it ${x}`));
  const [built, moves] = [card(e, `${exports}.1`), card(e, `${exports}.1`)];
  land(e, built, 'export.txt');
  e.ok(['edit', String(moves), '--under', `${prints}.1`]);
  assert.deepEqual(release(e, '0.1.0'), [`added ${exports}`]);
  land(e, card(e, `${exports}.1`), 'more.txt');
  assert.deepEqual(release(e, '0.2.0'), []);
}));

// what the next version would list, with no version written
const lists = (e, version) => e.json(['release', version]).leaves.map((x) => `${x.group} ${x.no}`);

// a version known only from its tag, half a minute after the last entry and before the next one
function tagged(e, version) {
  const at = new Date(Date.parse(asking(e).at) + 30000).toISOString();
  process.env.GIT_COMMITTER_DATE = at;
  try {
    git(e.dir, 'tag', '-a', `v${version}`, '-m', version);
  } finally {
    delete process.env.GIT_COMMITTER_DATE;
  }
  e.clock.shift(60000);
}

const works = { written: (e, version) => release(e, version), tagged: (e, version) => { const out = lists(e, version); tagged(e, version); return out; } };

for (const [how, version] of Object.entries(works)) {
  test(`a requirement cut out until a card is done is new in one version once that card is done, also when it is proven at a commit after its landing, and removed in one once it is taken back (versions ${how})`, withEnv({}, (e) => {
    board(e);
    const exports = leaf(e, 'the list exports', '[see] a file comes out');
    const opens = leaf(e, 'the list opens', '[run:slow] it opens');
    e.ok(['probe', String(opens), '--test', 'open', '--criterion', '1']);
    const [first, second] = [card(e, `${exports}.1`), card(e, `${opens}.1`)];
    land(e, first, 'export.txt');
    owner(e, 'prune', String(exports), 'the export waits for the opening', '--branch', '--why', 'later', '--until', String(second));
    land(e, second, 'open.txt');
    commit(e, 'other.txt');
    prove(e);
    land(e, card(e, `${exports}.1`), 'export-2.txt');
    assert.deepEqual(version(e, '0.1.0'), [`added ${exports}`, `added ${opens}`]);
    land(e, card(e, `${exports}.1`), 'export-3.txt');
    assert.deepEqual(version(e, '0.2.0'), []);
    owner(e, 'return', String(second));
    assert.deepEqual(version(e, '0.3.0'), [`removed ${exports}`]);
    assert.deepEqual(version(e, '0.4.0'), []);
  }));

  test(`a requirement cut out by a change that comes into force is removed in the next version and in none after it (versions ${how})`, withEnv({}, (e) => {
    board(e);
    const [exports, opens] = ['exports', 'opens'].map((x) => leaf(e, `the list ${x}`, `[see] it ${x}`));
    for (const no of [exports, opens]) land(e, card(e, `${no}.1`), `work-${no}.txt`);
    assert.deepEqual(version(e, '0.1.0'), [`added ${exports}`, `added ${opens}`]);
    const says = card(e, `${opens}.1`);
    owner(e, 'edit', String(opens), '--add-c', '[see] it says so', '--with', String(says));
    e.ok(['edit', String(says), '--under', `${opens}.2`]);
    owner(e, 'prune', String(exports), 'no export any more', '--branch', '--why', 'gone', '--in', 'C1');
    land(e, says, 'says.txt');
    assert.deepEqual(version(e, '0.2.0'), [`removed ${exports}`, `changed ${opens}`]);
    land(e, card(e, `${opens}.1`), 'more.txt');
    assert.deepEqual(version(e, '0.3.0'), []);
  }));
}

test('what is cut out until a day was cut out at a version before that day, and is new in the first one after it', withEnv({}, (e) => {
  board(e);
  const exports = leaf(e, 'the list exports', '[see] it exports');
  land(e, card(e, `${exports}.1`), 'export.txt');
  assert.deepEqual(release(e, '0.1.0'), [`added ${exports}`]);
  const day = new Date(Date.parse(asking(e).at) + 3 * 86400000).toISOString().slice(0, 10);
  owner(e, 'prune', String(exports), 'not before that day', '--branch', '--why', 'later', '--until', day);
  assert.deepEqual(release(e, '0.2.0'), [`removed ${exports}`]);
  e.clock.shift(5 * 86400000);
  land(e, card(e, `${exports}.1`), 'export-2.txt');
  const [line] = release(e, '0.3.0');
  assert.match(line, new RegExp(` ${exports}$`), 'it is back in the product');
  assert.deepEqual(release(e, '0.4.0'), []);
}));
