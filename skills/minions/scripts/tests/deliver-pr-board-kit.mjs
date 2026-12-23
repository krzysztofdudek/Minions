import assert from 'node:assert/strict';
import path from 'node:path';
import { script, git, commitFile, cloneRepo, wtOf } from './board.mjs';
import { forgeTakes } from './deliver-pr-kit.mjs';

export { forgeTakes, forgeMoves } from './deliver-pr-kit.mjs';
export { rebasedOnForge } from './deliver-pr-forge-kit.mjs';

export function prBoard(e, init = []) {
  const check = script(e, 'check.mjs', "import fs from 'node:fs';\nprocess.exit(fs.existsSync('broken.txt') || (fs.existsSync('page.txt') && fs.existsSync('clash.txt')) ? 1 : 0);\n");
  const origin = path.join(e.base, 'origin.git');
  git(e.base, 'clone', '-q', '--bare', e.dir, origin);
  git(e.dir, 'remote', 'add', 'origin', origin);
  git(e.dir, 'fetch', '-q', 'origin');
  e.board('the goal', ['--local', ...e.passing(check), ...init]);
  e.ok(['set', 'deliver', 'pr', '--words', 'the collective branch comes after the pull requests']);
  const forge = path.join(e.base, 'forge');
  cloneRepo(origin, forge);
  git(forge, 'config', 'user.name', 'Forge');
  git(forge, 'config', 'user.email', 'forge@example.com');
  git(forge, 'config', 'commit.gpgsign', 'false');
  return { origin, forge };
}

export function oneBatch(e, files = [['page.txt', 'the page\n']]) {
  const card = e.card('a page', '[run] the landing check is green', ['--area', 'pages', '--words', 'make the page']);
  const wt = wtOf(e.ok(['dispatch', String(card)]));
  const branch = git(wt, 'branch', '--show-current');
  let tip = null;
  for (const [f, t] of files) tip = commitFile(wt, f, t, `${card}: ${f}`);
  return { card, wt, branch, tip };
}

export function landedThroughPr(e) {
  const { origin, forge } = prBoard(e);
  const { card, wt, branch } = oneBatch(e);
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  e.ok(['pr', 'B1', 'https://forge.example/pull/20']);
  forgeTakes(e, forge, branch);
  git(forge, 'merge', '--no-ff', '-q', '-m', 'Merge pull request #20', 'FETCH_HEAD');
  git(forge, 'push', '-q', 'origin', 'main');
  assert.match(e.ok(['land', 'B1']), /^B1 landed at /m);
  return { card, origin, forge };
}
