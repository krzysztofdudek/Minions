import { test } from 'node:test';
import { quote } from '../lib/util.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, SCRIPT, BIN } from './helpers.mjs';
import { pidAlive } from '../lib/util.mjs';

const S = JSON.stringify(SCRIPT);

const AWAY = `import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
const words = (line) => {
  const a = [];
  let cur = null;
  let q = null;
  for (const ch of line) {
    if (q) { if (ch === q) q = null; else cur += ch; continue; }
    if (ch === '"' || ch === "'") { q = ch; cur = cur ?? ''; continue; }
    if (/\\s/.test(ch)) { if (cur != null) a.push(cur); cur = null; continue; }
    cur = (cur ?? '') + ch;
  }
  if (cur != null) a.push(cur);
  return a;
};
const env = { ...process.env };
for (const k of Object.keys(env)) if (k.startsWith('MINIONS_')) delete env[k];
const pk = Object.keys(env).find((k) => k.toUpperCase() === 'PATH') ?? 'PATH';
env[pk] = String(env[pk] ?? '').split(path.delimiter).filter((d) => d !== ${JSON.stringify(BIN)}).join(path.delimiter);
const [repo, ref, seen] = process.argv.slice(2);
const prompt = process.argv[5] ?? fs.readFileSync(0, 'utf8');
const wt = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'remote-wt-')), 'wt');
spawnSync('git', ['-C', repo, 'worktree', 'add', '-q', '--detach', wt, ref || 'HEAD'], { stdio: 'ignore' });
const run = (a) => spawnSync(process.execPath, [${S}, ...a], { encoding: 'utf8', cwd: wt, env });
const line = (text, re) => (text.match(re) || [])[1];
const out = { prompt };
const argv = words(prompt.match(/Run: (.*?)\\. Do what it prints/)[1]).slice(1);
const brief = run(argv);
out.brief = brief.stdout + brief.stderr;
const ROLE
fs.writeFileSync(seen, JSON.stringify(out));
spawnSync('git', ['-C', repo, 'worktree', 'remove', '--force', wt], { stdio: 'ignore' });
fs.rmSync(path.dirname(wt), { recursive: true, force: true });
process.exit(out.exit ?? 0);
`;

const LEAD_PART = `const answer = words(line(out.brief, /yours to decide: (.*)$/m)).slice(1).map((w) => (w === '…' ? 'use sqlite' : w));
out.answer = run(answer);
const finish = words(line(out.brief, /^(\\S+ lead L\\d+ .*)$/m)).slice(1).map((w) => (w.startsWith('<') ? 'answered' : w));
const done = run(finish);
out.finish = done.stdout + done.stderr;
out.exit = done.status;`;

const REVIEWER_PART = `const inbox = line(brief.stdout, /^(\\S*inbox\\S*\\.json)$/m);
out.inbox = inbox;
fs.writeFileSync(inbox, JSON.stringify({ findings: [], covered: 'everything' }));
const v = run(words(line(brief.stdout, /Then run: (.*)/)).slice(1));
out.verdict = v.stdout + v.stderr;
out.exit = v.status;`;

const away = (part) => AWAY.replace('const ROLE', part);

const STUCK = `import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
const label = process.argv[2].match(/brief (B\\d+)/)[1];
const git = (...a) => spawnSync('git', a, { stdio: 'ignore' });
fs.writeFileSync('work-' + label + '.txt', 'x\\n');
git('add', '-A');
git('commit', '-q', '-m', 'work');
const m = (...a) => spawnSync(process.execPath, [${S}, ...a], { stdio: 'inherit' });
if (label === 'B1') {
  fs.writeFileSync(path.join(process.env.MINIONS_ROOT, '.minions', 'local', 'inbox', 'B1.json'), JSON.stringify({ cards: { 1: { state: 'stuck', note: 'which database, postgres or sqlite?' } } }));
  m('report', 'B1');
} else m('report', label, '--done', 'all');
`;

const WORKER = `import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
const label = process.argv[2].match(/brief (B\\d+)/)[1];
const git = (...a) => spawnSync('git', a, { stdio: 'ignore' });
fs.writeFileSync('work-' + label + '.txt', 'x\\n');
git('add', '-A');
git('commit', '-q', '-m', 'work');
spawnSync(process.execPath, [${S}, 'report', label, '--done', 'all'], { stdio: 'inherit' });
`;

