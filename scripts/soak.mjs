// Runs the whole test suite, or the named test files, many times, several at once on few cores, on a copy of the checkout.
// A round fails when a test fails or when it leaves anything in its own temporary folder.
// In the dev container: scripts/soak.sh [--runs 50] [--at-once 3] [--cores 4] [--from 1] [<test file> …]; --from is the number of the first round.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  if (i < 0) return fallback;
  const n = Number(args[i + 1]);
  if (!Number.isInteger(n) || n < 1) {
    console.error(`--${name} is a whole number above 0, got ${args[i + 1]}`);
    process.exit(2);
  }
  return n;
};
const files = args.filter((arg, i) => !arg.startsWith('--') && !args[i - 1]?.startsWith('--'));
const from = opt('from', 1);
const runs = opt('runs', 50);
const atOnce = opt('at-once', 3);
const cores = Math.min(opt('cores', 4), os.availableParallelism());
const pinned = process.platform === 'linux' && spawnSync('taskset', ['--version']).status === 0;

const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'minions-soak-')));
const copy = path.join(base, 'checkout');
const SKIP = new Set(['.git', 'node_modules']);
fs.cpSync(ROOT, copy, { recursive: true, filter: (from) => !SKIP.has(path.basename(from)) });
// some tests ask git which files the repository holds, so the copy is a repository of its own
for (const git of [['init', '-q'], ['add', '-A'], ['-c', 'user.name=soak', '-c', 'user.email=soak@example.com', '-c', 'commit.gpgsign=false', 'commit', '-qm', 'soak']]) {
  const done = spawnSync('git', git, { cwd: copy, encoding: 'utf8' });
  if (done.status !== 0) {
    console.error(`cannot make the copy a repository: ${(done.stderr || done.error?.message || '').trim()}`);
    process.exit(2);
  }
}

console.log(`${runs} rounds of ${files.length ? files.join(', ') : 'the suite'}, ${atOnce} at once on ${cores} cores${pinned ? '' : ' (not pinned: no taskset)'}, on a copy in ${copy}`);

function one(no) {
  // the suite still assumes a temporary folder whose path holds no space
  const tmp = path.join(base, `run${no}`);
  fs.mkdirSync(tmp);
  const log = path.join(base, `round ${no}.log`);
  const test = ['--test', '--test-reporter=tap', ...files];
  const cmd = pinned ? ['taskset', ['-c', `0-${cores - 1}`, process.execPath, ...test]] : [process.execPath, test];
  const started = Date.now();
  return new Promise((resolve) => {
    const child = spawn(cmd[0], cmd[1], { cwd: copy, env: { ...process.env, TMPDIR: tmp, TMP: tmp, TEMP: tmp }, stdio: ['ignore', 'pipe', 'pipe'] });
    const out = fs.createWriteStream(log);
    child.stdout.pipe(out);
    child.stderr.pipe(out);
    child.on('close', (code) => {
      out.end(() => {
        const secs = (Date.now() - started) / 1000;
        const text = fs.readFileSync(log, 'utf8');
        const failed = [...text.matchAll(/^not ok \d+ - (.*)$/gm)].map((m) => m[1]);
        const pass = text.match(/^# pass (\d+)$/m)?.[1] ?? '?';
        const left = fs.readdirSync(tmp);
        const ok = code === 0 && !failed.length && !left.length;
        console.log(`round ${no}: ${ok ? 'green' : 'RED'} · ${secs.toFixed(1)} s · ${pass} passed${failed.length ? ` · failed: ${failed.join(' | ')}` : ''}${left.length ? ` · left behind: ${left.join(', ')}` : ''}`);
        if (ok) {
          fs.rmSync(log, { force: true });
          fs.rmSync(tmp, { recursive: true, force: true });
        }
        resolve({ ok, secs });
      });
    });
  });
}

const results = [];
let next = from;
await Promise.all(Array.from({ length: Math.min(atOnce, runs) }, async () => {
  while (next < from + runs) results.push(await one(next++));
}));
const red = results.filter((r) => !r.ok).length;
const secs = results.map((r) => r.secs).sort((a, b) => a - b);
console.log(`${runs - red} of ${runs} rounds green · a round took ${secs[0].toFixed(1)} to ${secs[secs.length - 1].toFixed(1)} s, median ${secs[Math.floor(secs.length / 2)].toFixed(1)} s`);
if (red) {
  console.log(`the logs and folders of the red rounds stay in ${base}`);
  process.exit(1);
}
fs.rmSync(base, { recursive: true, force: true });
