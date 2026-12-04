import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

export const CHECK_CMD = 'node check.mjs';

const CHECK_SRC = `import fs from 'node:fs';
import path from 'node:path';
let n = 0;
const walk = (d) => {
  if (!fs.existsSync(d)) return;
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p);
    else if (fs.statSync(p).size === 0) { console.log('check: empty file ' + p); process.exit(1); }
    else n++;
  }
};
walk('src');
console.log('check: ok, ' + n + ' files');
`;

export function tmpDir(prefix) {
  return fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
}

export function git(cwd, args) {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')} in ${cwd}: ${r.stderr || r.stdout}`);
  return (r.stdout ?? '') + (r.stderr ?? '');
}

export function runCheck(cwd) {
  const r = spawnSync(process.execPath, ['check.mjs'], { cwd, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`check failed in ${cwd}: ${r.stdout}${r.stderr}`);
  return (r.stdout ?? '').trim();
}

export function makeRepo(base, branch = 'feature') {
  const dir = path.join(base, 'repo');
  fs.mkdirSync(dir, { recursive: true });
  git(dir, ['init', '-q', '-b', 'main']);
  git(dir, ['config', 'user.name', 'Bench']);
  git(dir, ['config', 'user.email', 'bench@example.com']);
  git(dir, ['config', 'commit.gpgsign', 'false']);
  fs.writeFileSync(path.join(dir, 'check.mjs'), CHECK_SRC);
  fs.writeFileSync(path.join(dir, 'README.md'), 'A throwaway repository for the process benchmark.\n');
  git(dir, ['add', '-A']);
  git(dir, ['commit', '-q', '-m', 'Start']);
  git(dir, ['checkout', '-q', '-b', branch]);
  return dir;
}

export function writeAndCommit(cwd, file, text, message) {
  const p = path.join(cwd, ...file.split('/'));
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, text);
  git(cwd, ['add', '-A']);
  git(cwd, ['commit', '-q', '-m', message]);
}

export function doTasks(cwd, tasks, label) {
  for (const t of tasks) writeAndCommit(cwd, t.file, `${t.title}\n`, `${label(t)}: ${t.title}`);
}

export const FIX_MARK = 'fixed after review';

export function doFix(cwd, task, label) {
  const p = path.join(cwd, ...task.file.split('/'));
  fs.appendFileSync(p, `${FIX_MARK}\n`);
  git(cwd, ['add', '-A']);
  git(cwd, ['commit', '-q', '-m', `${label}: fix what the review found`]);
}

export function diskSize(dir) {
  let bytes = 0;
  let files = 0;
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.isFile()) {
        files++;
        bytes += fs.statSync(p).size;
      }
    }
  };
  if (fs.existsSync(dir)) walk(dir);
  return { bytes, files };
}

export function slug(text, max = 30) {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, max).replace(/-$/, '');
}
