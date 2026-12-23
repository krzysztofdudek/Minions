import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, git, commitFile, codeOf, wtOf } from '../board.mjs';
import { prBoard, forgeTakes, forgeMoves, oneBatch } from '../deliver-pr-board-kit.mjs';

test('local landing stays the default and deliver pr is the owner\'s to set', withEnv({}, (e) => {
  e.board('the goal');
  assert.equal(e.json(['config']).deliver, 'local');
  assert.equal(e.wrote(() => {
    const r = e.run(['set', 'deliver', 'pr']);
    assert.notEqual(r.code, 0);
    assert.match(r.all, /owner/);
  }), false);
}));

test('with deliver pr a green report moves nothing and waits for its pull request; pr records the address; a merge commit lands it', withEnv({}, (e) => {
  const { origin, forge } = prBoard(e);
  const mainBefore = git(e.dir, 'rev-parse', 'main');
  const originBefore = git(origin, 'rev-parse', 'main');
  const { card, wt, branch, tip } = oneBatch(e);
  const out = e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  assert.match(out, /^B1 green on origin\/main at [0-9a-f]{7} · fast green in .* \(R\d+\) · nothing moved: it lands when the tool finds its work in origin\/main$/m);
  assert.match(out, /^it waits for its pull request: open one into main and record it: .*minions pr B1 <address>$/m);
  assert.equal(git(e.dir, 'rev-parse', 'main'), mainBefore);
  assert.equal(git(origin, 'rev-parse', 'main'), originBefore);
  assert.equal(e.json(['show', 'B1']).state, 'reported');
  const next = e.json(['next']);
  assert.ok(next.moves.some((m) => /pr B1 <address>$/.test(m.cmd) && /green on origin\/main, waits for its pull request/.test(m.text)), JSON.stringify(next.moves));

  const again = e.run(['report', 'B1', '--done', 'all'], { cwd: wt });
  assert.notEqual(again.code, 0);
  assert.match(again.all, /green on origin\/main: it waits for its pull request/);

  const url = 'https://forge.example/acme/site/pull/7';
  const rec = e.ok(['pr', 'B1', url]);
  assert.match(rec, new RegExp(`^B1 in a pull request: https://forge\\.example/acme/site/pull/7 · cards ${card}$`, 'm'));
  assert.match(rec, /when it is merged: .*land B1/);
  assert.match(e.ok(['show', 'B1']), new RegExp(`^B1 reported, in a pull request: https://forge\\.example/acme/site/pull/7 · cards ${card}`, 'm'));
  assert.match(e.ok(['show', String(card)]), /^batch: B1 reported, in a pull request: https:\/\/forge/m);
  const board = e.state();
  const b1 = board.columns.doing.find((x) => x.batch === 'B1');
  assert.equal(b1.pr, url);
  assert.equal(b1.cards[0].pr, url);
  assert.ok(e.json(['next']).moves.some((m) => /land B1$/.test(m.cmd) && m.text.includes(url)));

  const early = e.run(['land', 'B1']);
  assert.notEqual(early.code, 0);
  assert.match(early.all, /B1 not landed: origin\/main at [0-9a-f]{7} does not hold its work yet/);
  assert.equal(e.state().record.filter((x) => x.do === 'batch.fail').length, 0);

  const pushed = forgeTakes(e, forge, branch);
  assert.equal(pushed, tip);
  git(forge, 'merge', '--no-ff', '-q', '-m', 'Merge pull request #7', 'FETCH_HEAD');
  const merge = git(forge, 'rev-parse', 'HEAD');
  git(forge, 'push', '-q', 'origin', 'main');

  const landed = e.ok(['land', 'B1']);
  assert.match(landed, new RegExp(`^B1 landed at [0-9a-f]{7} · fast green .* · cards ${card} done$`, 'm'));
  assert.match(landed, /^found in origin\/main: its reported tip [0-9a-f]{7} is in origin\/main$/m);
  const ev = e.state().record.find((x) => x.do === 'batch.land');
  assert.equal(ev.commit, merge);
  assert.ok(ev.checked);
  assert.equal(e.json(['show', String(card)]).column, 'done');
  assert.equal(git(e.dir, 'rev-parse', 'main'), mainBefore);
  assert.ok(!fs.existsSync(wt));
}));