function board(e, dir) {
  const run = (args) => e.run(args, { cwd: dir });
  const ok = (args) => e.ok(args, { cwd: dir });
  const events = () => fs.readdirSync(path.join(dir, '.minions', 'events')).flatMap((f) => fs.readFileSync(path.join(dir, '.minions', 'events', f), 'utf8').split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l)));
  const of = (kind) => events().filter((x) => x.do === kind);
  const settle = async () => {
    const end = Date.now() + 30000;
    for (;;) {
      const alive = of('agent.start').filter((a) => !fs.existsSync(path.join(dir, '.minions', 'local', 'agents', `A${a.no}.result.json`)) && !of('agent.end').some((x) => x.agent === a.id) && pidAlive(a.pid));
      if (!alive.length) return;
      if (Date.now() > end) throw new Error('agents still running');
      await new Promise((r) => setTimeout(r, 100));
    }
  };
  const tick = () => ok(['_engine', '--once']);
  return { run, ok, events, of, settle, tick, json: (args) => JSON.parse(ok([...args, '--json'])) };
}

test('remote: a lead in another session, on a board that is not the top of the main checkout, gets --root and every command of its brief carries it', withEnv({}, async (e) => {
  const dir = path.join(e.dir, 'board');
  fs.mkdirSync(dir);
  const b = board(e, dir);
  const seen = path.join(e.base, 'lead.json');
  b.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  b.ok(['set', 'runner.worker.cmd', `${script(e, 'stuck.mjs', STUCK)} {prompt}`, '--words', 'w']);
  b.ok(['set', 'runner.lead.cmd', `${script(e, 'lead.mjs', away(LEAD_PART))} {repo} {ref} ${seen} {prompt}`, '--words', 'w']);
  b.ok(['set', 'runner.lead.session', 'remote', '--words', 'w']);
  b.ok(['engine', 'on', '--words', 'drive']);
  b.ok(['add', 'one', '--c', 'works', '--area', 'db', '--words', 'w']);
  b.tick();
  await b.settle();
  assert.match(b.tick(), /A2 lead lead started on L1/);
  await b.settle();
  const out = JSON.parse(fs.readFileSync(seen, 'utf8'));
  const root = fs.realpathSync.native(dir).split(path.sep).join('/');
  assert.equal(out.prompt, `You are a Minions lead. Run: minions brief L1 --root ${root}. Do what it prints. End with the one line the tool gives you.`);
  assert.match(out.brief, new RegExp(`answer Q1 "…" --root ${root}$`, 'm'));
  assert.match(out.brief, new RegExp(`lead L1 --note "<what you decided and why, one line>" --root ${root}$`, 'm'));
  assert.equal(out.exit, 0, out.finish);
  assert.equal(b.json(['show', 'L1']).state, 'closed');
  assert.match(b.ok(['show', 'Q1']), /answered by lead: use sqlite/);
}));

test('remote: a worker brief read with --root prints its run and report commands with --root', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  e.ok(['add', 'one', '--c', 'works', '--area', 'a', '--words', 'w']);
  e.ok(['dispatch', '1']);
  const elsewhere = path.join(e.base, 'elsewhere');
  fs.mkdirSync(elsewhere);
  const brief = e.ok(['brief', 'B1', '--root', e.dir], { cwd: elsewhere });
  const root = quote(e.dir);
  assert.ok(brief.includes(`\`minions run fast --root ${root}\``), brief);
  assert.ok(brief.split(/\r?\n/).includes(`Then run: minions report B1 --root ${root}`), brief);
  const plain = e.ok(['brief', 'B1']);
  assert.match(plain, /^Then run: minions report B1$/m);
}));

