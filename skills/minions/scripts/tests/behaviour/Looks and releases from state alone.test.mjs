import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, git, commitFile, wtOf, codeOf } from '../board.mjs';
import { owner, board, leaf, card, land, met, see, prove, release } from '../Criteria kit.mjs';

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
