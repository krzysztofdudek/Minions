import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { script, SCRIPT, git, PATIENCE, track } from './helpers.mjs';
import { pidAlive } from '../lib/util.mjs';
import { Ctx } from '../lib/context.mjs';
import { parseArgs } from '../lib/args.mjs';
import { leadMatters } from '../lib/matters.mjs';

export const S = JSON.stringify(SCRIPT);
export const HEAD = `import fs from 'node:fs';\nimport path from 'node:path';\nimport { spawnSync } from 'node:child_process';\nconst m = (...a) => { const r = spawnSync(process.execPath, [${S}, ...a], { encoding: 'utf8' }); process.stdout.write(r.stdout + r.stderr); return r; };\nconst label = process.argv[2].match(/brief ([BVL]\\d+)/)[1];\nconst git = (...a) => spawnSync('git', a, { stdio: 'ignore' });\n`;

export const WORKER = `${HEAD}const f = 'work-' + label + '.txt';
fs.writeFileSync(fs.existsSync(f) ? 'fixed-' + label + '.txt' : f, 'x\\n');
git('add', '-A');
git('commit', '-q', '-m', 'work ' + label);
m('report', label, '--done', 'all', '--note', 'see ' + f);
`;
export const MARKERS = `${HEAD}if (!fs.existsSync('fixture.txt')) {
  fs.writeFileSync('fixture.txt', '<<<<<<< HEAD\\nours\\n=======\\ntheirs\\n>>>>>>> other\\n');
  git('add', '-A');
  git('commit', '-q', '-m', 'a merge fixture');
}
m('report', label, '--done', 'all');
`;
export const GO = `const go = path.join(process.env.MINIONS_ROOT, '..', 'go-' + label);\nconst patience = Date.now() + ${PATIENCE};\nwhile (!fs.existsSync(go) && Date.now() < patience) await new Promise((r) => setTimeout(r, 50));\n`;
export const SLOW = `${HEAD}${GO}${WORKER.slice(HEAD.length)}`;
export const go = (e, label) => fs.writeFileSync(path.join(e.base, `go-${label}`), '');
export const DIES = `${HEAD}process.exit(1);\n`;
export const STUCK = `${HEAD}const once = path.join(process.env.MINIONS_ROOT, '..', 'stuck-' + label);
fs.writeFileSync(fs.existsSync(once) ? 'answered.txt' : 'work.txt', 'x\\n');
git('add', '-A');
git('commit', '-q', '-m', 'work');
if (label === 'B1' && !fs.existsSync(once)) {
  fs.writeFileSync(once, '');
  fs.writeFileSync(path.join(process.env.MINIONS_ROOT, '.minions', 'local', 'inbox', 'B1.json'), JSON.stringify({ cards: { 1: 'done', 2: { state: 'stuck', note: 'which database, postgres or sqlite?' } } }));
  m('report', 'B1');
} else m('report', label, '--done', 'all');
`;
export const REVIEWER = `${HEAD}const root = process.env.MINIONS_ROOT;
const dir = path.join(root, '.minions', 'probes', label);
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(dir, 'fixed.mjs'), "import fs from 'node:fs';\\nprocess.exit(fs.readdirSync('.').some((f) => f.startsWith('fixed-')) ? 0 : 1);\\n");
fs.writeFileSync(path.join(root, '.minions', 'local', 'inbox', label + '.json'), JSON.stringify({ findings: [{ breaks: { card: 1, quote: 'it is safe' }, plain: 'The owner would lose time.', title: 'the fix is missing', why: 'users hit it', blocks: true, probe: 'node {probes}/' + label + '/fixed.mjs', about: 1 }], covered: 'all' }));
m('verdict', label);
`;
export const APPROVE = `${HEAD}fs.writeFileSync(path.join(process.env.MINIONS_ROOT, '.minions', 'local', 'inbox', label + '.json'), JSON.stringify({ findings: [], covered: 'everything' }));
m('verdict', label);
`;
export const SEEN = `${HEAD}const root = process.env.MINIONS_ROOT;
fs.writeFileSync(path.join(root, '..', 'seen-' + label + '.json'), JSON.stringify({ prompt: process.argv[2], env: !!process.env.MINIONS_REVIEW_CODE }));
fs.writeFileSync(path.join(root, '.minions', 'local', 'inbox', label + '.json'), JSON.stringify({ findings: [], covered: 'everything' }));
m('verdict', label);
`;
export const REMOTE = `${HEAD}import os from 'node:os';
const prompt = process.argv[2];
const code = prompt.match(/ --code (\\S+)/)?.[1];
const root = prompt.match(/ --root (\\S+?)\\.? Do what/)?.[1];
const env = { ...process.env };
delete env.MINIONS_REVIEW_CODE;
delete env.MINIONS_ROOT;
const away = fs.mkdtempSync(path.join(os.tmpdir(), 'minions-remote-'));
const run = (...a) => { const r = spawnSync(process.execPath, [${S}, ...a], { encoding: 'utf8', cwd: away, env }); process.stdout.write(r.stdout + r.stderr); return r; };
fs.writeFileSync(path.join(root, '..', 'seen-' + label + '.json'), JSON.stringify({ prompt, code, root, env: !!process.env.MINIONS_REVIEW_CODE }));
const brief = run('brief', label, '--code', code, '--root', root).stdout;
fs.writeFileSync(path.join(root, '..', 'brief-' + label + '.txt'), brief);
fs.writeFileSync(path.join(root, '.minions', 'local', 'inbox', label + '.json'), JSON.stringify({ findings: [], covered: 'everything' }));
const v = run('verdict', label, '--code', code, '--root', root);
fs.rmSync(away, { recursive: true, force: true });
process.exit(v.status);
`;
export const STUCK_THEN_HELD = `${HEAD}const once = path.join(process.env.MINIONS_ROOT, '..', 'stuck-' + label);
if (label !== 'B1') {
  const go = path.join(process.env.MINIONS_ROOT, '..', 'go-' + label);
  const patience = Date.now() + ${PATIENCE};
  while (!fs.existsSync(go) && Date.now() < patience) await new Promise((r) => setTimeout(r, 50));
}
fs.writeFileSync(fs.existsSync(once) ? 'answered.txt' : 'work-' + label + '.txt', 'x\\n');
git('add', '-A');
git('commit', '-q', '-m', 'work ' + label);
if (label === 'B1' && !fs.existsSync(once)) {
  fs.writeFileSync(once, '');
  fs.writeFileSync(path.join(process.env.MINIONS_ROOT, '.minions', 'local', 'inbox', 'B1.json'), JSON.stringify({ cards: { 1: 'done', 2: { state: 'stuck', note: 'which database, postgres or sqlite?' } } }));
  m('report', 'B1');
} else m('report', label, '--done', 'all');
`;
export function runner(e, name, code) {
  return `${script(e, name, code)} {prompt}`;
}

