import fs from 'node:fs';
import path from 'node:path';
import { script, git, commitFile, cloneRepo } from './helpers.mjs';

export const wtOf = (out) => out.match(/^B\d+ open: .* · (.+)$/m)[1];

export function prBoard(e, init = []) {
  const check = script(e, 'check.mjs', "import fs from 'node:fs';\nprocess.exit(fs.existsSync('broken.txt') || (fs.existsSync('page.txt') && fs.existsSync('clash.txt')) ? 1 : 0);\n");
  const origin = path.join(e.base, 'origin.git');
  git(e.base, 'clone', '-q', '--bare', e.dir, origin);
  git(e.dir, 'remote', 'add', 'origin', origin);
  git(e.dir, 'fetch', '-q', 'origin');
  e.ok(['init', 'the goal', '--words', 'go', '--local', '--check', `fast=${check}`, ...init]);
  e.ok(['set', 'deliver', 'pr', '--words', 'the collective branch comes after the pull requests']);
  const forge = path.join(e.base, 'forge');
  cloneRepo(origin, forge);
  git(forge, 'config', 'user.name', 'Forge');
  git(forge, 'config', 'user.email', 'forge@example.com');
  git(forge, 'config', 'commit.gpgsign', 'false');
  return { origin, forge };
}

export function forgeTakes(e, forge, branch) {
  git(forge, 'fetch', '-q', 'origin');
  git(forge, 'checkout', '-q', 'main');
  git(forge, 'reset', '-q', '--hard', 'origin/main');
  git(forge, 'fetch', '-q', e.dir, `refs/heads/${branch}`);
  return git(forge, 'rev-parse', 'FETCH_HEAD');
}

export function forgeMoves(forge, file, text, msg) {
  git(forge, 'fetch', '-q', 'origin');
  git(forge, 'checkout', '-q', 'main');
  git(forge, 'reset', '-q', '--hard', 'origin/main');
  const c = commitFile(forge, file, text, msg);
  git(forge, 'push', '-q', 'origin', 'main');
  return c;
}

export function oneBatch(e, files = [['page.txt', 'the page\n']]) {
  e.ok(['add', 'a page', '--c', '[run] the landing check is green', '--area', 'pages', '--words', 'make the page']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  const branch = git(wt, 'branch', '--show-current');
  let tip = null;
  for (const [f, t] of files) tip = commitFile(wt, f, t, `1: ${f}`);
  return { wt, branch, tip };
}
