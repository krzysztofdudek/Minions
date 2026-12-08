import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { makeRepo, script, git, SCRIPT, PATIENCE, stopByCommand, track } from './helpers.mjs';
import { pidAlive } from '../lib/util.mjs';

export const S = JSON.stringify(SCRIPT);
export const HEAD = `import fs from 'node:fs';\nimport path from 'node:path';\nimport { spawnSync } from 'node:child_process';\nconst m = (...a) => { const r = spawnSync(process.execPath, [${S}, ...a], { encoding: 'utf8' }); process.stdout.write(r.stdout + r.stderr); return r; };\nconst label = process.argv[2].match(/brief ([BVL]\\d+)/)[1];\nconst git = (...a) => spawnSync('git', a, { stdio: 'ignore' });\n`;
export const WORK = `const f = 'work-' + label + '.txt';
fs.writeFileSync(f, 'x\\n');
git('add', '-A');
git('commit', '-q', '-m', 'work ' + label);
m('report', label, '--done', 'all', '--note', 'see ' + f);
`;
export const WORKER = HEAD + WORK;
export const WAITS = `${HEAD}const flag = path.join(process.env.MINIONS_ROOT, '..', 'release-' + path.basename(process.env.MINIONS_ROOT));
for (const end = Date.now() + ${PATIENCE}; !fs.existsSync(flag) && Date.now() < end;) await new Promise((r) => setTimeout(r, 100));
${WORK}`;
export const LIMITED = `${HEAD}const said = ${JSON.stringify("You've hit your weekly limit · resets 2am (Europe/Warsaw)")};
console.log(JSON.stringify({ type: 'result', subtype: 'success', is_error: true, result: said }));
process.exit(1);
`;

export function raw(url, p = '/') {
  const u = new URL(url);
  const started = Date.now();
  return new Promise((resolve, reject) => {
    let answered = null;
    const req = http.request({ host: u.hostname, port: u.port, path: p, headers: { host: u.host } }, (res) => {
      answered = res.statusCode;
      let data = '';
      res.on('data', (d) => (data += d));
      res.on('end', () => resolve({ status: res.statusCode, body: data }));
    });
    req.on('error', (err) => {
      const how = `${req.reusedSocket ? 'on a connection kept open from an earlier request' : 'on a new connection'}, ${answered == null ? 'before any answer' : `after an answer ${answered} began`}, ${Date.now() - started} ms after it was sent`;
      reject(Object.assign(new Error(`GET ${url.replace(/\/$/, '')}${p} failed ${how}: ${err.message}`, { cause: err }), { code: err.code }));
    });
    req.end();
  });
}

// what a test that fails shows of each hub it started: whether it started, whether it still runs, and what it wrote
export function hubsText(hubs) {
  if (!hubs.length) return '--- no hub started in this test';
  return hubs.map(({ name, child, url, out, err }) => {
    const ended = child.exitCode != null || child.signalCode != null ? `ended with ${child.exitCode ?? child.signalCode}` : 'still runs';
    return `--- hub ${name}: started at ${url} (pid ${child.pid}), ${ended}; it wrote:\n${out() || '(nothing)'}\n--- hub ${name}, its errors:\n${err() || '(nothing)'}`;
  }).join('\n');
}

export const state = async (url) => JSON.parse((await raw(url, '/state?scan')).body);
// a hub looks at its boards again when its state is asked with scan, as the page does, not only every few seconds
export const rescanned = (hub, fn) => async () => {
  await state(hub.url);
  return fn();
};

export function startHub(e, home, extra = [], { env = {}, script = SCRIPT } = {}) {
  const child = track(spawn(process.execPath, [script, 'hub', '--port', '0', ...extra], { cwd: e.base, env: e.env({ MINIONS_HOME: home, ...env }) }));
  let out = '';
  let err = '';
  const got = new Promise((resolve, reject) => {
    child.stdout.on('data', (d) => {
      out += d;
      const m = out.match(/^(http:\/\/\S+)\n/m);
      if (m) resolve({ child, url: m[1], out: () => out, err: () => err });
    });
    child.stderr.on('data', (d) => (err += d));
    child.on('close', (code) => reject(new Error(`hub ended with ${code}: ${out}${err}`)));
  });
  return got;
}

export async function stopHub(e, home, child) {
  if (child.exitCode != null || child.signalCode != null) return '';
  return stopByCommand(e, child, ['hub', '--stop'], { cwd: e.base, env: { MINIONS_HOME: home } });
}

export async function until(what, fn, ms = PATIENCE) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error(`timed out: ${typeof what === 'function' ? what() : what}`);
    await new Promise((r) => setTimeout(r, 150));
  }
}

export function home(e, name, settings = {}) {
  const dir = path.join(e.base, name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify(settings));
  return dir;
}

export function board(e, name, { worker = WORKER, engine = true, shared = false } = {}) {
  const dir = path.join(e.base, 'boards', name);
  makeRepo(dir);
  e.ok(['init', `${name} goal`, '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`, ...(shared ? ['--shared'] : [])], { cwd: dir });
  e.ok(['set', 'runner.worker.cmd', `${script(e, `${name}-worker.mjs`, worker)} {prompt}`, '--words', 'use the script'], { cwd: dir });
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on'], { cwd: dir });
  if (engine) e.ok(['engine', 'on', '--words', 'drive'], { cwd: dir });
  return dir;
}

export const column = (e, dir, no) => e.json(['show', String(no)], { cwd: dir }).column;
export const eventsOf = (dir) => fs.readdirSync(path.join(dir, '.minions', 'events')).flatMap((f) => fs.readFileSync(path.join(dir, '.minions', 'events', f), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)));

export async function agentsDone(dirs) {
  await until('agents end', () => dirs.every((d) => {
    const ev = eventsOf(d);
    return ev.filter((x) => x.do === 'agent.start').every((a) => ev.some((x) => x.do === 'agent.end' && x.agent === a.id) || !pidAlive(a.pid));
  }));
}

// Windows ends a process outright on a signal, before any handler runs: a process started with this env does the same on every system
export function windowsSignals(e) {
  const file = path.join(e.base, 'scripts', 'windows-signals.cjs');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `for (const name of ['on', 'once', 'addListener', 'prependListener', 'prependOnceListener']) {
  const was = process[name].bind(process);
  process[name] = (ev, fn) => (ev === 'SIGTERM' ? process : was(ev, fn));
}
`);
  return { NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ''} --require ${JSON.stringify(file)}`.trim() };
}

// Windows ends a killed process with exit code 1 and no signal: a process started with this env does the same on every system
export function windowsKill(e) {
  const file = path.join(e.base, 'scripts', 'windows-kill.cjs');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, "process.on('SIGTERM', () => process.exit(1));\n");
  return { NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ''} --require ${JSON.stringify(file)}`.trim() };
}
