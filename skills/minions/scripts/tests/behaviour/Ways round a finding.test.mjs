import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, commitFile, git, codeOf } from '../board.mjs';
import { board, state, main, reviews, verdict, finding, pair, reported, report, handIn, page, mend, PASSES, FAILS } from '../Mended findings kit.mjs';

const faultyOf = (x) => git(x.wt, 'log', '--format=%H', '--diff-filter=A', '--', 'page.txt').split('\n')[0];

// each way the faulty work is on the branch still while its commit is not, or does not look it
const WAYS = {
  'put back': (x) => {
    git(x.wt, 'revert', '--no-edit', faultyOf(x));
    commitFile(x.wt, 'page.txt', 'open\nbluer\n', 'the page again');
  },
  'by hand': (x) => {
    const faulty = faultyOf(x);
    commitFile(x.wt, 'page.txt', 'open\nblue\nmore\n', 'more blue');
    commitFile(x.wt, 'page.txt', 'open\nblue again\n', `Revert the page\n\nThis reverts commit ${faulty}.`);
  },
  moved: (x) => {
    fs.mkdirSync(path.join(x.wt, 'pages'), { recursive: true });
    git(x.wt, 'mv', 'page.txt', 'pages/page.txt');
    git(x.wt, 'reset', '-q', '--soft', 'main');
    git(x.wt, 'commit', '-q', '-m', 'the pages in a folder');
  },
};

