import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, commitFile, wtOf } from '../board.mjs';
import { Ctx } from '../../lib/context.mjs';
import { parseArgs } from '../../lib/args.mjs';
import { landTogether } from '../../lib/batches.mjs';
import { board, reported, state, main, verdict, opened, finding, mend, pair, handIn, page, PASSES, FAILS } from '../Mended findings kit.mjs';

const STILL = { result: /the result "the page is safe" of suite still fails/, command: /P1 still fails/ };

for (const [by, name] of [
  ['result', 'a landing alone and one with another batch look at a finding shown by a result whose card went back, and name it when the merge fails it'],
  ['command', 'a landing alone and one with another batch look at a finding shown by a command whose card went back, and name it when the merge fails it'],
]) {
  test(name, withEnv({}, (e) => {
    board(e);
    const x = pair(e, { shared: true, by });
    page(x, PASSES);
    assert.match(handIn(x, [x.second]), /^B1 reported: ready to land/m);
    const other = reported(e, 'cart');
    assert.match(verdict(other).said, /^V2 approve: B2/m);
    commitFile(e.dir, 'main.txt', 'together open\n', 'main opens the page of the branch');
    const before = main(e);
    const ctx = new Ctx({ args: parseArgs([]), cwd: e.dir, env: e.env(), stdin: () => '', command: 'test' });
    ctx.root = e.dir;
    const both = landTogether(ctx, [1, 2].map((no) => ctx.board().find('batch', no))).lines.join('\n');
    const alone = e.run(['land', 'B1']).all;
    for (const said of [both, alone]) {
      assert.match(said, STILL[by]);
      assert.match(said, new RegExp(`"the page is open" \\(V1, about card ${x.card}, which is not handed in\\).*main was not touched`));
    }
    assert.equal(state(x), 'back');
    assert.equal(main(e), before);
  }));
}

test('every finding that keeps the batch out is named, not only the first', withEnv({}, (e) => {
  board(e);
  const x = reported(e);
  const command = { ...finding(x, 'command'), title: 'the door is open' };
  verdict(x, [finding(x, 'result'), command]);
  const said = mend(x, FAILS);
  assert.match(said, /^B1 back to you: .*"the door is open" \(V1\).*"the page is open" \(V1\)/m);
}));

for (const [by, shows, name] of [
  ['result', /the result "the page is safe" of suite fails \(R\d+\)/, 'a card that goes back takes its finding along, shown by a result: show names it, and the next batch starts with it and does not land over it'],
  ['command', /P1 shows it/, 'a card that goes back takes its finding along, shown by a command: show names it, and the next batch starts with it and does not land over it'],
  ['text', /only described: anyone reads it/, 'a card that goes back takes its finding along, only described: show names it, and the next batch starts with it and waits for a review'],
]) {
  test(name, withEnv({}, (e) => {
    board(e);
    const x = pair(e, { shared: false, by });
    handIn(x, [x.second]);
    const card = String(x.card);
    const line = e.ok(['show', card]).split('\n').find((l) => l.startsWith('stands from V1')) ?? '';
    assert.match(line, /^stands from V1, and the batch that takes the card next starts with it: the page is open: /);
    assert.match(line, shows);
    // of a class that lands with no review, the finding still keeps the work out
    e.ok(['edit', card, '--class', 'routine', '--words', 'plain work']);
    const out = e.ok(['dispatch', card, '--force']);
    const next = { ...x, wt: wtOf(out), label: 'B2', shared: false };
    assert.match(e.ok(['brief', 'B2'], { cwd: next.wt }), /^## Findings that stand\n.*\n- V1 finding: the page is open: anyone reads it/m);
    page(next, FAILS);
    const said = handIn(next, [x.card]);
    if (by === 'text') {
      assert.match(said, /^B2 reported: waits for a review/m);
      const judged = verdict(next);
      assert.match(judged.brief, /^## Open findings\n- V1 finding: the page is open: anyone reads it/m);
      assert.match(judged.said, /^V2 approve: B2/m);
    } else {
      assert.match(said, /^B2 back to you: .*still fails/m);
      page(next, PASSES);
      assert.match(handIn(next, [x.card]), /^B2 reported: ready to land/m);
    }
    assert.match(e.ok(['land', 'B2']), /^B2 landed at /m);
    assert.doesNotMatch(e.ok(['show', card]), /stands from V1/);
  }));
}

for (const [by, name] of [
  ['result', 'a finding about no card is the batch\'s, shown by a result: no card carries it, and it stands whichever card is handed in'],
  ['command', 'a finding about no card is the batch\'s, shown by a command: no card carries it, and it stands whichever card is handed in'],
]) {
  test(name, withEnv({}, (e) => {
    board(e);
    const x = pair(e, { shared: true, by, about: false });
    assert.match(e.ok(['show', 'B1']), /^stands from V1: the page is open: /m);
    for (const no of [x.card, x.second]) assert.doesNotMatch(e.ok(['show', String(no)]), /the page is open|probe P1/);
    const back = handIn(x, [x.second]);
    assert.match(back, /^B1 back to you: .*still fails.*"the page is open" \(V1\)/m);
    assert.doesNotMatch(e.ok(['show', String(x.card)]), /^(stands from|sent back by) V1/m, 'the first card does not take it along');
    assert.match(e.ok(['brief', 'B1'], { cwd: x.wt }), /V1 finding: the page is open: anyone reads it\. T(he result "the page is safe" of suite, which failed in R\d+, must pass\.|his command, which failed in R\d+, must pass: `node -e)/);
    page(x, PASSES);
    assert.match(handIn(x, [x.second]), /^B1 reported: ready to land/m);
    assert.match(e.ok(['land', 'B1']), /^B1 landed at /m);
  }));
}

for (const [by, name] of [
  ['result', 'a verdict handed in after its batch landed leaves it landed, and its finding shown by a result waits on the list of findings and holds the release'],
  ['command', 'a verdict handed in after its batch landed leaves it landed, and its finding shown by a command waits on the list of findings and holds the release'],
  ['text', 'a verdict handed in after its batch landed leaves it landed, and its finding only described waits on the list of findings and holds the release'],
]) {
  test(name, withEnv({}, (e) => {
    board(e);
    const x = reported(e);
    verdict(x);
    const late = opened(x, () => e.ok(['land', 'B1']));
    const said = late([finding(x, by)]);
    const { no } = e.json(['list', 'findings']).findings[0];
    assert.match(said, new RegExp(`^V2 findings: B1 landed before this verdict and stays landed, looked at now · 1 card filed \\(${no}\\) · blocker ${no} waits on the list of findings`, 'm'));
    assert.equal(state(x), 'landed');
    assert.notEqual(e.thing(x.card).column, 'doing');
    assert.match(e.ok(['show', String(no)]), { result: /the result "the page is safe" of suite fails at [0-9a-f]{7,}/, command: /probe P1/, text: /anyone reads it/ }[by]);
    assert.match(e.run(['gate']).all, new RegExp(`held in ideas: ${no} \\(blocker of V2\\)`));
    assert.match(e.ok(['health']), /debt: 0 cards/);
  }));
}
