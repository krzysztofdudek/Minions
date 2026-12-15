import assert from 'node:assert/strict';
import { git, commitFile } from './helpers.mjs';
import { prBoard, forgeTakes, forgeMoves, oneBatch } from './deliver-pr-kit.mjs';

export function landedThroughPr(e) {
  const { origin, forge } = prBoard(e);
  const { wt, branch } = oneBatch(e);
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  e.ok(['pr', 'B1', 'https://forge.example/pull/20']);
  forgeTakes(e, forge, branch);
  git(forge, 'merge', '--no-ff', '-q', '-m', 'Merge pull request #20', 'FETCH_HEAD');
  git(forge, 'push', '-q', 'origin', 'main');
  assert.match(e.ok(['land', 'B1']), /^B1 landed at /m);
  return { origin, forge };
}

export function rebasedOnForge(e, forge, origin, wt, branch, extra = null) {
  git(wt, 'push', '-q', origin, branch);
  forgeMoves(forge, 'other.txt', 'someone else\n', 'unrelated work');
  git(forge, 'fetch', '-q', 'origin');
  git(forge, 'checkout', '-q', '-b', branch, `origin/${branch}`);
  git(forge, 'rebase', '-q', 'origin/main');
  if (extra) commitFile(forge, extra, 'added on the forge\n', 'a suggestion taken');
  git(forge, 'push', '-q', '-f', 'origin', branch);
  git(forge, 'checkout', '-q', 'main');
  git(forge, 'merge', '--no-ff', '-q', '-m', 'Merge pull request #7', branch);
  git(forge, 'push', '-q', 'origin', 'main');
  return git(forge, 'rev-parse', 'HEAD');
}