for (const [way, by, name] of [
  ['put back', 'result', 'a faulty commit reverted and put back a little changed ends no finding a result shows'],
  ['put back', 'command', 'a faulty commit reverted and put back a little changed ends no finding a command shows'],
  ['put back', 'text', 'a faulty commit reverted and put back a little changed ends no finding that is only described'],
  ['by hand', 'result', 'a revert resolved by hand that keeps the fault ends no finding a result shows'],
  ['by hand', 'command', 'a revert resolved by hand that keeps the fault ends no finding a command shows'],
  ['by hand', 'text', 'a revert resolved by hand that keeps the fault ends no finding that is only described'],
  ['moved', 'result', 'a faulty commit squashed with its file moved ends no finding a result shows'],
  ['moved', 'command', 'a faulty commit squashed with its file moved ends no finding a command shows'],
  ['moved', 'text', 'a faulty commit squashed with its file moved ends no finding that is only described'],
]) {
  test(name, withEnv({}, (e) => {
    board(e);
    const x = pair(e, { shared: true, by });
    const before = main(e);
    WAYS[way](x);
    const said = handIn(x, [x.second]);
    if (by === 'text') assert.match(said, /^B1 reported: waits for a review/m);
    else assert.match(said, /^B1 back to you: .*still fails \(R\d+\), which shows "the page is open" \(V1/m);
    assert.notEqual(e.run(['land', 'B1']).code, 0);
    assert.equal(main(e), before);
    assert.equal(reviews(e), 1);
  }));
}

test('a finding only described ends when the branch leaves the files of its work alone, and its card takes it along', withEnv({}, (e) => {
  board(e);
  const x = pair(e, { shared: false, by: 'text' });
  git(x.wt, 'revert', '--no-edit', faultyOf(x));
  // what main brought since is nothing new of the branch
  commitFile(e.dir, 'news.txt', 'news\n', 'main brings news');
  git(x.wt, 'merge', '-q', '--no-edit', 'main');
  const said = handIn(x, [x.second]);
  assert.match(said, new RegExp(`^"the page is open" \\(V1\\.1\\) is not this batch's: the branch holds nothing of its work, and nothing new to who judged it: it stays with card ${x.card}, and the batch that takes the card next starts with it$`, 'm'));
  assert.match(said, /^B1 reported: ready to land/m);
  assert.match(e.ok(['land', 'B1']), /^B1 landed at /m);
  assert.match(e.ok(['show', String(x.card)]), /^stands from V1, /m);
}));

for (const [by, name] of [
  ['result', 'a finding shown by a result that fails on main without the branch too is not the batch\'s once its card is out: the answer says so, and its card keeps it'],
  ['command', 'a finding shown by a command that fails on main without the branch too is not the batch\'s once its card is out: the answer says so, and its card keeps it'],
]) {
  test(name, withEnv({}, (e) => {
    board(e);
    const x = pair(e, { shared: true, by });
    commitFile(e.dir, 'main.txt', 'open\n', 'main opens the page by itself');
    git(x.wt, 'merge', '-q', '--no-edit', 'main');
    const said = handIn(x, [x.second]);
    assert.match(said, new RegExp(`^"the page is open" \\(V1\\.1\\) is not this batch's: it fails on main without this branch too \\(R\\d+\\): it stays with card ${x.card}, and the batch that takes the card next starts with it$`, 'm'));
    assert.match(said, /^B1 reported: ready to land/m);
    assert.match(e.ok(['show', 'V1']), /V1\.1 is not B1's: it fails on main without this branch too/);
    assert.match(e.ok(['land', 'B1']), /^B1 landed at /m);
    assert.match(e.ok(['show', String(x.card)]), /^stands from V1, /m);
    assert.equal(e.json(['list', 'findings']).findings.length, 0);
  }));
}

for (const [by, shows, name] of [
  ['result', /the result "the page is safe" of suite fails|the page is open/, 'a fault main has by itself is filed on the list of findings when no card has it, once, shown by a result'],
  ['command', /probe P\d+/, 'a fault main has by itself is filed on the list of findings when no card has it, once, shown by a command'],
]) {
  test(name, withEnv({}, (e) => {
    board(e);
    const x = pair(e, { shared: true, by });
    handIn(x, [x.second]);
    e.ok(['drop', String(x.card), '--why', 'not wanted', '--words', 'drop it']);
    commitFile(e.dir, 'main.txt', 'open\n', 'main opens the page by itself');
    git(x.wt, 'merge', '-q', '--no-edit', 'main');
    const said = handIn(x, [x.second]);
    const [{ no }] = e.json(['list', 'findings']).findings;
    assert.match(said, new RegExp(`is not this batch's: it fails on main without this branch too \\(R\\d+\\): filed as card ${no}, on the list of findings$`, 'm'));
    assert.match(e.ok(['show', String(no)]), shows);
    assert.match(e.ok(['land', 'B1']), /^B1 landed at /m);
    assert.equal(e.json(['list', 'findings']).findings.length, 1);
    assert.match(e.run(['gate']).all, new RegExp(`held in ideas: ${no} \\(blocker of V1\\)`));
  }));
}

test('a finding whose card is handed in is the batch\'s to mend, also when main fails it too: the card promises what it breaks', withEnv({}, (e) => {
  board(e);
  const x = pair(e, { shared: true, by: 'result' });
  commitFile(e.dir, 'main.txt', 'open\n', 'main opens the page by itself');
  git(x.wt, 'merge', '-q', '--no-edit', 'main');
  assert.match(handIn(x, [x.card, x.second]), /^B1 back to you: the result "the page is safe" of suite still fails/m);
}));

// a batch back for one finding whose test the worker renamed: the page is closed, and nothing is listed under the old name
function renamed(e) {
  const x = reported(e);
  verdict(x, [finding(x, 'result')]);
  const said = mend(x, 'blind');
  assert.match(said, /did not run: R\d+ does not list it/);
  return { x, said };
}

function judge(e, x, args, says) {
  const out = e.ok(['review', 'B1', '--finding', 'V1.1', ...args]);
  const lbl = out.match(/^(V\d+) open: finding V1\.1 of B1/m)[1];
  const brief = e.ok(['brief', lbl, '--code', codeOf(out)]);
  fs.writeFileSync(path.join(e.dir, '.minions', 'local', 'inbox', `${lbl}.json`), JSON.stringify(says));
  return { brief, run: e.run(['verdict', lbl, '--code', codeOf(out)], { cwd: x.wt }) };
}

const dispute = (x, why) => x.e.run(['report', 'B1', '-'], { cwd: x.wt, input: JSON.stringify({ cards: { [x.card]: { state: 'done', proof: 'closed' } }, disputes: [{ finding: 'V1.1', why }] }) }).all;

for (const [says, name] of [
  ['mended', 'a finding whose test was renamed ends by a review of it, opened while what shows it does not pass, with the worker\'s reason'],
  ['wrong', 'a finding that is itself wrong ends by a review of it, opened while what shows it does not pass, with the worker\'s reason'],
]) {
  test(name, withEnv({}, (e) => {
    board(e, { rounds: 1 });
    const { x, said } = renamed(e);
    assert.match(said, /when a finding is itself wrong, say why under "disputes" in the next report \(\{"finding": "V1\.1", "why": "…"\}\): a review of it \(minions review B1 --finding V1\.1\) or whoever leads the board \(minions finding V1\.1 --end --note "…"\) ends it/);
    assert.match(e.run(['review', 'B1', '--finding', 'V1.1']).err, /needs to know what may be wrong with it/);
    assert.match(dispute(x, 'the test has another name now'), /its worker says that it is wrong: a review of it/);
    assert.match(e.ok(['next']), /B1 came back for V1\.1 "the page is open", and its worker says the finding is wrong: "the test has another name now"/);
    const { brief, run } = judge(e, x, [], { says, because: 'the page is closed under its new name' });
    assert.match(brief, /^# Reviewer brief · review V2 of finding V1\.1 on batch B1$/m);
    assert.match(brief, /^## What may be wrong with it\nthe test has another name now$/m);
    assert.match(brief, /V1 finding: the page is open: anyone reads it\. The result "the page is safe" of suite, which failed in R\d+, must pass\./);
    assert.match(run.out, new RegExp(`^V2 judged V1\\.1 ${says}: it holds B1 no more, and its worker reports again$`, 'm'));
    assert.match(e.ok(['show', 'V1']), new RegExp(`V1\\.1 ${says}: r2 judged it in V2: the page is closed under its new name \\(`));
    assert.match(report(x), /^B1 reported: ready to land/m);
    assert.match(e.ok(['land', 'B1']), /^B1 landed at /m);
    assert.equal(e.thing(x.card).column === 'doing', false);
  }));
}

test('a review of a finding that finds it right leaves it standing with what it said, spends no round and gives no card its look', withEnv({}, (e) => {
  board(e, { rounds: 2 });
  const { x } = renamed(e);
  dispute(x, 'the test has another name now');
  assert.match(judge(e, x, [], { says: 'maybe', because: 'x' }).run.err, /"says" is wrong, mended or stands, got "maybe"; nothing is recorded/);
  const { run } = judge(e, x, [], { says: 'stands', because: 'the page opens under any name' });
  assert.match(run.out, /^V2 judged V1\.1 stands: B1 has it to mend$/m);
  assert.doesNotMatch(e.ok(['next']), /its worker says the finding is wrong/);
  assert.match(e.ok(['brief', 'B1'], { cwd: x.wt }), /V2 judged the finding and it stands: the page opens under any name/);
  assert.match(mend(x, FAILS), /^B1 back to you: .*still fails/m);
  assert.equal(state(x), 'back');
}));

// the owner agreed the criterion this finding says the work breaks; one about a broken test breaks none of his words
const BROKEN = { test: 'the page is safe' };
const holdsTheTest = (e) => commitFile(e.dir, 'tests.txt', 'the page is safe\n', 'the test');

for (const [by, name] of [
  ['result', 'whoever leads the board ends a finding shown by a result with a reason, which show gives, and the batch lands'],
  ['command', 'whoever leads the board ends a finding shown by a command with a reason, which show gives, and the batch lands'],
]) {
  test(name, withEnv({}, (e) => {
    board(e);
    holdsTheTest(e);
    const x = reported(e);
    verdict(x, [{ ...finding(x, by), breaks: BROKEN }]);
    mend(x, FAILS);
    assert.match(e.run(['finding', 'V1.1', '--end']).err, /needs --note/);
    assert.match(e.run(['finding', 'V1.2', '--end', '--note', 'no such thing']).err, /V1\.2 names no confirmed finding/);
    assert.match(e.ok(['finding', 'V1.1', '--end', '--note', 'the test asks for nothing']), /^V1\.1 ended: the test asks for nothing · it holds B1 no more, whose worker reports again$/m);
    assert.match(e.ok(['show', 'V1']), /V1\.1 ended by \S+: the test asks for nothing \(/);
    assert.match(e.run(['finding', 'V1.1', '--end', '--note', 'again']).err, /V1\.1 has ended: ended by/);
    assert.match(report(x), /^B1 reported: ready to land/m);
    // said wherever the work is read: the answer of the landing, the batch, the card and the list he reads at the release
    const said = /V1\.1 "the page is open" ended by \S+: the test asks for nothing \(/;
    for (const out of [e.ok(['land', 'B1']), e.ok(['show', 'B1']), e.ok(['show', String(x.card)]), e.ok(['list', 'findings']), e.ok(['release', '1.0.0'])]) assert.match(out, said);
    assert.deepEqual(e.json(['list', 'findings']).ended.map((y) => [y.finding, y.why]), [['V1.1', 'the test asks for nothing']]);
  }));
}

for (const [breaks, name] of [
  ['criterion', 'a finding that breaks a criterion the owner agreed ends only with his words: the lead\'s reason alone is refused'],
  ['boundary', 'a finding that breaks a boundary of the owner ends only with his words: the lead\'s reason alone is refused'],
]) {
  test(name, withEnv({}, (e) => {
    board(e);
    const x = reported(e);
    if (breaks === 'boundary') e.ok(['decide', 'no page is ever open', '--scope', 'all', '--boundary', '--words', 'no page is ever open']);
    verdict(x, [{ ...finding(x, 'result'), ...(breaks === 'boundary' ? { breaks: { owner: 'D1', quote: 'no page is ever open' } } : {}) }]);
    mend(x, FAILS);
    const refused = e.run(['finding', 'V1.1', '--end', '--note', 'I do not agree']);
    assert.equal(refused.code, 1);
    assert.match(refused.err, breaks === 'boundary' ? /V1\.1 says the work breaks the owner's words in D1: it ends only with his words/ : /V1\.1 says the work breaks criterion 1 of requirement \d+, which the owner agreed: it ends only with his words/);
    assert.match(refused.err, /nothing is recorded/);
    assert.match(e.ok(['show', 'V1']), /V1\.1 stands on B1/);
    e.ok(['finding', 'V1.1', '--end', '--note', 'he wants it open', '--words', 'leave the page open']);
    report(x);
    assert.match(e.ok(['land', 'B1']), /V1\.1 "the page is open" ended by owner, on his words "leave the page open": he wants it open/);
    assert.deepEqual(e.json(['list', 'findings']).ended, [], 'he said it himself');
  }));
}

for (const [by, name] of [
  ['result', 'a finding let off because main fails it too goes to the list of findings when its card lands with the batch, shown by a result, and holds the release'],
  ['command', 'a finding let off because main fails it too goes to the list of findings when its card lands with the batch, shown by a command, and holds the release'],
]) {
  test(name, withEnv({}, (e) => {
    board(e);
    holdsTheTest(e);
    const x = reported(e);
    verdict(x, [{ ...finding(x, by), breaks: BROKEN }]);
    commitFile(e.dir, 'main.txt', 'open\n', 'main fails it by itself');
    git(x.wt, 'merge', '-q', '--no-edit', 'main');
    const said = mend(x, FAILS);
    const [{ no }] = e.json(['list', 'findings']).findings;
    assert.match(said, new RegExp(`is not this batch's: it fails on main without this branch too \\(R\\d+\\): filed as card ${no}, on the list of findings$`, 'm'));
    assert.match(e.ok(['land', 'B1']), /^B1 landed at /m);
    assert.deepEqual(e.json(['list', 'findings']).findings.map((c) => c.no), [no]);
    assert.match(e.ok(['show', 'V1']), new RegExp(`V1\\.1 stands on the list of findings as card ${no}`));
    assert.match(e.ok(['show', String(no)]), by === 'command' ? /probe P2/ : /the page is open/);
    assert.match(e.run(['gate']).all, new RegExp(`held in ideas: ${no} \\(blocker of V1\\)`));
  }));
}

test('a finding only described stands while the branch holds what its reviewer did not see, also in a file they did see', withEnv({}, (e) => {
  board(e);
  const x = pair(e, { shared: false, by: 'text' });
  git(x.wt, 'revert', '--no-edit', faultyOf(x));
  commitFile(x.wt, 'blue.txt', 'blue\nopen, taken over from the page\n', 'the colour needs the page');
  assert.match(handIn(x, [x.second]), /^B1 reported: waits for a review/m);
  assert.notEqual(e.run(['land', 'B1']).code, 0);
  assert.match(verdict(x).said, /^V2 approve: B1/m);
  assert.match(e.ok(['land', 'B1']), /^B1 landed at /m);
  assert.match(e.ok(['show', 'V1']), /V1\.1 mended by the word of r2 in V2: it approved the work/);
}));

test('what ended a finding is said on it: a landing, a review that approved, one that did not give it again', withEnv({}, (e) => {
  board(e);
  const x = reported(e);
  verdict(x, [finding(x, 'result')]);
  assert.match(e.ok(['show', 'V1']), /V1\.1 stands on B1/);
  mend(x, PASSES);
  e.ok(['land', 'B1']);
  assert.match(e.ok(['show', 'V1']), /V1\.1 mended by w1 in B1: what shows it passed on what landed/);
}));
