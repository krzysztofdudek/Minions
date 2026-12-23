import { git, commitFile } from './helpers.mjs';
import { forgeMoves } from './deliver-pr-kit.mjs';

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