test('after a squash the commit the worker names lands the batch; a commit that brings something else is refused', withEnv({}, (e) => {
  const { forge } = prBoard(e);
  const { card, wt, branch } = oneBatch(e, [['page.txt', 'the page\n'], ['style.txt', 'bold\n']]);
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  e.ok(['pr', 'B1', 'https://forge.example/pull/8']);
  const other = forgeMoves(forge, 'other.txt', 'someone else\n', 'unrelated work');

  forgeTakes(e, forge, branch);
  git(forge, 'merge', '--squash', '-q', 'FETCH_HEAD');
  git(forge, 'commit', '-q', '-m', 'A page (#8)');
  const squash = git(forge, 'rev-parse', 'HEAD');
  const after = commitFile(forge, 'later.txt', 'later\n', 'later work');
  git(forge, 'push', '-q', 'origin', 'main');

  const notYet = e.run(['land', 'B1']);
  assert.notEqual(notYet.code, 0);
  assert.match(notYet.all, /does not hold its work yet \(https:\/\/forge\.example\/pull\/8\)/);
  assert.match(notYet.all, /land B1 --commit <commit>/);

  const unrelated = e.run(['land', 'B1', '--commit', other]);
  assert.notEqual(unrelated.code, 0);
  assert.match(unrelated.all, /does not bring B1's change to page\.txt, style\.txt/);
  const later = e.run(['land', 'B1', '--commit', after]);
  assert.notEqual(later.code, 0);
  assert.match(later.all, /does not bring B1's change: [0-9a-f]{7} before it holds it already/);
  assert.equal(e.state().record.filter((x) => x.do === 'batch.land').length, 0);

  const landed = e.ok(['land', 'B1', '--commit', squash]);
  assert.match(landed, /^B1 landed at [0-9a-f]{7} · fast green/m);
  assert.match(landed, new RegExp(`^found in origin/main: ${squash.slice(0, 7)} in origin/main brings its change$`, 'm'));
  assert.equal(e.state().record.find((x) => x.do === 'batch.land').commit, squash);
  assert.equal(e.json(['show', String(card)]).column, 'done');
}));

test('after a rebase the last rebased commit lands the batch; one that brings only part of it, or other content in its files, is refused', withEnv({}, (e) => {
  const { forge } = prBoard(e);
  const { wt, branch } = oneBatch(e, [['page.txt', 'the page\n'], ['style.txt', 'bold\n']]);
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  e.ok(['pr', 'B1', 'https://forge.example/pull/9']);
  forgeMoves(forge, 'other.txt', 'someone else\n', 'unrelated work');

  forgeTakes(e, forge, branch);
  const mb = git(forge, 'merge-base', 'HEAD', 'FETCH_HEAD');
  const picks = git(forge, 'rev-list', '--reverse', `${mb}..FETCH_HEAD`).split('\n');
  for (const c of picks) git(forge, 'cherry-pick', c);
  const last = git(forge, 'rev-parse', 'HEAD');
  const first = git(forge, 'rev-parse', 'HEAD~1');
  commitFile(forge, 'page.txt', 'someone rewrote the page\n', 'a different page');
  const different = git(forge, 'rev-parse', 'HEAD');
  git(forge, 'push', '-q', 'origin', 'main');

  const part = e.run(['land', 'B1', '--commit', first]);
  assert.notEqual(part.code, 0);
  assert.match(part.all, /does not bring B1's change to page\.txt, style\.txt/);
  const changed = e.run(['land', 'B1', '--commit', different]);
  assert.notEqual(changed.code, 0);
  assert.match(changed.all, /does not bring B1's change to page\.txt, style\.txt/);

  const landed = e.ok(['land', 'B1', '--commit', last]);
  assert.match(landed, /^B1 landed at /m);
  assert.equal(e.state().record.find((x) => x.do === 'batch.land').commit, last);
}));

test('pr --closed sends the batch back; a target that moved is merged in by the worker and costs no attempt', withEnv({}, (e) => {
  const { forge } = prBoard(e);
  const { card, wt } = oneBatch(e);
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  e.ok(['pr', 'B1', 'https://forge.example/pull/10']);

  forgeMoves(forge, 'page.txt', 'their page\n', 'someone else made the page');
  git(e.dir, 'fetch', '-q', 'origin');
  const m = (() => {
    try {
      git(wt, 'merge', '-q', 'origin/main');
      return null;
    } catch {
      return 'conflict';
    }
  })();
  assert.equal(m, 'conflict');
  fs.writeFileSync(path.join(wt, 'page.txt'), 'the page, with theirs\n');
  git(wt, 'add', '-A');
  git(wt, 'commit', '-q', '-m', `${card}: merge origin/main`);
  const out = e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  assert.match(out, /^B1 green on origin\/main at /m);
  assert.match(out, /^in a pull request: https:\/\/forge\.example\/pull\/10; when it is merged/m);
  assert.equal(e.state().record.filter((x) => x.do === 'batch.fail').length, 0);

  const closed = e.ok(['pr', 'B1', '--closed', '--why', 'the owner wants it another way']);
  assert.match(closed, /^B1 back to you: its pull request https:\/\/forge\.example\/pull\/10 was closed: the owner wants it another way$/m);
  const show = e.json(['show', 'B1']);
  assert.equal(show.state, 'back');
  assert.equal(show.pr, null);
  assert.match(e.ok(['show', 'B1']), /back: its pull request was closed: https:\/\/forge\.example\/pull\/10: the owner wants it another way/);
  const noPr = e.run(['pr', 'B1', 'https://forge.example/pull/11']);
  assert.notEqual(noPr.code, 0);
}));

test('pr is refused on a board that lands locally', withEnv({}, (e) => {
  const check = script(e, 'check.mjs', 'process.exit(0)\n');
  e.board('the goal', e.passing(check));
  const card = e.card('a page', '[run] green', ['--area', 'pages', '--words', 'make it']);
  const wt = wtOf(e.ok(['dispatch', String(card)]));
  commitFile(wt, 'page.txt', 'p\n', `${card}: page`);
  e.ok(['set', 'land.auto', 'false', '--words', 'by hand']);
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  const r = e.run(['pr', 'B1', 'https://forge.example/pull/1']);
  assert.notEqual(r.code, 0);
  assert.match(r.all, /lands its work itself \(deliver local\)/);
  assert.match(e.ok(['land', 'B1']), /^B1 landed at /m);
}));

test('a pull request that carries commits made after the report does not land on the old check; after a report again it lands', withEnv({}, (e) => {
  const { forge } = prBoard(e);
  const { card, wt, branch } = oneBatch(e);
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  e.ok(['pr', 'B1', 'https://forge.example/pull/12']);
  commitFile(wt, 'style.txt', 'after a review comment\n', `${card}: what the review asked`);

  forgeTakes(e, forge, branch);
  git(forge, 'merge', '--no-ff', '-q', '-m', 'Merge pull request #12', 'FETCH_HEAD');
  git(forge, 'push', '-q', 'origin', 'main');

  const merged = e.run(['land', 'B1']);
  assert.notEqual(merged.code, 0);
  assert.match(merged.all, /B1 not landed: the pull request carries 1 commit made after the report, and origin\/main holds them; the landing check never ran on what origin\/main holds/);
  assert.equal(e.state().record.filter((x) => x.do === 'batch.land').length, 0);

  const landed = e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  assert.match(landed, /^origin\/main held its work before the tool checked it: checked on [0-9a-f]{7}, where its work is$/m);
  assert.match(landed, /^B1 landed at /m);
  assert.doesNotMatch(landed, /did not land/);
  assert.equal(e.json(['show', String(card)]).column, 'done');
}));

function prWithLater(e) {
  const { origin, forge } = prBoard(e);
  const { card, wt, branch, tip } = oneBatch(e);
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  e.ok(['pr', 'B1', 'https://forge.example/pull/13']);
  return { card, origin, forge, wt, branch, tip };
}

function refusedAfterReport(e) {
  const r = e.run(['land', 'B1']);
  assert.notEqual(r.code, 0, r.all);
  assert.match(r.all, /made after the report, and origin\/main holds them/);
  assert.equal(e.state().record.filter((x) => x.do === 'batch.land').length, 0);
  return r;
}

test('a fast-forward that brings commits made after the report is refused; a report again checks them', withEnv({}, (e) => {
  const { card, forge, wt, branch } = prWithLater(e);
  commitFile(wt, 'broken.txt', 'the check would fail\n', `${card}: after the report`);
  forgeTakes(e, forge, branch);
  git(forge, 'merge', '--ff-only', '-q', 'FETCH_HEAD');
  git(forge, 'push', '-q', 'origin', 'main');
  refusedAfterReport(e);
  const again = e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  assert.match(again, /^B1 back to you: origin\/main holds its work at [0-9a-f]{7}, merged before the tool checked it, and there landing check fast RED/m);
}));

test('a rebase that brings commits made after the report is refused whichever rebased commit is named', withEnv({}, (e) => {
  const { card, forge, wt, branch } = prWithLater(e);
  commitFile(wt, 'style.txt', 'bold\n', `${card}: after the report`);
  forgeMoves(forge, 'other.txt', 'someone else\n', 'unrelated work');
  forgeTakes(e, forge, branch);
  const mb = git(forge, 'merge-base', 'HEAD', 'FETCH_HEAD');
  for (const c of git(forge, 'rev-list', '--reverse', `${mb}..FETCH_HEAD`).split('\n')) git(forge, 'cherry-pick', c);
  const last = git(forge, 'rev-parse', 'HEAD');
  const page = git(forge, 'rev-parse', 'HEAD~1');
  git(forge, 'push', '-q', 'origin', 'main');
  for (const c of [page, last]) {
    const r = e.run(['land', 'B1', '--commit', c]);
    assert.notEqual(r.code, 0, r.all);
  }
  assert.match(e.run(['land', 'B1', '--commit', page]).all, /made after the report, and origin\/main holds them/);
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  assert.match(e.ok(['land', 'B1', '--commit', last]), /^B1 landed at /m);
}));

test('a commit added to the pushed branch on the forge, then fast-forwarded, is refused', withEnv({}, (e) => {
  const { forge, branch } = prWithLater(e);
  forgeTakes(e, forge, branch);
  git(forge, 'checkout', '-q', '-B', branch, 'FETCH_HEAD');
  commitFile(forge, 'suggested.txt', 'applied on the forge\n', 'Apply suggestion');
  git(forge, 'push', '-q', 'origin', branch);
  git(forge, 'checkout', '-q', 'main');
  git(forge, 'merge', '--ff-only', '-q', branch);
  git(forge, 'push', '-q', 'origin', 'main');
  refusedAfterReport(e);
}));

test('commits after the report that the target does not hold do not stop the landing, and the answer says they did not land', withEnv({}, (e) => {
  const { card, forge, wt, branch } = prWithLater(e);
  forgeTakes(e, forge, branch);
  git(forge, 'merge', '--no-ff', '-q', '-m', 'Merge pull request #13', 'FETCH_HEAD');
  git(forge, 'push', '-q', 'origin', 'main');
  commitFile(wt, 'next.txt', 'started later\n', `${card}: started after the merge`);
  const out = e.ok(['land', 'B1']);
  assert.match(out, /^B1 landed at /m);
  assert.match(out, /1 commit on .* came after the report and did not land/);
}));

test('a pull request merged onto a target that moved is checked again where its work is; red there sends it back, green lands on that run', withEnv({}, (e) => {
  const { forge, branch } = prWithLater(e);
  forgeMoves(forge, 'clash.txt', 'breaks the page\n', 'someone else');
  forgeTakes(e, forge, branch);
  git(forge, 'merge', '--no-ff', '-q', '-m', 'Merge pull request #13', 'FETCH_HEAD');
  const merge = git(forge, 'rev-parse', 'HEAD');
  git(forge, 'push', '-q', 'origin', 'main');
  const red = e.ok(['land', 'B1']);
  assert.match(red, new RegExp(`^B1 back to you: origin/main holds its work at ${merge.slice(0, 7)}, on a target that moved since the check, and there landing check fast RED`, 'm'));
  assert.equal(e.json(['show', 'B1']).state, 'back');
  assert.equal(e.state().record.filter((x) => x.do === 'batch.land').length, 0);
}));

test('a target that moved harmlessly is checked again and the landing rests on that run', withEnv({}, (e) => {
  const { card, forge, branch } = prWithLater(e);
  forgeMoves(forge, 'other.txt', 'harmless\n', 'someone else');
  forgeTakes(e, forge, branch);
  git(forge, 'merge', '--no-ff', '-q', '-m', 'Merge pull request #13', 'FETCH_HEAD');
  const merge = git(forge, 'rev-parse', 'HEAD');
  git(forge, 'push', '-q', 'origin', 'main');
  const out = e.ok(['land', 'B1']);
  assert.match(out, /^origin\/main moved since the check: checked again on [0-9a-f]{7}, where its work is$/m);
  assert.match(out, /^B1 landed at /m);
  const land = e.state().record.find((x) => x.do === 'batch.land');
  assert.equal(land.commit, merge);
  assert.equal(land.checked, undefined);
  assert.equal(e.state().record.find((x) => x.do === 'run' && x.id === land.run).commit, merge);
  assert.equal(e.json(['show', String(card)]).column, 'done');
}));
