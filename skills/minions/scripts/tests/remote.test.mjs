import { test } from 'node:test';
import { quote } from '../lib/util.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, git, SCRIPT, TOOL, BIN, PATIENCE } from './helpers.mjs';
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
const after = (cmd) => cmd.slice(cmd[0] === 'node' ? 2 : 1);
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
const argv = after(words(prompt.match(/Run: (.*?)\\. Do what it prints/)[1]));
const brief = run(argv);
out.brief = brief.stdout + brief.stderr;
const ROLE
fs.writeFileSync(seen, JSON.stringify(out));
spawnSync('git', ['-C', repo, 'worktree', 'remove', '--force', wt], { stdio: 'ignore' });
fs.rmSync(path.dirname(wt), { recursive: true, force: true });
process.exit(out.exit ?? 0);
`;

const LEAD_PART = `const answer = after(words(line(out.brief, /yours to decide: (.*)$/m))).map((w) => (w === '…' ? 'use sqlite' : w));
out.answer = run(answer);
const finish = after(words(line(out.brief, /^((?:node "[^"]*"|minions) lead L\\d+ .*)$/m))).map((w) => (w.startsWith('<D|') ? 'Q1' : w.startsWith('<') ? 'answered' : w));
const done = run(finish);
out.finish = done.stdout + done.stderr;
out.exit = done.status;`;

const REVIEWER_PART = `const inbox = line(brief.stdout, /^(\\S*inbox\\S*\\.json)$/m);
out.inbox = inbox;
fs.writeFileSync(inbox, JSON.stringify({ findings: [], covered: 'everything' }));
const v = run(after(words(line(brief.stdout, /Then run: (.*)/))));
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
  // A line another process is still writing does not parse yet: skip it; a later read sees it whole.
  const whole = (l) => { try { return [JSON.parse(l)]; } catch { return []; } };
  const events = () => fs.readdirSync(path.join(dir, '.minions', 'events')).flatMap((f) => fs.readFileSync(path.join(dir, '.minions', 'events', f), 'utf8').split(/\r?\n/).filter(Boolean).flatMap(whole));
  const of = (kind) => events().filter((x) => x.do === kind);
  const settle = async () => {
    const end = Date.now() + PATIENCE;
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

test('remote: a lead in another session, on a board that is not the top of the main checkout, gets --root and every command of its brief carries it', withEnv({ plain: true }, async (e) => {
  const dir = path.join(e.dir, 'board');
  fs.mkdirSync(dir);
  const b = board(e, dir);
  const seen = path.join(e.base, 'lead.json');
  b.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  b.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  b.ok(['set', 'runner.worker.cmd', `${script(e, 'stuck.mjs', STUCK)} {prompt}`, '--words', 'w']);
  b.ok(['set', 'runner.lead.cmd', `${script(e, 'lead.mjs', away(LEAD_PART))} {repo} {ref} ${quote(seen)} {prompt}`, '--words', 'w']);
  b.ok(['set', 'runner.lead.session', 'remote', '--words', 'w']);
  b.ok(['engine', 'on', '--words', 'drive']);
  b.ok(['add', '--tag', 'feature:work', 'one', '--c', 'works', '--area', 'db', '--words', 'w']);
  b.tick();
  await b.settle();
  assert.match(b.tick(), /A2 lead lead started on L1/);
  await b.settle();
  const out = JSON.parse(fs.readFileSync(seen, 'utf8'));
  const root = fs.realpathSync.native(dir).split(path.sep).join('/');
  assert.equal(out.prompt, `You are a Minions lead. Run: ${TOOL} brief L1 --raised --root ${root}. Do what it prints. End with the one line the tool gives you.`);
  assert.match(out.brief, new RegExp(`answer Q1 "…" --root ${root}$`, 'm'));
  assert.match(out.brief, new RegExp(`lead L1 --made <D\\|Q\\|card\\|B\\|V> --note "<what you decided and why, one line>" --root ${root}$`, 'm'));
  assert.equal(out.exit, 0, out.finish);
  assert.equal(b.json(['show', 'L1']).state, 'closed');
  assert.match(b.ok(['show', 'Q1']), /answered by lead: use sqlite/);
}));

test('remote: a worker brief read with --root prints its run and report commands with --root', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['add', '--tag', 'feature:work', 'one', '--c', 'works', '--area', 'a', '--words', 'w']);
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

test('remote: a reviewer in another session, at a path with a space, gets no --root, finds the record from its checkout and hands in its verdict through an inbox path with no space', withEnv({ name: 'my repo', plain: true }, async (e) => {
  const b = board(e, e.dir);
  const seen = path.join(e.base, 'reviewer.json');
  b.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  b.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  b.ok(['set', 'runner.worker.cmd', `${script(e, 'worker.mjs', WORKER)} {prompt}`, '--words', 'w']);
  b.ok(['set', 'runner.reviewer.cmd', `${script(e, 'reviewer.mjs', away(REVIEWER_PART))} {repo} {ref} ${quote(seen)} {prompt}`, '--words', 'w']);
  b.ok(['set', 'runner.reviewer.session', 'remote', '--words', 'w']);
  b.ok(['engine', 'on', '--words', 'drive']);
  b.ok(['add', '--tag', 'feature:work', 'secure it', '--c', '[see] it is safe', '--class', 'critical', '--area', 'auth', '--words', 'w']);
  b.tick();
  await b.settle();
  assert.match(b.tick(), /A2 reviewer r1 started on V1/);
  await b.settle();
  const out = JSON.parse(fs.readFileSync(seen, 'utf8'));
  assert.match(out.prompt, /^You are a Minions reviewer\. Run: node \S+ brief V1 --code [a-z0-9]{12}\. Do what it prints\. End with the one line the tool gives you\.$/);
  assert.ok(out.prompt.includes(`Run: ${TOOL} brief V1 --code `), out.prompt);
  assert.doesNotMatch(out.inbox, /\s/);
  assert.equal(out.exit, 0, out.verdict);
  assert.ok(!fs.existsSync(out.inbox));
  b.tick();
  assert.equal(b.json(['show', 'V1']).verdict.verdict, 'approve');
}));

test('remote: a reviewer in another session on a board in a folder whose name holds spaces gets --record, and every command of its brief carries it', withEnv({ name: 'my repo', plain: true }, async (e) => {
  const dir = path.join(e.dir, 'Topics', '2026.12.04 - Minions Skill');
  fs.mkdirSync(dir, { recursive: true });
  const b = board(e, dir);
  const seen = path.join(e.base, 'reviewer.json');
  b.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  b.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  b.ok(['set', 'runner.worker.cmd', `${script(e, 'worker.mjs', WORKER)} {prompt}`, '--words', 'w']);
  b.ok(['set', 'runner.reviewer.cmd', `${script(e, 'reviewer.mjs', away(REVIEWER_PART))} {repo} {ref} ${quote(seen)} {prompt}`, '--words', 'w']);
  b.ok(['set', 'runner.reviewer.session', 'remote', '--words', 'w']);
  b.ok(['engine', 'on', '--words', 'drive']);
  b.ok(['add', '--tag', 'feature:work', 'secure it', '--c', '[see] it is safe', '--class', 'critical', '--area', 'auth', '--words', 'w']);
  b.tick();
  await b.settle();
  assert.match(b.tick(), /A2 reviewer r1 started on V1/);
  await b.settle();
  const out = JSON.parse(fs.readFileSync(seen, 'utf8'));
  assert.match(out.prompt, /^You are a Minions reviewer\. Run: node \S+ brief V1 --code [a-z0-9]{12} --record 2026-12-04-minions-skill-[0-9a-f]{6}\. Do what it prints\. End with the one line the tool gives you\.$/);
  assert.ok(out.prompt.includes(`Run: ${TOOL} brief V1 --code `), out.prompt);
  assert.equal(out.exit, 0, out.brief + out.verdict);
  b.tick();
  assert.equal(b.json(['show', 'V1']).verdict.verdict, 'approve');
}));

test('remote: a worker that brings its own checkout is started on a board in a folder whose name holds spaces, and its prompt leads there', withEnv({}, async (e) => {
  const dir = path.join(e.dir, 'Topics', '2026.12.04 - Minions Skill');
  fs.mkdirSync(dir, { recursive: true });
  const b = board(e, dir);
  const seen = path.join(e.base, 'worker.txt');
  b.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  b.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  b.ok(['set', 'runner.worker.cmd', `${script(e, 'seen.mjs', "import fs from 'node:fs';\nfs.writeFileSync(process.argv[2], process.argv[3]);\n")} ${quote(seen)} {prompt}`, '--words', 'w']);
  b.ok(['set', 'runner.worker.session', 'remote', '--words', 'w']);
  b.ok(['set', 'dispatch.bring', 'true', '--words', 'w']);
  b.ok(['engine', 'on', '--words', 'drive']);
  b.ok(['add', '--tag', 'feature:work', 'one', '--c', 'works', '--area', 'a', '--words', 'w']);
  assert.match(b.tick(), /A1 worker w1 started on B1/);
  await b.settle();
  const prompt = fs.readFileSync(seen, 'utf8');
  assert.match(prompt, /^[A-Za-z0-9 .,:\-_/]+$/);
  const id = prompt.match(/run: node \S+ brief B1 --record (\S+?)\. Do what/)?.[1];
  assert.ok(id, prompt);
  const wt = path.join(e.base, 'own');
  git(e.dir, 'worktree', 'add', '-q', '-b', 'mine', wt, 'main');
  const brief = e.ok(['brief', 'B1', '--record', id], { cwd: wt });
  assert.match(brief, /^B1 lives here now: /m);
  assert.ok(brief.split(/\r?\n/).includes(`Then run: minions report B1 --record ${id}`), brief);
  const unknown = e.run(['brief', 'B1', '--record', 'no-such'], { cwd: wt });
  assert.equal(unknown.code, 1);
  assert.match(unknown.err, /knows no record named no-such\ndo: /);
}));

test('remote: a runner template without {prompt} gets the prompt on standard input, and the review code is in no file of the record while the reviewer runs', withEnv({ plain: true }, async (e) => {
  const b = board(e, e.dir);
  const seen = path.join(e.base, 'reviewer.json');
  const held = path.join(e.base, 'held.json');
  const spy = `const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((x) => (x.isDirectory() ? walk(path.join(d, x.name)) : [path.join(d, x.name)]));
const files = walk(${JSON.stringify(path.join(e.dir, '.minions'))}).map((f) => [f, fs.readFileSync(f, 'utf8')]);
fs.writeFileSync(${JSON.stringify(held)}, JSON.stringify(files));
`;
  b.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  b.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  b.ok(['set', 'runner.worker.cmd', `${script(e, 'worker.mjs', WORKER)} {prompt}`, '--words', 'w']);
  b.ok(['set', 'runner.reviewer.cmd', `${script(e, 'reviewer.mjs', away(spy + REVIEWER_PART))} {repo} {ref} ${quote(seen)}`, '--words', 'w']);
  b.ok(['set', 'runner.reviewer.session', 'remote', '--words', 'w']);
  b.ok(['engine', 'on', '--words', 'drive']);
  b.ok(['add', '--tag', 'feature:work', 'secure it', '--c', '[see] it is safe', '--class', 'critical', '--area', 'auth', '--words', 'w']);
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

test('remote: the events a test reads skip a line that is still being written, and count it once it is whole', withEnv({}, (e) => {
  const b = board(e, e.dir);
  b.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  b.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  const before = b.events().length;
  const file = path.join(e.dir, '.minions', 'events', 'writing.jsonl');
  const line = '{"id":"lead.9","n":9,"at":"2026-12-07T10:00:00Z","by":"lead","do":"card.add","no":9}';
  fs.writeFileSync(file, line.slice(0, 40));
  assert.equal(b.events().length, before);
  fs.writeFileSync(file, `${line}\n`);
  assert.equal(b.events().length, before + 1);
}));