test('remote: a reviewer in another session, at a path with a space, gets no --root, finds the record from its checkout and hands in its verdict through an inbox path with no space', withEnv({ name: 'my repo' }, async (e) => {
  const b = board(e, e.dir);
  const seen = path.join(e.base, 'reviewer.json');
  b.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  b.ok(['set', 'runner.worker.cmd', `${script(e, 'worker.mjs', WORKER)} {prompt}`, '--words', 'w']);
  b.ok(['set', 'runner.reviewer.cmd', `${script(e, 'reviewer.mjs', away(REVIEWER_PART))} {repo} {ref} ${seen} {prompt}`, '--words', 'w']);
  b.ok(['set', 'runner.reviewer.session', 'remote', '--words', 'w']);
  b.ok(['engine', 'on', '--words', 'drive']);
  b.ok(['add', 'secure it', '--c', '[see] it is safe', '--class', 'critical', '--area', 'auth', '--words', 'w']);
  b.tick();
  await b.settle();
  assert.match(b.tick(), /A2 reviewer r1 started on V1/);
  await b.settle();
  const out = JSON.parse(fs.readFileSync(seen, 'utf8'));
  assert.match(out.prompt, /^You are a Minions reviewer\. Run: minions brief V1 --code [a-z0-9]{12}\. Do what it prints\. End with the one line the tool gives you\.$/);
  assert.doesNotMatch(out.inbox, /\s/);
  assert.equal(out.exit, 0, out.verdict);
  assert.ok(!fs.existsSync(out.inbox));
  b.tick();
  assert.equal(b.json(['show', 'V1']).verdict.verdict, 'approve');
}));

test('remote: a reviewer in another session is not started when the record\'s path holds a space and its checkout does not lead to the record; the owner is asked', withEnv({ name: 'my repo' }, async (e) => {
  const dir = path.join(e.dir, 'board');
  fs.mkdirSync(dir);
  const b = board(e, dir);
  b.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  b.ok(['set', 'runner.worker.cmd', `${script(e, 'worker.mjs', WORKER)} {prompt}`, '--words', 'w']);
  b.ok(['set', 'runner.reviewer.cmd', `${script(e, 'reviewer.mjs', 'process.exit(0)\n')} {prompt}`, '--words', 'w']);
  b.ok(['set', 'runner.reviewer.session', 'remote', '--words', 'w']);
  b.ok(['engine', 'on', '--words', 'drive']);
  b.ok(['add', 'secure it', '--c', '[see] it is safe', '--class', 'critical', '--area', 'auth', '--words', 'w']);
  b.tick();
  await b.settle();
  b.tick();
  assert.deepEqual(b.of('agent.start').map((a) => a.role), ['worker']);
  const q = b.of('question').pop();
  assert.equal(q.text, 'A helper to check finished work could not be started, so that work waits. Should someone repair how helpers are started on this machine, or should it be left waiting? This is about: “secure it”');
  assert.match(q.detail, /the reviewer runner cannot start on V1: the record's path .*my repo.* holds a character that a runner prompt cannot carry/);
  b.tick();
  assert.equal(b.of('question').length, 1);
}));

test('remote: a runner template without {prompt} gets the prompt on standard input, and the review code is in no file of the record while the reviewer runs', withEnv({}, async (e) => {
  const b = board(e, e.dir);
  const seen = path.join(e.base, 'reviewer.json');
  const held = path.join(e.base, 'held.json');
  const spy = `const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((x) => (x.isDirectory() ? walk(path.join(d, x.name)) : [path.join(d, x.name)]));
const files = walk(${JSON.stringify(path.join(e.dir, '.minions'))}).map((f) => [f, fs.readFileSync(f, 'utf8')]);
fs.writeFileSync(${JSON.stringify(held)}, JSON.stringify(files));
`;
  b.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  b.ok(['set', 'runner.worker.cmd', `${script(e, 'worker.mjs', WORKER)} {prompt}`, '--words', 'w']);
  b.ok(['set', 'runner.reviewer.cmd', `${script(e, 'reviewer.mjs', away(spy + REVIEWER_PART))} {repo} {ref} ${seen}`, '--words', 'w']);
  b.ok(['set', 'runner.reviewer.session', 'remote', '--words', 'w']);
  b.ok(['engine', 'on', '--words', 'drive']);
  b.ok(['add', 'secure it', '--c', '[see] it is safe', '--class', 'critical', '--area', 'auth', '--words', 'w']);
  b.tick();
  await b.settle();
  assert.match(b.tick(), /A2 reviewer r1 started on V1/);
  await b.settle();
  const out = JSON.parse(fs.readFileSync(seen, 'utf8'));
  const code = out.prompt.match(/--code ([a-z0-9]{12})/)[1];
  assert.equal(out.exit, 0, out.verdict);
  const files = JSON.parse(fs.readFileSync(held, 'utf8'));
  assert.ok(files.some(([f]) => f.endsWith(`${path.sep}A2.json`)));
  assert.deepEqual(files.filter(([, text]) => text.includes(code)).map(([f]) => f), []);
  b.tick();
  assert.equal(b.json(['show', 'V1']).verdict.verdict, 'approve');
}));
