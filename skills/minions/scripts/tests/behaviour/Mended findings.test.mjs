import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, commitFile, git, wtOf } from '../board.mjs';
import { Ctx } from '../../lib/context.mjs';
import { parseArgs } from '../../lib/args.mjs';
import { landTogether } from '../../lib/batches.mjs';
import { board, reported, state, main, reviews, verdict, sentBack, mend, PASSES, FAILS, BLIND, CUT } from '../Mended findings kit.mjs';

// what a report, a landing of one batch and a landing of two say of a finding shown so that went so, and where it leaves the batch: a text looks at nothing, so another round does
const STILL = { result: /the result "the page is safe" of suite still fails/, command: /P1 still fails/ };
const UNSEEN = {
  result: { [BLIND]: /the result "the page is safe" of suite did not run( after the merge)?: R\d+ does not list it, so nothing shows that "the page is open" \(V1\) is mended/, [CUT]: /suite not run, stopped at its time limit twice \(R\d+\)/ },
  command: { [BLIND]: /P1 not run, it exits 2, not 1.*; if it cannot run any more, a review of it \(minions review B\d+ --finding V\d+\.1 --why "…"\) or whoever leads the board \(minions finding V\d+\.1 --end --note "…"\) ends it/, [CUT]: /P1 not run, stopped at its time limit twice \(R\d+\)/ },
};
// each row: what shows the finding, how that goes, what comes of the batch, what is said, and the names of its two tests
const ROWS = [
  ['result', PASSES, 'lands', null,
    'a report on whose tip a finding shown by a result passes needs no other review',
    'a landing on whose merge a finding shown by a result passes, alone and with another batch: both land'],
  ['result', FAILS, 'back', STILL.result,
    'a report on whose tip a finding shown by a result fails sends the batch back',
    'a landing on whose merge a finding shown by a result fails, alone and with another batch: it goes back with main and its branch as they were'],
  ['result', BLIND, 'back', UNSEEN.result[BLIND],
    'a report on whose tip a finding shown by a result is not run sends the batch back',
    'a landing on whose merge a finding shown by a result is not run, alone and with another batch: it goes back with main and its branch as they were'],
  ['result', CUT, 'waits', UNSEEN.result[CUT],
    'a report on whose tip a finding shown by a result is cut off leaves the batch waiting, and nothing lands on it',
    'a landing on whose merge a finding shown by a result is cut off, alone and with another batch: it waits, with main as it was'],
  ['command', PASSES, 'lands', null,
    'a report on whose tip a finding shown by a command passes needs no other review',
    'a landing on whose merge a finding shown by a command passes, alone and with another batch: both land'],
  ['command', FAILS, 'back', STILL.command,
    'a report on whose tip a finding shown by a command fails sends the batch back',
    'a landing on whose merge a finding shown by a command fails, alone and with another batch: it goes back with main and its branch as they were'],
  ['command', BLIND, 'waits', UNSEEN.command[BLIND],
    'a report on whose tip a finding shown by a command is not run leaves the batch waiting, and nothing lands on it',
    'a landing on whose merge a finding shown by a command is not run, alone and with another batch: it waits, with main as it was'],
  ['command', CUT, 'waits', UNSEEN.command[CUT],
    'a report on whose tip a finding shown by a command is cut off leaves the batch waiting, and nothing lands on it',
    'a landing on whose merge a finding shown by a command is cut off, alone and with another batch: it waits, with main as it was'],
];

function told(out, how, says, row) {
  assert.match(out, says, row);
  if (how === FAILS) assert.doesNotMatch(out, /not run|did not run/, row);
  else assert.doesNotMatch(out, /still fails/, row);
}

for (const [by, how, comes, says, atReport, atLanding] of ROWS) {
  test(atReport, withEnv({}, (e) => {
    board(e);
    const x = sentBack(e, by);
    const before = main(e);
    const out = mend(x, how);
    if (comes === 'lands') {
      assert.match(out, /^B1 reported: ready to land/m);
      assert.match(e.ok(['land', 'B1']), /^B1 landed at /m);
      assert.equal(reviews(e), 1);
      return;
    }
    told(out, how, says, by);
    assert.equal(state(x), comes === 'back' ? 'back' : 'reported');
    if (comes === 'waits') {
      const land = e.ok(['land', 'B1']);
      told(land, how, says, by);
      assert.match(land, /main was not touched/);
      assert.equal(state(x), 'reported');
    }
    assert.equal(main(e), before);
  }));

  test(atLanding, withEnv({}, (e) => {
    board(e);
    const x = sentBack(e, by);
    assert.match(mend(x, PASSES), /^B1 reported: ready to land/m);
    const other = reported(e, 'cart');
    assert.match(verdict(other).said, /^V2 approve: B2/m);
    commitFile(e.dir, 'main.txt', `${how}\n`, 'main changes the page');
    const before = main(e);
    const branch = git(x.wt, 'rev-parse', 'HEAD');
    const ctx = new Ctx({ args: parseArgs([]), cwd: e.dir, env: e.env(), stdin: () => '', command: 'test' });
    ctx.root = e.dir;
    const both = landTogether(ctx, ['B1', 'B2'].map((l) => ctx.board().find('batch', Number(l.slice(1))))).lines.join('\n');
    if (comes === 'lands') {
      assert.match(both, /^B1 B2 landed together at /m);
      assert.deepEqual([x, other].map(state), ['landed', 'landed']);
      return;
    }
    told(both, how, says, by);
    assert.match(both, /^B1 B2 together: .*main was not touched; they (land one at a time|wait)/m);
    assert.deepEqual([x, other].map(state), ['reported', 'reported']);
    assert.equal(main(e), before);
    const alone = e.run(['land', 'B1']).all;
    told(alone, how, says, by);
    assert.match(alone, /main was not touched/);
    assert.equal(state(x), comes === 'back' ? 'back' : 'reported');
    assert.equal(main(e), before);
    assert.equal(git(x.wt, 'rev-parse', 'HEAD'), branch, 'its checkout is back on its own work');
  }));
}

for (const [how, says, after, name] of [
  [FAILS, /the named tests of \[run\] \d of card \d+ fail: "the page is safe" after the merge/, 'back', 'the landing of a fix runs, on the merge, the failing test its defect card names: red sends it back'],
  [CUT, /suite not run, stopped at its time limit twice \(R\d+\); main was not touched/, 'reported', 'the landing of a fix runs, on the merge, the failing test its defect card names: cut off it waits'],
  [PASSES, /^B1 landed at /m, 'landed', 'the landing of a fix runs, on the merge, the failing test its defect card names: green it lands'],
]) {
  test(name, withEnv({}, (e) => {
    board(e);
    const leaf = e.leaf('pages are safe', '[see] nobody sees another one\'s page');
    const card = Number(e.ok(['add', '--kind', 'defect', '--under', `${leaf}.1`, '--test', 'the page is safe', '--words', 'mend it']).match(/^(\d+) /m)[1]);
    const wt = wtOf(e.ok(['dispatch', String(card)]));
    commitFile(wt, 'page.txt', 'closed\n', 'close the page');
    assert.match(e.ok(['report', 'B1', '--done', 'all'], { cwd: wt }), /^B1 reported: ready to land/m);
    commitFile(e.dir, 'main.txt', `${how}\n`, 'main changes the page');
    const before = main(e);
    assert.match(e.run(['land', 'B1']).all, says);
    assert.equal(e.thing('B1').state, after);
    assert.equal(main(e) === before, after !== 'landed');
  }));
}
