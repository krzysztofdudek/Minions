import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, script, commitFile, git } from '../board.mjs';
import { board, reported, report, state, reviews, verdict, finding, sentBack, mend, PASSES, FAILS, CUT } from '../Mended findings kit.mjs';

test('a finding that is only described makes the batch wait for a delta round, whoever asks, also beside one that a result shows', withEnv({}, (e) => {
  board(e);
  const x = reported(e);
  verdict(x, [finding(x, 'result'), { ...finding(x, 'text'), title: 'the page is too easy to guess' }]);
  assert.match(mend(x, PASSES), /^B1 reported: waits for a review/m);
  assert.match(e.run(['land', 'B1']).err, /B1 needs a review before it lands/);
  const second = verdict(x);
  assert.match(second.opened, /\(round 2 of 2\)/);
  assert.match(second.brief, /Judge only whether each open finding is resolved/);
  assert.match(second.said, /^V2 approve: B1/m);
  assert.match(e.ok(['land', 'B1']), /^B1 landed at /m);
}));

test('a check with no command for chosen tests runs whole for a finding its result shows', withEnv({}, (e) => {
  board(e, { only: false });
  const x = sentBack(e, 'result');
  assert.match(mend(x, FAILS), /B1 back to you: .* still fails/);
  assert.match(mend(x, PASSES), /^"the page is open" \(V1\) is mended: the result "the page is safe" of suite passes \(R\d+\)$/m);
  assert.match(e.ok(['land', 'B1']), /^B1 landed at /m);
}));

for (const [by, name] of [
  ['command', 'a command cut off at the report gives the batch no pass: sent back by the landing, its next fix still lands on what shows the finding, past its rounds too'],
  ['result', 'a result cut off at the report gives the batch no pass: sent back by the landing, its next fix still lands on what shows the finding, past its rounds too'],
]) {
  test(name, withEnv({}, (e) => {
    board(e, { rounds: 1 });
    const x = sentBack(e, by);
    assert.match(mend(x, CUT), /B1 waits: .* not run, stopped at its time limit twice/);
    commitFile(e.dir, 'main.txt', 'open\n', 'main opens the page');
    assert.match(e.run(['land', 'B1']).all, /B1 back to you: .* still fails after the merge/);
    commitFile(e.dir, 'main.txt', 'closed\n', 'main closes the page');
    assert.match(mend(x, PASSES), /^B1 reported: ready to land/m);
    assert.match(e.ok(['land', 'B1']), /^B1 landed at /m);
    assert.equal(reviews(e), 1);
  }));
}

test('a review after what showed each finding has passed spends no round, whatever it says, and reads only the commits since', withEnv({}, (e) => {
  board(e);
  const x = sentBack(e, 'result');
  mend(x, PASSES);
  const at = git(x.wt, 'rev-parse', 'HEAD');
  commitFile(e.dir, 'page.txt', 'main has a page of its own\n', 'main takes the name');
  assert.match(e.run(['land', 'B1']).all, /B1 back to you: conflict with main in page\.txt/);
  try { git(x.wt, 'merge', '-q', 'main'); } catch {}
  assert.match(mend(x, PASSES, 'both\n'), /^B1 reported: waits for a review/m);
  const second = verdict(x, [finding(x, 'text')]);
  assert.match(second.brief, new RegExp(`^V1 asked for changes, every confirmed finding had a result or a command that showed it, and the batch passed them at ${at.slice(0, 7)}; it came back and its worker committed again\\. Judge the commits since ${at.slice(0, 7)} in full`, 'm'));
  assert.match(second.said, /^V2 changes: B1 back/m);
  assert.match(mend(x, PASSES, 'both, and said so\n'), /^B1 reported: waits for a review/m);
  const third = verdict(x, [finding(x, 'text')]);
  assert.match(third.opened, /^V3 open: batch B1 \(round 2 of 2\)/m);
  mend(x, PASSES, 'once more\n');
  assert.match(e.run(['review', 'B1']).err, /B1 has had 2 rounds: hand it to another worker/);
}));

const approved = (e) => {
  const x = reported(e);
  verdict(x);
  return x;
};
const passed = (e) => {
  const x = sentBack(e, 'result');
  mend(x, PASSES);
  return x;
};

for (const [open, name] of [
  [approved, 'after an approval, a merge of main with no conflict is nothing new to judge, and a commit beside it is'],
  [passed, 'after what showed each finding has passed, a merge of main with no conflict is nothing new to judge, and a commit beside it is'],
]) {
  test(name, withEnv({}, (e) => {
    board(e);
    // red only where the page meets the news, so main is green by itself and the landing sends the batch back
    e.ok(['set', 'checks.fast.cmd', script(e, 'fast.mjs', "import fs from 'node:fs';\nconst there = (f) => fs.existsSync(f);\nprocess.exitCode = there('page.txt') && there('news.txt') && !there('fixed.txt') ? 1 : 0;\n"), '--words', 'yes']);
    const x = open(e);
    const seen = reviews(e);
    commitFile(e.dir, 'news.txt', 'news\n', 'main brings news');
    assert.match(e.run(['land', 'B1']).all, /B1 back to you: landing check fast RED/);
    git(x.wt, 'merge', '-q', '--no-edit', 'main');
    const merged = git(x.wt, 'rev-parse', 'HEAD');
    assert.match(report(x), /^B1 reported: ready to land/m);
    assert.match(e.run(['land', 'B1']).all, /B1 back to you: landing check fast RED/);
    commitFile(x.wt, 'fixed.txt', 'x\n', 'the fix');
    assert.match(report(x), /^B1 reported: waits for a review/m);
    assert.equal(reviews(e), seen);
    assert.match(verdict(x).brief, new RegExp(`Scope: ${merged.slice(0, 7)}\\.\\.`));
    assert.match(e.ok(['land', 'B1']), /^B1 landed at /m);
  }));
}
