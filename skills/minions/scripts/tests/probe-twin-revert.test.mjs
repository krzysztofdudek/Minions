import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, commitFile, git } from './helpers.mjs';
import { prBoard, forgeTakes } from './deliver-pr-kit.mjs';
import { faultyProbe, otherLands, judge } from './probe-twin-kit.mjs';

test('a commit on the target that no batch brought is in the review of a branch that moved over it, and the revert does not undo it', withEnv({}, (e) => {
  const { wt, twin, report } = faultyProbe(e, { landed: true });
  const base = git(wt, 'rev-parse', 'HEAD');
  commitFile(e.dir, 'side.txt', 'side\n', 'side work');
  otherLands(e);
  git(wt, 'merge', '-q', '--ff-only', 'main');
  const tip = git(e.dir, 'rev-parse', 'main');
  report([twin]);
  const { brief, out } = judge(e, 'V1');
  assert.ok(brief.includes(`git diff ${base}..${tip}`));
  assert.match(out, /^B1 landed at /m);
  const r = e.run(['revert', 'B1', '--why', 'a mistake']);
  assert.equal(r.code, 1);
  assert.match(r.err, /B1 not reverted: its commits were on main before it landed, and the tool cannot tell them apart from \w+ /);
  assert.equal(git(e.dir, 'rev-parse', 'main'), tip);
}));

test('with deliver pr, work merged before the report under an issue key is in the review and in the revert', withEnv({}, (e) => {
  let forge;
  const { before, wt, twin, report } = faultyProbe(e, { start: () => { ({ forge } = prBoard(e)); } });
  const tip = commitFile(wt, 'about.txt', 'about us\n', 'PROJ-7: about page');
  forgeTakes(e, forge, git(wt, 'branch', '--show-current'));
  git(forge, 'merge', '-q', '--no-ff', '-m', 'Merge pull request #1', 'FETCH_HEAD');
  git(forge, 'push', '-q', 'origin', 'main');
  git(e.dir, 'fetch', '-q', 'origin');
  report([twin]);
  const { brief, out } = judge(e, 'V1');
  assert.ok(brief.includes(`git diff ${before}..${tip}`));
  assert.doesNotMatch(brief, /no commit of its own/);
  assert.match(out, /^B1 landed at /m);
  assert.match(e.ok(['revert', 'B1', '--why', 'a mistake']), /^B1 revert made at \w+ on branch /m);
}));
