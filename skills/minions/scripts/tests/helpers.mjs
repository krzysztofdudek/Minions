import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const SCRIPT = path.resolve(HERE, '..', 'minions.mjs');
export const BIN = path.resolve(HERE, '..', '..', '..', '..', 'bin');

export function tmpDir(prefix = 'minions-test-') {
  return fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
}

export function git(cwd, ...args) {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout.trim();
}

export function makeRepo(dir) {
  fs.mkdirSync(dir, { recursive: true });
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'config', 'user.name', 'Test');
  git(dir, 'config', 'user.email', 'test@example.com');
  git(dir, 'config', 'core.autocrlf', 'false');
  git(dir, 'config', 'commit.gpgsign', 'false');
  fs.writeFileSync(path.join(dir, 'README.md'), 'hello\n');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'start');
  return dir;
}

export function commitFile(dir, file, text, msg = `change ${file}`) {
  fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
  fs.writeFileSync(path.join(dir, file), text);
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', msg);
  return git(dir, 'rev-parse', 'HEAD');
}

export function node(code) {
  return `node -e "${code.replace(/"/g, '\\"')}"`;
}

export class Env {
  constructor({ git: withGit = true, name = 'repo' } = {}) {
    this.base = tmpDir();
    this.dir = path.join(this.base, name);
    if (withGit) makeRepo(this.dir);
    else fs.mkdirSync(this.dir, { recursive: true });
    this.wt = path.join(this.base, 'worktrees');
  }
  env(extra = {}) {
    const PATH = [BIN, process.env.PATH].join(path.delimiter);
    const base = { ...process.env };
    delete base.MINIONS_ROOT;
    delete base.MINIONS_DIR;
    delete base.MINIONS_BY;
    delete base.MINIONS_REVIEW_CODE;
    const e = { ...base, PATH, MINIONS_WORKTREES: path.join(this.wt, '{name}'), MINIONS_HOME: path.join(this.base, 'home'), ...extra };
    for (const [k, v] of Object.entries(extra)) if (v === undefined) delete e[k];
    return e;
  }
  run(args, { cwd = this.dir, input, env = {} } = {}) {
    const r = spawnSync(process.execPath, [SCRIPT, ...args], { cwd, encoding: 'utf8', input, env: this.env(env) });
    const res = { code: r.status, out: r.stdout ?? '', err: r.stderr ?? '' };
    res.all = res.out + res.err;
    return res;
  }
  ok(args, opts) {
    const r = this.run(args, opts);
    if (r.code !== 0) throw new Error(`minions ${args.join(' ')} exited ${r.code}\n${r.all}`);
    return r.out;
  }
  json(args, opts) {
    return JSON.parse(this.ok([...args, '--json'], opts));
  }
  events() {
    const dir = path.join(this.dir, '.minions', 'events');
    return fs.readdirSync(dir).flatMap((f) => fs.readFileSync(path.join(dir, f), 'utf8').split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l)));
  }
  async cleanup() {
    for (let i = 0; ; i++) {
      try {
        fs.rmSync(this.base, { recursive: true, force: true });
        return;
      } catch (err) {
        if (i >= 80 || !['EBUSY', 'EPERM', 'ENOTEMPTY'].includes(err.code)) throw err;
        await new Promise((r) => setTimeout(r, 250));
      }
    }
  }
}

export function withEnv(opts, fn) {
  return async (t) => {
    const e = new Env(opts);
    try {
      await fn(e, t);
    } finally {
      await e.cleanup();
    }
  };
}

export function script(env, name, code) {
  const file = path.join(env.base, 'scripts', name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, code);
  return `node "${file}"`;
}

export function codeOf(out) {
  return out.match(/--code ([a-z0-9]+)/)?.[1];
}

export async function stopServer(e, child) {
  if (child.exitCode != null || child.signalCode != null) return;
  const closed = new Promise((r) => child.once('close', r));
  const r = e.run(['serve', '--stop']);
  const late = setTimeout(() => child.kill('SIGKILL'), 15000);
  await closed;
  clearTimeout(late);
  if (r.code !== 0) throw new Error(`serve --stop exited ${r.code}: ${r.all}`);
}