export function setup(e, { worker = WORKER, check = true } = {}) {
  const args = ['init', 'the goal', '--words', 'go', '--local'];
  if (check) args.push('--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`);
  e.ok(args);
  e.ok(['set', 'runner.worker.cmd', runner(e, 'worker.mjs', worker), '--words', 'use the script']);
  e.ok(['engine', 'on', '--words', 'drive']);
  e.ok(['tag', 'feature:work', '--title', 'The work', '--words', 'the work is on']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
}

export const tick = (e) => e.ok(['_engine', '--once']);
export function libCtx(e) {
  const ctx = new Ctx({ args: parseArgs([]), cwd: e.dir, env: e.env(), stdin: () => '', command: 'test' });
  ctx.root = e.dir;
  return ctx;
}
export const matters = (e) => leadMatters(libCtx(e));
export const of = (e, kind) => e.events().filter((x) => x.do === kind);

export async function settle(e, ms = PATIENCE) {
  const end = Date.now() + ms;
  for (;;) {
    // an agent's wrapper writes its result before it exits, and a command that asks whether the agent is at work sees the process, not the result
    const alive = of(e, 'agent.start').filter((a) => !of(e, 'agent.end').some((x) => x.agent === a.id) && pidAlive(a.pid));
    if (!alive.length) return;
    if (Date.now() > end) throw new Error(`agents still running: ${alive.map((a) => `A${a.no}`).join(' ')}`);
    await new Promise((r) => setTimeout(r, 100));
  }
}
export const budgetOfOne = (e) => {
  setup(e);
  e.ok(['set', 'budget.agents.day', '1', '--words', 'one a day']);
};
export const openQuestions = (e) => e.json(['list', 'questions']).questions.filter((q) => !q.answered).map((q) => q.label);
export const coming = (e) => e.json(['board']).next.map((x) => [x.kind, x.label, x.waits]);
export const started = (e) => of(e, 'agent.start').map((a) => a.role);
// the hub of this test's machine, with this board under its patterns, once it says its address
export function hubUntilUrl(e) {
  e.ok(['hub', 'find', 'add', e.dir]);
  const child = track(spawn(process.execPath, [SCRIPT, 'hub', '--port', '0'], { cwd: e.dir, env: e.env() }));
  child.said = '';
  child.stderr.on('data', (d) => {
    child.said += d;
  });
  return new Promise((resolve, reject) => {
    let out = '';
    child.stdout.on('data', (d) => {
      out += d;
      child.said += d;
      if (/^http:\/\/\S+\n/m.test(out)) resolve(child);
    });
    child.on('close', (code) => reject(new Error(`the hub ended with ${code}: ${out}`)));
  });
}
export const PROMPT_SEEN = `${HEAD}fs.writeFileSync(path.join(process.env.MINIONS_ROOT, '..', 'prompt-' + label + '.txt'), process.argv[2]);\n`;

export async function stallReview(e) {
  e.ok(['set', 'runner.reviewer.cmd', runner(e, 'dies.mjs', DIES), '--words', 'use the script']);
  e.ok(['set', 'attempts', '2', '--words', 'w']);
  e.ok(['add', 'secure it', '--c', '[see] it is safe', '--class', 'critical', '--area', 'auth', '--tag', 'feature:work', '--words', 'w']);
  tick(e);
  await settle(e);
  assert.match(tick(e), /V1 opened on B1\n.*A2 reviewer r1 started on V1/);
  await settle(e);
  assert.match(tick(e), /A3 reviewer r1 started on V1/);
  await settle(e);
}
