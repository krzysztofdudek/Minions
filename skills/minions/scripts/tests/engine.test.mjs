import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { withEnv, script, SCRIPT, stopServer, codeOf, commitFile, git, until, PATIENCE } from './helpers.mjs';
import { pidAlive, readJson, OWNERLESS_MS } from '../lib/util.mjs';
import { engineCtx, Tick, engineLoop } from '../lib/engine.mjs';
import { partsProblem } from '../lib/asked.mjs';
import { Refusal } from '../lib/util.mjs';

const S = JSON.stringify(SCRIPT);
const HEAD = `import fs from 'node:fs';\nimport path from 'node:path';\nimport { spawnSync } from 'node:child_process';\nconst m = (...a) => { const r = spawnSync(process.execPath, [${S}, ...a], { encoding: 'utf8' }); process.stdout.write(r.stdout + r.stderr); return r; };\nconst label = process.argv[2].match(/brief ([BVL]\\d+)/)[1];\nconst git = (...a) => spawnSync('git', a, { stdio: 'ignore' });\n`;

const WORKER = `${HEAD}const f = 'work-' + label + '.txt';
fs.writeFileSync(fs.existsSync(f) ? 'fixed-' + label + '.txt' : f, 'x\\n');
git('add', '-A');
git('commit', '-q', '-m', 'work ' + label);
m('report', label, '--done', 'all', '--note', 'see ' + f);
`;
const MARKERS = `${HEAD}if (!fs.existsSync('fixture.txt')) {
  fs.writeFileSync('fixture.txt', '<<<<<<< HEAD\\nours\\n=======\\ntheirs\\n>>>>>>> other\\n');
  git('add', '-A');
  git('commit', '-q', '-m', 'a merge fixture');
}
m('report', label, '--done', 'all');
`;
const GO = `const go = path.join(process.env.MINIONS_ROOT, '..', 'go-' + label);\nconst patience = Date.now() + ${PATIENCE};\nwhile (!fs.existsSync(go) && Date.now() < patience) await new Promise((r) => setTimeout(r, 50));\n`;
const SLOW = `${HEAD}${GO}${WORKER.slice(HEAD.length)}`;
const go = (e, label) => fs.writeFileSync(path.join(e.base, `go-${label}`), '');
const DIES = `${HEAD}process.exit(1);\n`;
const STUCK = `${HEAD}fs.writeFileSync('work.txt', 'x\\n');
git('add', '-A');
git('commit', '-q', '-m', 'work');
if (label === 'B1') {
  fs.writeFileSync(path.join(process.env.MINIONS_ROOT, '.minions', 'local', 'inbox', 'B1.json'), JSON.stringify({ cards: { 1: 'done', 2: { state: 'stuck', note: 'which database, postgres or sqlite?' } } }));
  m('report', 'B1');
} else m('report', label, '--done', 'all');
`;
const REVIEWER = `${HEAD}const root = process.env.MINIONS_ROOT;
const dir = path.join(root, '.minions', 'probes', label);
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(dir, 'fixed.mjs'), "import fs from 'node:fs';\\nprocess.exit(fs.readdirSync('.').some((f) => f.startsWith('fixed-')) ? 0 : 1);\\n");
fs.writeFileSync(path.join(root, '.minions', 'local', 'inbox', label + '.json'), JSON.stringify({ findings: [{ plain: 'The owner would lose time.', title: 'the fix is missing', why: 'users hit it', blocks: true, probe: 'node {probes}/' + label + '/fixed.mjs', about: 1 }], covered: 'all' }));
m('verdict', label);
`;
const APPROVE = `${HEAD}fs.writeFileSync(path.join(process.env.MINIONS_ROOT, '.minions', 'local', 'inbox', label + '.json'), JSON.stringify({ findings: [], covered: 'everything' }));
m('verdict', label);
`;
const SEEN = `${HEAD}const root = process.env.MINIONS_ROOT;
fs.writeFileSync(path.join(root, '..', 'seen-' + label + '.json'), JSON.stringify({ prompt: process.argv[2], env: !!process.env.MINIONS_REVIEW_CODE }));
fs.writeFileSync(path.join(root, '.minions', 'local', 'inbox', label + '.json'), JSON.stringify({ findings: [], covered: 'everything' }));
m('verdict', label);
`;
const REMOTE = `${HEAD}import os from 'node:os';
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
const LEAD = `${HEAD}const brief = m('brief', label).stdout;
const q = brief.match(/answer (Q\\d+)/)[1];
m('answer', q, 'use sqlite');
m('lead', label, '--note', 'answered ' + q);
`;

function runner(e, name, code) {
  return `${script(e, name, code)} {prompt}`;
}

function setup(e, { worker = WORKER, check = true } = {}) {
  const args = ['init', 'the goal', '--words', 'go'];
  if (check) args.push('--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`);
  e.ok(args);
  e.ok(['set', 'runner.worker.cmd', runner(e, 'worker.mjs', worker), '--words', 'use the script']);
  e.ok(['engine', 'on', '--words', 'drive']);
}

const tick = (e) => e.ok(['_engine', '--once']);
const of = (e, kind) => e.events().filter((x) => x.do === kind);

async function settle(e, ms = PATIENCE) {
  const end = Date.now() + ms;
  for (;;) {
    const alive = of(e, 'agent.start').filter((a) => !fs.existsSync(path.join(e.dir, '.minions', 'local', 'agents', `A${a.no}.result.json`)) && !of(e, 'agent.end').some((x) => x.agent === a.id) && pidAlive(a.pid));
    if (!alive.length) return;
    if (Date.now() > end) throw new Error(`agents still running: ${alive.map((a) => `A${a.no}`).join(' ')}`);
    await new Promise((r) => setTimeout(r, 100));
  }
}

test('engine: a ready card is dispatched, worked, reported and landed by the running server with no other command', withEnv({}, async (e) => {
  setup(e);
  e.ok(['add', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  const srv = spawn(process.execPath, [SCRIPT, 'serve', '--port', '0'], { cwd: e.dir, env: e.env() });
  try {
    const end = Date.now() + PATIENCE;
    for (;;) {
      const ends = of(e, 'agent.end');
      if (ends.length && e.json(['show', '1']).column === 'done') break;
      if (Date.now() > end) throw new Error(`not landed: ${e.ok(['next'])}`);
      await new Promise((r) => setTimeout(r, 200));
    }
  } finally {
    await stopServer(e, srv);
  }
  const start = of(e, 'agent.start')[0];
  assert.deepEqual([start.by, start.role, start.attempt], ['engine', 'worker', 1]);
  assert.equal(of(e, 'batch.open')[0].by, 'engine');
  assert.equal(of(e, 'batch.report')[0].by, 'w1');
  assert.equal(of(e, 'batch.land').length, 1);
  assert.equal(of(e, 'agent.end')[0].state, 'done');
  assert.match(fs.readFileSync(path.join(e.dir, '.minions', 'local', 'agents', 'A1.log'), 'utf8'), /B1 landed at/);
}));

test('engine: a landing its worker records while a round of the engine runs is recorded once, not found again as a landing nobody recorded', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
  e.ok(['add', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  const wt = e.ok(['dispatch', '1']).match(/^B\d+ open: .* · (.+)$/m)[1];
  commitFile(wt, 'a.txt', 'a\n', '1: a');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  const branch = git(wt, 'branch', '--show-current');
  git(wt, 'checkout', '-q', '--detach', git(e.dir, 'rev-parse', 'main'));
  git(wt, 'merge', '--no-ff', '-q', '-m', 'Land B1: 1 make it', '-m', `Minions-Batch: B1\nMinions-Loop: ${of(e, 'init')[0].loop}`, branch);
  e.ok(['run', 'fast'], { cwd: wt });
  git(e.dir, 'merge', '--ff-only', '-q', git(wt, 'rev-parse', 'HEAD'));
  const round = new Tick(engineCtx(e.dir, e.env()));
  assert.equal(round.b.find('batch', 1).state, 'reported');
  assert.match(e.ok(['land', 'B1']), /^found a landing of B1 that was not recorded: recorded it$/m);
  round.reconcile();
  assert.ok(!round.done.some((l) => /found a landing/.test(l)), round.done.join('\n'));
  assert.equal(of(e, 'batch.land').length, 1);
}));

test('engine: a worker that dies is started again, then the batch escalates; without a lead runner the owner is asked once', withEnv({}, async (e) => {
  setup(e, { worker: DIES });
  e.ok(['set', 'attempts', '2', '--words', 'w']);
  e.ok(['add', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  assert.match(tick(e), /B1 dispatched: 1 card\n.*A1 worker w1 started on B1/);
  await settle(e);
  const t2 = tick(e);
  assert.match(t2, /A1 ended: failed/);
  assert.match(t2, /A2 worker w1 started on B1/);
  assert.equal(of(e, 'agent.start')[1].attempt, 2);
  await settle(e);
  const t3 = tick(e);
  assert.match(t3, /L1 escalated on B1/);
  const qs = of(e, 'question');
  assert.equal(qs.length, 1);
  assert.equal(qs[0].text, 'Work failed several times: try again another way, split it into smaller pieces, or leave it?');
  assert.equal(qs[0].context, 'It came back unfinished each time, and nobody is set up to decide it in your place. This is about: “make it”');
  assert.equal(partsProblem({ ...qs[0], options: qs[0].options, nothing: qs[0].waits === 'nothing', held: qs[0].waits === 'held' }), null);
  assert.match(qs[0].detail, /^L1 needs a decision and no lead runner is set: Batch B1 \(cards 1\): 2 workers ended without a report \(last: failed\)\.$/);
  assert.match(e.ok(['show', 'Q1']), /^for agents: L1 needs a decision and no lead runner is set: /m);
  tick(e);
  assert.equal(of(e, 'question').length, 1);
  assert.equal(of(e, 'agent.start').length, 2);
  e.ok(['answer', 'Q1', 'cancel it', '--words', 'cancel it']);
  assert.equal(e.json(['show', 'L1']).state, 'closed');
}));

test('engine: a batch that comes back after its last allowed takeover goes to the owner, not to a lead', withEnv({}, async (e) => {
  setup(e, { worker: DIES });
  e.ok(['set', 'attempts', '1', '--words', 'w']);
  e.ok(['set', 'runner.lead.cmd', runner(e, 'lead.mjs', LEAD), '--words', 'use the script']);
  e.ok(['add', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  assert.match(tick(e), /A1 worker w1 started on B1/);
  await settle(e);
  e.ok(['takeover', 'B1', '--why', 'one']);
  e.ok(['takeover', 'B1', '--why', 'two']);
  assert.match(tick(e), /A2 worker w1-3 started on B1/);
  await settle(e);
  const t = tick(e);
  assert.match(t, /Q1 to the owner: B1 \(cards 1\) came back after 2 takeovers/);
  assert.equal(of(e, 'lead.open').length, 0);
  const q = of(e, 'question')[0];
  assert.equal(q.to, 'owner');
  assert.match(q.text, /^Work came back after being handed to a new worker 2 times, the most allowed: /);
  assert.equal(q.waits, 'held');
  assert.equal(partsProblem({ ...q, held: true }), null);
  tick(e);
  assert.equal(of(e, 'question').length, 1);
  assert.equal(of(e, 'agent.start').length, 2);
}));

test('engine: a critical batch gets a reviewer; a confirmed finding goes back to a new worker; the fix lands', withEnv({}, async (e) => {
  setup(e);
  e.ok(['set', 'runner.reviewer.cmd', runner(e, 'reviewer.mjs', REVIEWER), '--words', 'use the script']);
  e.ok(['add', 'secure it', '--c', '[see] it is safe', '--class', 'critical', '--area', 'auth', '--words', 'w']);
  tick(e);
  await settle(e);
  assert.equal(e.json(['show', 'B1']).state, 'reported');
  const t2 = tick(e);
  assert.match(t2, /V1 opened on B1/);
  assert.match(t2, /A2 reviewer r1 started on V1/);
  await settle(e);
  assert.equal(e.json(['show', 'B1']).state, 'back');
  assert.match(tick(e), /A3 worker w1 started on B1/);
  await settle(e);
  tick(e);
  assert.equal(e.json(['show', 'B1']).state, 'landed');
  assert.equal(e.json(['show', '1']).column, 'done');
  assert.deepEqual(of(e, 'agent.start').map((a) => a.role), ['worker', 'reviewer', 'worker']);
  assert.ok(of(e, 'agent.end').every((a) => a.state === 'done'));
}));

test('engine: a reviewer in the engine\'s own session gets its code only in the environment; the prompt carries neither --code nor --root', withEnv({}, async (e) => {
  setup(e);
  e.ok(['set', 'runner.reviewer.cmd', runner(e, 'seen.mjs', SEEN), '--words', 'use the script']);
  assert.doesNotMatch(e.ok(['runner']), /session/);
  e.ok(['add', 'secure it', '--c', '[see] it is safe', '--class', 'critical', '--area', 'auth', '--words', 'w']);
  tick(e);
  await settle(e);
  assert.match(tick(e), /A2 reviewer r1 started on V1/);
  await settle(e);
  const seen = JSON.parse(fs.readFileSync(path.join(e.dir, '..', 'seen-V1.json'), 'utf8'));
  assert.equal(seen.prompt, 'You are a Minions reviewer. Run: minions brief V1. Do what it prints. End with the one line the tool gives you.');
  assert.doesNotMatch(seen.prompt, /--code|--root/);
  assert.equal(seen.env, true);
  tick(e);
  assert.equal(e.json(['show', 'V1']).verdict.verdict, 'approve');
  assert.equal(e.json(['show', 'B1']).state, 'landed');
}));

test('engine: with runner.reviewer.session remote the prompt carries --code and --root, and a reviewer with none of the engine\'s environment hands in its verdict with them', withEnv({}, async (e) => {
  setup(e);
  e.ok(['set', 'runner.reviewer.cmd', runner(e, 'remote.mjs', REMOTE), '--words', 'use the script']);
  assert.equal(e.run(['set', 'runner.reviewer.session', 'remote']).code, 1);
  assert.equal(e.run(['set', 'runner.reviewer.session', 'elsewhere', '--words', 'w']).code, 1);
  e.ok(['set', 'runner.reviewer.session', 'remote', '--words', 'the reviewer runs in another session']);
  assert.match(e.ok(['runner']), /reviewer: .* · session remote/);
  e.ok(['add', 'secure it', '--c', '[see] it is safe', '--class', 'critical', '--area', 'auth', '--words', 'w']);
  tick(e);
  await settle(e);
  assert.match(tick(e), /A2 reviewer r1 started on V1/);
  await settle(e);
  const seen = JSON.parse(fs.readFileSync(path.join(e.dir, '..', 'seen-V1.json'), 'utf8'));
  assert.match(seen.prompt, /^You are a Minions reviewer\. Run: minions brief V1 --code [a-z0-9]{12} --root \S+\. Do what it prints\. End with the one line the tool gives you\.$/);
  assert.equal(seen.root, fs.realpathSync.native(e.dir).split(path.sep).join('/'));
  const brief = fs.readFileSync(path.join(e.dir, '..', 'brief-V1.txt'), 'utf8');
  assert.ok(brief.includes(`Then run: minions verdict V1 --code ${seen.code} --root ${seen.root}`), brief);
  const raw = fs.readdirSync(path.join(e.dir, '.minions', 'events')).map((f) => fs.readFileSync(path.join(e.dir, '.minions', 'events', f), 'utf8')).join('');
  assert.ok(!raw.includes(seen.code));
  tick(e);
  assert.equal(e.json(['show', 'V1']).verdict.verdict, 'approve');
  assert.equal(e.json(['show', 'B1']).state, 'landed');
  assert.ok(of(e, 'agent.end').every((a) => a.state === 'done'));
}));

test('engine: debt over the threshold gets a debt review', withEnv({}, async (e) => {
  setup(e);
  e.ok(['set', 'runner.reviewer.cmd', runner(e, 'approve.mjs', APPROVE), '--words', 'use the script']);
  e.ok(['set', 'checkpoint.cards', '0', '--words', 'w']);
  e.ok(['add', 'page', '--c', '[see] reads well', '--area', 'ui', '--words', 'w']);
  tick(e);
  await settle(e);
  assert.equal(e.json(['show', '1']).column, 'checking');
  const t2 = tick(e);
  assert.match(t2, /V1 opened on the debt/);
  assert.match(t2, /A2 reviewer r1 started on V1/);
  await settle(e);
  tick(e);
  assert.equal(e.json(['show', 'V1']).verdict.verdict, 'findings');
  assert.equal(e.json(['show', '1']).column, 'done');
  assert.match(e.ok(['health']), /debt: 0 cards/);
}));

test('engine: with nothing else to do, a debt under the threshold gets a debt review so the board can finish', withEnv({}, async (e) => {
  setup(e);
  e.ok(['set', 'runner.reviewer.cmd', runner(e, 'approve.mjs', APPROVE), '--words', 'use the script']);
  e.ok(['add', 'page', '--c', '[see] reads well', '--area', 'ui', '--words', 'w']);
  e.ok(['add', 'later', '--c', '[see] ok', '--area', 'other', '--words', 'w']);
  e.ok(['set', 'wip', '1']);
  tick(e);
  await settle(e);
  assert.equal(e.json(['show', '1']).column, 'checking');
  assert.doesNotMatch(tick(e), /opened on the debt/);
  await settle(e);
  assert.equal(e.json(['show', '2']).column, 'checking');
  const t = tick(e);
  assert.match(t, /V1 opened on the debt/);
  await settle(e);
  tick(e);
  assert.equal(e.json(['show', '1']).column, 'done');
  assert.equal(e.json(['show', '2']).column, 'done');
}));

test('engine: a stuck card raises a lead call, the lead answers it, the card is dispatched again', withEnv({}, async (e) => {
  setup(e, { worker: STUCK });
  e.ok(['set', 'runner.lead.cmd', runner(e, 'lead.mjs', LEAD), '--words', 'use the script']);
  e.ok(['add', 'one', '--c', 'works', '--area', 'db', '--words', 'w']);
  e.ok(['add', 'two', '--c', 'works', '--area', 'db', '--words', 'w']);
  tick(e);
  await settle(e);
  const q = of(e, 'question')[0];
  assert.equal(q.to, 'lead');
  const t2 = tick(e);
  assert.match(t2, /L1 stuck on Q1/);
  assert.match(t2, /A2 lead lead started on L1/);
  await settle(e);
  assert.equal(e.json(['show', 'L1']).state, 'closed');
  assert.match(e.ok(['show', 'Q1']), /answered by lead: use sqlite/);
  assert.match(tick(e), /B2 dispatched: 1 card/);
  await settle(e);
  tick(e);
  assert.equal(e.json(['show', '2']).column, 'done');
}));

test('engine: a reached daily budget stops new agents and asks the owner once', withEnv({}, async (e) => {
  setup(e);
  e.ok(['set', 'budget.agents.day', '1', '--words', 'one a day']);
  e.ok(['add', 'one', '--c', 'works', '--area', 'a', '--words', 'w']);
  e.ok(['add', 'two', '--c', 'works', '--area', 'b', '--words', 'w']);
  const t1 = tick(e);
  assert.match(t1, /A1 worker w1 started on B1/);
  assert.match(t1, /Q1 to the owner: Today's limit on helpers started is reached: raise it, or wait for tomorrow\?/);
  await settle(e);
  tick(e);
  tick(e);
  assert.equal(of(e, 'agent.start').length, 1);
  assert.equal(of(e, 'question').length, 1);
  const budget = of(e, 'question')[0];
  assert.deepEqual([budget.waits, budget.meanwhile, budget.default], ['option', 2, undefined], 'the work waits for tomorrow meanwhile, and that is no default an answer could go against');
  assert.match(e.ok(['show', 'Q1']), /^meanwhile the work goes on with option 2: wait for tomorrow$/m);
  assert.doesNotMatch(e.ok(['show', 'Q1']), /^default:/m);
  assert.equal(of(e, 'batch.open').length, 1);
  const st = e.json(['board']);
  assert.deepEqual(st.board.budget.agents, { used: 1, limit: 1 });
  assert.match(st.board.engine.why, /the daily budget of agents is used|no server runs the engine/);
}));

test('engine: with nothing ready it starts nothing and records nothing; a restart in the middle picks up from the record', withEnv({}, async (e) => {
  setup(e, { worker: SLOW });
  e.ok(['add', '--plain', 'The owner would lose time.', 'an idea', '--kind', 'idea']);
  const before = e.events().length;
  assert.equal(tick(e), '');
  assert.equal(e.events().length, before);
  const st = e.json(['board']);
  assert.equal(st.board.engine.on, true);
  assert.equal(st.board.engine.idle, true);
  e.ok(['add', 'slow one', '--c', 'works', '--area', 'a', '--words', 'w']);
  assert.match(tick(e), /A1 worker w1 started on B1/);
  assert.equal(tick(e), '');
  assert.equal(e.json(['board']).columns.doing[0].alive, true);
  assert.equal(e.json(['board']).next.length, 0);
  go(e, 'B1');
  await settle(e);
  assert.match(tick(e), /A1 ended: done/);
  assert.equal(of(e, 'agent.start').length, 1);
  assert.equal(e.json(['show', 'B1']).state, 'landed');
  const live = e.json(['board']);
  assert.equal(live.finished[0].outcome, 'landed');
  assert.equal(live.landings[0].batch, 'B1');
}));

test('engine: an agent that runs past its timeout is stopped and recorded as timeout', withEnv({}, async (e) => {
  setup(e, { worker: `${HEAD}${GO}` });
  e.ok(['set', 'runner.worker.timeout', '1', '--words', 'short']);
  e.ok(['add', 'slow', '--c', 'works', '--area', 'a', '--words', 'w']);
  tick(e);
  await settle(e);
  assert.match(tick(e), /A1 ended: timeout/);
  assert.match(fs.readFileSync(path.join(e.dir, '.minions', 'local', 'agents', 'A1.log'), 'utf8'), /stopped after 1 s \(timeout\)/);
  e.ok(['engine', 'off']);
  await settle(e);
}));

test('engine off: serve --drive needs the owner and a worker runner; engine on is refused without one', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  const r = e.run(['engine', 'on', '--words', 'go']);
  assert.equal(r.code, 1);
  assert.match(r.err, /try: minions runner preset <claude\|codex\|copilot\|cursor\|t3>/);
  const d = e.run(['serve', '--drive', '--words', 'go', '--port', '0']);
  assert.equal(d.code, 1);
  assert.match(d.err, /the engine needs a worker runner/);
  assert.equal(e.run(['serve', '--drive']).code, 1);
  e.ok(['add', 'a', '--c', 'works', '--area', 'a', '--words', 'w']);
  assert.equal(tick(e), '');
  assert.equal(of(e, 'batch.open').length, 0);
}));

test('engine: when the wrapper around an agent dies, what is left of the agent is stopped before a new one starts', withEnv({}, async (e) => {
  const pids = path.join(e.base, 'pids.txt');
  const SLEEPER = `${HEAD}fs.appendFileSync(${JSON.stringify(pids)}, process.pid + '\\n');\nsetTimeout(() => {}, 60000);\n`;
  setup(e, { worker: SLEEPER });
  e.ok(['add', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  assert.match(tick(e), /A1 worker w1 started on B1/);
  await until('the first agent wrote its pid', () => fs.existsSync(pids));
  await until('its wrapper recorded it', () => fs.existsSync(path.join(e.dir, '.minions', 'local', 'agents', 'A1.pid')));
  const first = Number(fs.readFileSync(pids, 'utf8').trim());
  assert.ok(pidAlive(first));
  const wrapper = of(e, 'agent.start')[0].pid;
  process.kill(wrapper, 'SIGKILL');
  await until('the wrapper is gone', () => !pidAlive(wrapper));
  const t = tick(e);
  assert.match(t, /A1 ended: lost/);
  assert.match(t, /A2 worker w1 started on B1/);
  await until('the first agent is gone', () => !pidAlive(first));
  const r = e.run(['stop', 'A2']);
  assert.equal(r.code, 1);
  assert.match(r.err, /stopping A2 is the owner's/);
  assert.match(e.ok(['stop', 'A2', '--words', 'stop it']), /A2 stopped: B1 goes to its next attempt/);
  assert.equal(of(e, 'agent.end').pop().state, 'lost');
  for (const p of fs.readFileSync(pids, 'utf8').trim().split('\n').map(Number)) {
    await until(`agent ${p} is gone`, () => !pidAlive(p));
  }
}));

test('engine: an agent whose wrapper dies before it records the agent is still stopped before a new one starts', withEnv({}, async (e) => {
  const pids = path.join(e.base, 'pids.txt');
  const SLEEPER = `${HEAD}fs.appendFileSync(${JSON.stringify(pids)}, process.pid + '\\n');\nsetInterval(() => {}, 1000);\n`;
  setup(e, { worker: SLEEPER });
  e.ok(['add', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  assert.match(tick(e), /A1 worker w1 started on B1/);
  await until('the first agent wrote its pid', () => fs.existsSync(pids));
  const first = Number(fs.readFileSync(pids, 'utf8').trim());
  const wrapper = of(e, 'agent.start')[0].pid;
  process.kill(wrapper, 'SIGKILL');
  await until('the wrapper is gone', () => !pidAlive(wrapper));
  fs.rmSync(path.join(e.dir, '.minions', 'local', 'agents', 'A1.pid'), { force: true });
  // on Windows Node puts a child it starts in a job that ends with the process that started it, so there the agent ends with its wrapper
  if (process.platform !== 'win32') assert.ok(pidAlive(first), 'the first agent ended with its wrapper');
  const t = tick(e);
  assert.match(t, /A1 ended: lost/);
  assert.match(t, /A2 worker w1 started on B1/);
  await until('the first agent is gone', () => !pidAlive(first));
  e.ok(['stop', 'A2', '--words', 'stop it']);
  for (const p of fs.readFileSync(pids, 'utf8').trim().split('\n').map(Number)) {
    await until(`agent ${p} is gone`, () => !pidAlive(p));
  }
}));

const budgetOfOne = (e) => {
  setup(e);
  e.ok(['set', 'budget.agents.day', '1', '--words', 'one a day']);
};
const openQuestions = (e) => e.json(['list', 'questions']).questions.filter((q) => !q.answered).map((q) => q.label);

test('engine: the budget question is withdrawn when nothing is left to start, and asked again when something is', withEnv({}, async (e) => {
  budgetOfOne(e);
  e.ok(['add', 'one', '--c', 'works', '--area', 'a', '--words', 'w']);
  e.ok(['add', 'two', '--c', 'works', '--area', 'b', '--words', 'w']);
  tick(e);
  assert.deepEqual(openQuestions(e), ['Q1']);
  await settle(e);
  tick(e);
  assert.deepEqual(openQuestions(e), ['Q1']);
  e.ok(['set', 'checkpoint.cards', '100', '--words', 'w']);
  e.ok(['mark', '2', 'dropped', '--why', 'not needed', '--words', 'drop it']);
  e.ok(['set', 'runner.reviewer.cmd', '', '--words', 'no reviewer']);
  assert.match(tick(e), /Q1 withdrawn: nothing is left to start/);
  assert.deepEqual(openQuestions(e), []);
  const before = e.events().length;
  assert.equal(tick(e), '');
  assert.equal(e.events().length, before);
  e.ok(['add', 'three', '--c', 'works', '--area', 'c', '--words', 'w']);
  assert.match(tick(e), /Q2 to the owner: Today's limit on helpers started is reached/);
  assert.deepEqual(openQuestions(e), ['Q2']);
}));

test('engine: a used budget on a board with nothing to start asks nothing', withEnv({}, async (e) => {
  budgetOfOne(e);
  e.ok(['add', 'one', '--c', 'works', '--area', 'a', '--words', 'w']);
  tick(e);
  await settle(e);
  tick(e);
  tick(e);
  assert.deepEqual(openQuestions(e), []);
}));

test('engine: the budget question is withdrawn when a new day begins', withEnv({}, async (e) => {
  budgetOfOne(e);
  e.ok(['add', 'one', '--c', 'works', '--area', 'a', '--words', 'w']);
  e.ok(['add', 'two', '--c', 'works', '--area', 'b', '--words', 'w']);
  tick(e);
  await settle(e);
  tick(e);
  assert.deepEqual(openQuestions(e), ['Q1']);
  e.ok(['engine', 'off', '--words', 'stop']);
  const dir = path.join(e.dir, '.minions', 'events');
  const old = new Date(Date.now() - 2 * 86400000).toISOString();
  for (const f of fs.readdirSync(dir)) {
    const file = path.join(dir, f);
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(/"at":"[^"]*"/g, `"at":"${old}"`));
  }
  assert.match(tick(e), /Q1 withdrawn: a new day began/);
  assert.deepEqual(openQuestions(e), []);
}));

test('engine: the budget question is withdrawn as soon as its limit is no longer reached', withEnv({}, async (e) => {
  budgetOfOne(e);
  e.ok(['add', 'one', '--c', 'works', '--area', 'a', '--words', 'w']);
  e.ok(['add', 'two', '--c', 'works', '--area', 'b', '--words', 'w']);
  tick(e);
  await settle(e);
  tick(e);
  e.ok(['engine', 'off', '--words', 'stop']);
  e.ok(['set', 'budget.agents.day', '1', '--words', 'the same']);
  assert.doesNotMatch(tick(e), /withdrawn/);
  assert.deepEqual(openQuestions(e), ['Q1']);
  e.ok(['set', 'budget.agents.day', '5', '--words', 'five a day']);
  assert.match(tick(e), /Q1 withdrawn: the daily budget of agents is no longer used up/);
  assert.deepEqual(openQuestions(e), []);
}));

const coming = (e) => e.json(['board']).next.map((x) => [x.kind, x.label, x.waits]);
const started = (e) => of(e, 'agent.start').map((a) => a.role);

test('engine: what is coming next leaves out a review opened by hand, which the engine does not start', withEnv({}, async (e) => {
  setup(e);
  e.ok(['set', 'runner.reviewer.cmd', runner(e, 'approve.mjs', APPROVE), '--words', 'use the script']);
  e.ok(['add', 'secure it', '--c', '[see] it is safe', '--class', 'critical', '--area', 'auth', '--words', 'w']);
  tick(e);
  await settle(e);
  e.ok(['review', 'B1']);
  assert.deepEqual(coming(e), []);
  tick(e);
  assert.deepEqual(started(e), ['worker']);
}));

test('engine: what is coming next leaves out a debt review opened by hand', withEnv({}, async (e) => {
  setup(e);
  e.ok(['set', 'runner.reviewer.cmd', runner(e, 'approve.mjs', APPROVE), '--words', 'use the script']);
  e.ok(['set', 'checkpoint.cards', '0', '--words', 'w']);
  e.ok(['add', 'page', '--c', '[see] reads well', '--area', 'ui', '--words', 'w']);
  tick(e);
  await settle(e);
  e.ok(['review', '--debt']);
  assert.deepEqual(coming(e), []);
  tick(e);
  assert.deepEqual(started(e), ['worker']);
}));

test('engine: what is coming next names the engine\'s own review again only while it has attempts left', withEnv({}, async (e) => {
  setup(e);
  e.ok(['set', 'runner.reviewer.cmd', runner(e, 'dies.mjs', DIES), '--words', 'use the script']);
  e.ok(['set', 'attempts', '2', '--words', 'w']);
  e.ok(['add', 'secure it', '--c', '[see] it is safe', '--class', 'critical', '--area', 'auth', '--words', 'w']);
  tick(e);
  await settle(e);
  tick(e);
  await settle(e);
  assert.deepEqual(coming(e), [['reviewer', 'V1', null]]);
  tick(e);
  await settle(e);
  assert.deepEqual(coming(e), [['lead', 'V1', 'an answer from the owner']]);
  tick(e);
  assert.deepEqual(started(e), ['worker', 'reviewer', 'reviewer']);
}));

test('engine: a batch out of review rounds is coming as a lead call, not as its worker again', withEnv({}, async (e) => {
  setup(e);
  const CHANGES = APPROVE.replace('findings: []', "findings: [{ plain: 'The owner would lose time.', title: 'unsafe', why: 'users hit it', blocks: true, about: 1 }]");
  e.ok(['set', 'runner.reviewer.cmd', runner(e, 'changes.mjs', CHANGES), '--words', 'use the script']);
  e.ok(['set', 'rounds', '1', '--words', 'w']);
  e.ok(['add', 'secure it', '--c', '[see] it is safe', '--class', 'critical', '--area', 'auth', '--words', 'w']);
  tick(e);
  await settle(e);
  tick(e);
  await settle(e);
  assert.equal(e.json(['show', 'B1']).state, 'back');
  assert.deepEqual(coming(e), [['lead', 'B1', 'an answer from the owner']]);
  assert.match(tick(e), /L1 escalated on B1/);
  assert.deepEqual(started(e), ['worker', 'reviewer']);
}));

test('engine: a worker over the limit of workers is coming only when a slot is free', withEnv({}, async (e) => {
  setup(e, { worker: DIES });
  e.ok(['add', 'one', '--c', 'works', '--area', 'a', '--words', 'w']);
  e.ok(['add', 'two', '--c', 'works', '--area', 'b', '--words', 'w']);
  tick(e);
  await settle(e);
  e.ok(['set', 'wip', '1', '--words', 'w']);
  assert.deepEqual(coming(e), [['worker', 'B1', null], ['worker', 'B2', 'a free slot']]);
}));

function serveUntilUrl(e, extra = []) {
  const child = spawn(process.execPath, [SCRIPT, 'serve', '--port', '0', ...extra], { cwd: e.dir, env: e.env() });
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
    child.on('close', (code) => reject(new Error(`serve ended with ${code}: ${out}`)));
  });
}

test('engine: serve --stop turns the engine off, a plain serve then starts no agent, and serve --drive turns it on again', withEnv({}, async (e) => {
  setup(e);
  let child = await serveUntilUrl(e);
  const closed = new Promise((r) => child.once('close', r));
  assert.match(e.ok(['serve', '--stop']), /^stopped the server at \S+; the engine is off$/m);
  await closed;
  assert.equal(e.json(['board']).board.engine.on, false);
  assert.equal(of(e, 'engine').pop().on, false);
  assert.equal(e.ok(['serve', '--stop']).trim(), 'not running');
  e.ok(['add', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  const since = Date.now();
  child = await serveUntilUrl(e);
  try {
    const round = path.join(e.dir, '.minions', 'local', 'engine.round.json');
    await until('the plain server\'s engine ended a round', () => {
      const r = readJson(round, null);
      return r && !r.busy && Date.parse(r.at) >= since;
    });
    assert.deepEqual(of(e, 'agent.start'), []);
    assert.deepEqual(of(e, 'batch.open'), []);
  } finally {
    await stopServer(e, child);
  }
  child = await serveUntilUrl(e, ['--drive', '--words', 'drive it again']);
  try {
    const end = Date.now() + PATIENCE;
    while (!of(e, 'agent.start').length) {
      if (Date.now() > end) throw new Error(`no agent started: ${e.ok(['next'])}\nthe server said:\n${child.said}`);
      await new Promise((r) => setTimeout(r, 100));
    }
    assert.equal(of(e, 'agent.start')[0].role, 'worker');
    await settle(e);
  } finally {
    await stopServer(e, child);
  }
  assert.equal(e.json(['board']).board.engine.on, false);
}));

test('engine: an engine that finds the lock of the engine named by no one waits until it can take it, instead of leaving the board without one', withEnv({}, async (e) => {
  setup(e);
  e.ok(['engine', 'off', '--words', 'off']);
  const lock = path.join(e.dir, '.minions', 'local', 'engine.lock');
  fs.mkdirSync(lock);
  fs.writeFileSync(path.join(lock, 'owner'), '');
  const ac = new AbortController();
  const said = [];
  const loop = engineLoop(e.dir, { signal: ac.signal, log: (l) => said.push(l), via: 'test' });
  try {
    assert.equal(Number(fs.readFileSync(path.join(lock, 'owner'), 'utf8').split('\n')[0]), process.pid);
    assert.deepEqual(said.filter((l) => /another engine/.test(l)), []);
  } finally {
    ac.abort();
    await loop;
  }
  assert.ok(!fs.existsSync(lock));
}));

test('engine: an engine that finds the lock held by the engine of a stopped server waits for it to end, then takes the lock', withEnv({}, async (e) => {
  setup(e);
  e.ok(['engine', 'off', '--words', 'off']);
  const gone = spawnSync(process.execPath, ['-e', '']).pid;
  const old = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
  const lock = path.join(e.dir, '.minions', 'local', 'engine.lock');
  fs.mkdirSync(lock);
  fs.writeFileSync(path.join(lock, 'owner'), `${old.pid}\n`);
  fs.writeFileSync(path.join(lock, 'holder.json'), JSON.stringify({ pid: old.pid, via: 'serve', url: null, parent: gone }));
  const next = spawn(process.execPath, [SCRIPT, '_engine'], { cwd: e.dir, env: e.env() });
  let out = '';
  next.stdout.on('data', (d) => (out += d));
  next.stderr.on('data', (d) => (out += d));
  const ended = new Promise((r) => next.once('close', r));
  try {
    await until(() => `the engine waits for the old one: ${out}`, () => new RegExp(`waiting for the engine of a stopped server \\(pid ${old.pid}\\) to end`).test(out));
    old.kill('SIGKILL');
    const owner = () => {
      try {
        return fs.readFileSync(path.join(lock, 'owner'), 'utf8');
      } catch {
        return '';
      }
    };
    await until(() => `the engine takes the lock: ${out}`, () => owner().startsWith(`${next.pid}\n`));
    assert.doesNotMatch(out, /another engine runs/);
  } finally {
    old.kill('SIGKILL');
    next.kill('SIGTERM');
    await ended;
  }
}));

test('engine: an engine that cannot take its lock for another reason says why, not that another engine runs', { skip: process.platform === 'win32' || process.getuid?.() === 0 }, withEnv({}, async (e) => {
  setup(e);
  e.ok(['engine', 'off', '--words', 'off']);
  const local = path.join(e.dir, '.minions', 'local');
  fs.chmodSync(local, 0o500);
  const said = [];
  try {
    assert.equal(await engineLoop(e.dir, { log: (l) => said.push(l), via: 'test' }), null);
  } finally {
    fs.chmodSync(local, 0o700);
  }
  assert.deepEqual(said.filter((l) => /another engine/.test(l)), []);
  assert.match(said.join('\n'), /^the engine cannot take its lock .*engine\.lock: EACCES/m);
}));

test('engine: an engine that finds a live engine holding the lock says so at once', withEnv({}, async (e) => {
  setup(e);
  e.ok(['engine', 'off', '--words', 'off']);
  const ac = new AbortController();
  const first = engineLoop(e.dir, { signal: ac.signal, log: () => {}, via: 'test' });
  try {
    const r = e.run(['_engine']);
    assert.match(r.out, /another engine runs for this record: an engine \(pid \d+\)/);
    const said = [];
    const started = Date.now();
    assert.equal(await engineLoop(e.dir, { log: (l) => said.push(l), via: 'test' }), null);
    assert.ok(Date.now() - started < OWNERLESS_MS, 'it waited as for a lock nobody holds');
    assert.match(said.join('\n'), /another engine runs for this record/);
  } finally {
    ac.abort();
    await first;
  }
}));

const LEAD_SEES = `${HEAD}fs.writeFileSync(path.join(process.env.MINIONS_ROOT, '..', 'brief-' + label + '.txt'), m('brief', label).stdout);
m('lead', label, '--note', 'asked the owner');
`;

async function stallReview(e) {
  e.ok(['set', 'runner.reviewer.cmd', runner(e, 'dies.mjs', DIES), '--words', 'use the script']);
  e.ok(['set', 'attempts', '2', '--words', 'w']);
  e.ok(['add', 'secure it', '--c', '[see] it is safe', '--class', 'critical', '--area', 'auth', '--words', 'w']);
  tick(e);
  await settle(e);
  assert.match(tick(e), /V1 opened on B1\n.*A2 reviewer r1 started on V1/);
  await settle(e);
  assert.match(tick(e), /A3 reviewer r1 started on V1/);
  await settle(e);
}

test('engine: a review whose reviewer ends as often as attempts allows with no verdict goes to the owner when there is no lead runner; next, owner and health show it stalled', withEnv({}, async (e) => {
  setup(e);
  await stallReview(e);
  const t = tick(e);
  assert.match(t, /L1 stalled on V1/);
  assert.match(t, /Q1 to the owner: L1 needs a decision and no lead runner is set: Review V1 of batch B1 \(cards 1\)/);
  const q = of(e, 'question')[0];
  assert.equal(q.text, 'The check of finished work ended several times without a result: check it again, or drop that work?');
  assert.match(q.context, /^Meanwhile that work goes no further, and nobody is set up to decide it in your place\. /);
  assert.equal(partsProblem(q), null);
  assert.deepEqual([q.waits, q.meanwhile, q.default], ['option', 3, undefined]);
  assert.match(q.detail, /is stalled: its reviewer ended 2 times without a verdict \(last: failed, A3\)\. The engine starts it no more; nothing lands meanwhile\.$/);
  tick(e);
  assert.equal(of(e, 'question').length, 1);
  assert.equal(of(e, 'lead.open').length, 1);
  assert.deepEqual(started(e), ['worker', 'reviewer', 'reviewer']);
  const next = e.ok(['next']);
  assert.match(next, /^review open: V1 of B1 · cards 1 · reviewer r1 · stalled: its reviewer ended 2 times without a verdict \(last: failed, A3\)$/m);
  assert.match(next, /V1 of B1 is stalled: its reviewer ended 2 times/);
  assert.match(next, /· stale 1 ·/);
  const owner = e.ok(['owner']);
  assert.match(owner, /^1\. Q1: The check of finished work ended several times without a result/m);
  assert.match(owner, /^- V1 of B1 · cards 1 · reviewer r1 · stalled: /m);
  const h = e.json(['health']).stalled;
  assert.deepEqual([h.value, h.level, h.detail], [1, 'warn', 'V1']);
  const view = e.json(['board']);
  assert.equal(view.board.engine.waitsOnOwner, 2);
  assert.equal(view.titles['1'], view.columns.doing[0].cards[0].title);
  assert.deepEqual(view.agents.map((a) => a.cards), view.agents.map(() => [1]));
  assert.deepEqual(view.agents.map((a) => [a.role, a.name]).slice(0, 2), [['worker', 'w1'], ['reviewer', 'r1']]);
  assert.equal(view.roles.w1, 'worker');
  assert.ok(view.feed.some((f) => /^worker A1 started on B1$/.test(f.text) && f.cards[0] === 1));
  e.ok(['set', 'attempts', '3', '--words', 'one more try']);
  assert.match(tick(e), /A4 reviewer r1 started on V1/);
}));

test('engine: a review whose reviewer never hands in a verdict opens a lead call that a lead runner takes', withEnv({}, async (e) => {
  setup(e);
  e.ok(['set', 'runner.lead.cmd', runner(e, 'lead.mjs', LEAD_SEES), '--words', 'use the script']);
  await stallReview(e);
  assert.deepEqual(coming(e), [['lead', 'V1', null]]);
  const t = tick(e);
  assert.match(t, /L1 stalled on V1\n.*A4 lead lead started on L1/);
  await settle(e);
  tick(e);
  assert.equal(e.json(['show', 'L1']).state, 'closed');
  const brief = fs.readFileSync(path.join(e.dir, '..', 'brief-L1.txt'), 'utf8');
  assert.match(brief, /Review V1 of batch B1 \(cards 1\) is stalled: its reviewer ended 2 times without a verdict/);
  assert.match(brief, /read what the last reviewer printed: minions log A3/);
  assert.equal(of(e, 'question').length, 0);
  assert.equal(of(e, 'lead.open').length, 1);
  assert.match(e.ok(['next']), /V1 of B1 is stalled/);
  assert.equal(e.json(['health']).stalled.value, 1);
}));

const drifts = async (e) => {
  setup(e);
  await stallReview(e);
  const code = codeOf(e.ok(['review', 'B1']));
  fs.mkdirSync(path.join(e.dir, '.minions', 'local', 'inbox'), { recursive: true });
  fs.writeFileSync(path.join(e.dir, '.minions', 'local', 'inbox', 'V1.json'), JSON.stringify({ findings: [], drift: [{ question: 'A page changed: keep it?', context: 'The work needs this settled.', options: ['leave it => it stays', 'undo it => it goes back'], recommend: 1, because: 'nothing broke', meanwhile: 1 }] }));
  e.ok(['verdict', 'V1', '--code', code]);
};

test('engine: with no lead runner a drift entry waits as a move of the console, and the engine asks the owner nothing', withEnv({}, async (e) => {
  await drifts(e);
  assert.doesNotMatch(tick(e), /to the owner/);
  tick(e);
  assert.equal(of(e, 'question').length, 0);
  assert.equal(e.json(['show', 'L1']).state, 'open');
  assert.deepEqual(coming(e).filter((x) => x[1] === 'L1'), [['lead', 'L1', 'the session']]);
  assert.match(e.ok(['next']), /V1 saw drift: .*you decide as the lead \(L1\) +→ minions brief L1$/m);
}));

test('engine: a lead runner takes a drift entry, and the move leaves the console', withEnv({}, async (e) => {
  await drifts(e);
  e.ok(['set', 'runner.lead.cmd', runner(e, 'lead.mjs', `${HEAD}m('lead', label, '--left', '--note', 'nobody sees it');\n`), '--words', 'use the script']);
  assert.doesNotMatch(e.ok(['next']), /saw drift/);
  assert.match(tick(e), /A\d+ lead lead started on L1/);
  await settle(e);
  tick(e);
  assert.equal(e.json(['show', 'L1']).state, 'closed');
  assert.equal(of(e, 'question').length, 0);
}));

test('engine: a batch sent back for conflict markers gets no new worker until the owner has cleared them; then it lands', withEnv({}, async (e) => {
  setup(e, { worker: MARKERS });
  e.ok(['add', 'merge fixture', '--c', 'it works', '--area', 'a', '--words', 'w']);
  assert.match(tick(e), /A1 worker w1 started on B1/);
  await settle(e);
  assert.equal(e.json(['show', 'B1']).state, 'back');
  assert.deepEqual(coming(e), [['worker', 'B1', "the owner's word on its conflict markers (fine B1)"]]);
  const t = tick(e);
  assert.doesNotMatch(t, /started|escalated/);
  tick(e);
  assert.deepEqual(started(e), ['worker']);
  assert.equal(of(e, 'lead.open').length, 0);
  const next = e.ok(['next']);
  assert.match(next, /^1\. B1 came back: conflict markers in fixture\.txt:1, fixture\.txt:3, fixture\.txt:5; the owner says whether they are meant to be there +→ minions fine B1 --words "…"$/m);
  assert.match(next, /^2\. B1: when they are leftovers, a fresh worker takes it over +→ minions takeover B1 --worker <name> --why "…"$/m);
  assert.equal(e.json(['board']).board.engine.waitsOnOwner, 1);
  e.ok(['fine', 'B1', '--words', 'the fixture keeps them']);
  assert.match(tick(e), /A2 worker w1 started on B1/);
  await settle(e);
  assert.equal(e.json(['show', '1']).column, 'done');
}));

test('engine: a batch a session handed out by hand gets no second worker from the engine until it goes stale', withEnv({}, async (e) => {
  setup(e);
  e.ok(['engine', 'off', '--words', 'by hand']);
  e.ok(['add', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  e.ok(['add', 'other', '--c', 'it works', '--area', 'b', '--words', 'w']);
  e.ok(['dispatch', '1']);
  e.ok(['engine', 'on', '--words', 'drive']);
  const t1 = tick(e);
  assert.doesNotMatch(t1, /started on B1/);
  assert.match(t1, /B2 dispatched/);
  await settle(e);
  assert.doesNotMatch(tick(e), /started on B1/);
  assert.deepEqual(of(e, 'agent.start').map((a) => a.ref), [of(e, 'batch.open')[1].id]);
  const coming = e.json(['board']).next.find((x) => x.label === 'B1');
  assert.match(coming.waits, /^the worker lead handed it to by hand, until it reports or goes stale/);
  e.ok(['set', 'stale', '0']);
  assert.match(tick(e), /A2 worker w1 started on B1/);
  await settle(e);
  tick(e);
  assert.equal(e.json(['show', 'B1']).state, 'landed');
}));

test('engine: a batch handed out by hand and then taken over is the engine\'s to start', withEnv({}, async (e) => {
  setup(e);
  e.ok(['add', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  e.ok(['dispatch', '1']);
  assert.doesNotMatch(tick(e), /started on B1/);
  e.ok(['takeover', 'B1', '--why', 'the session lets the engine have it']);
  assert.match(tick(e), /A1 worker w1-2 started on B1/);
  await settle(e);
}));

test('engine: a batch a session handed out by hand that came back stays the session\'s: the engine starts no worker on it until it goes stale', withEnv({}, async (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'check.mjs', "import fs from 'node:fs';\nprocess.exit(fs.existsSync('bad.txt') ? 1 : 0);\n")}`]);
  e.ok(['set', 'runner.worker.cmd', runner(e, 'worker.mjs', WORKER), '--words', 'use the script']);
  e.ok(['add', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  const wt = e.ok(['dispatch', '1']).match(/^B1 open: .* · (.+)$/m)[1];
  commitFile(wt, 'bad.txt', 'x\n', '1: bad');
  e.run(['report', 'B1', '--done', 'all'], { cwd: wt });
  assert.equal(e.json(['show', 'B1']).state, 'back');
  e.ok(['engine', 'on', '--words', 'drive']);
  assert.doesNotMatch(tick(e), /started on B1/);
  assert.equal(of(e, 'agent.start').length, 0);
  assert.match(e.ok(['next']), /^1\. B1 came back: .*; it stays with the session lead: its worker fixes it and reports again +→ minions show B1$/m);
  assert.match(e.ok(['next']), /^running: B1 · cards 1 · worker w1 · came back: its worker fixes it and reports again · led by the session lead, which handed it out$/m);
  const coming = e.json(['board']).next.find((x) => x.label === 'B1');
  assert.match(coming.text, /^worker w1 again on B1/);
  assert.match(coming.waits, /^the worker lead handed it to by hand, until it reports or goes stale/);
  assert.equal(e.json(['board']).columns.doing[0].session, 'lead');
  git(wt, 'rm', '-q', 'bad.txt');
  git(wt, 'commit', '-q', '-m', '1: fixed');
  assert.match(e.ok(['report', 'B1', '--done', 'all'], { cwd: wt }), /^B1 landed/m);
  assert.equal(of(e, 'agent.start').length, 0);
}));

test('engine: a batch that came back to a session goes to the engine once it is stale', withEnv({}, async (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'check.mjs', "import fs from 'node:fs';\nprocess.exit(fs.existsSync('bad.txt') ? 1 : 0);\n")}`]);
  e.ok(['set', 'runner.worker.cmd', runner(e, 'worker.mjs', `${HEAD}git('rm', '-q', 'bad.txt');\n${WORKER.slice(HEAD.length)}`), '--words', 'use the script']);
  e.ok(['add', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  const wt = e.ok(['dispatch', '1']).match(/^B1 open: .* · (.+)$/m)[1];
  commitFile(wt, 'bad.txt', 'x\n', '1: bad');
  e.run(['report', 'B1', '--done', 'all'], { cwd: wt });
  e.ok(['engine', 'on', '--words', 'drive']);
  e.ok(['set', 'stale', '0']);
  assert.doesNotMatch(e.ok(['next']), /B1 came back/);
  assert.match(tick(e), /A1 worker w1 started on B1/);
  await settle(e);
  tick(e);
  assert.equal(e.json(['show', 'B1']).state, 'landed');
}));

test('engine: a takeover with --hand keeps the batch with the session that took it over, also after an engine worker; a plain takeover gives it to the engine', withEnv({}, async (e) => {
  setup(e, { worker: DIES });
  e.ok(['add', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  assert.match(tick(e), /A1 worker w1 started on B1/);
  await settle(e);
  const hand = e.ok(['takeover', 'B1', '--worker', 'mine', '--hand', '--why', 'a helper of the session takes it']);
  assert.match(hand, /^B1 taken over by mine/m);
  assert.match(hand, /^Raise a fresh agent with exactly this prompt:$/m);
  assert.doesNotMatch(tick(e), /started on B1/);
  assert.equal(of(e, 'agent.start').length, 1);
  const coming = e.json(['board']).next.find((x) => x.label === 'B1');
  assert.match(coming.text, /^worker mine on B1/);
  assert.equal(coming.hand, true);
  assert.equal(e.json(['board']).columns.doing[0].session, 'lead');
  fs.writeFileSync(path.join(e.dir, '.minions', 'local', 'server.json'), JSON.stringify({ pid: process.pid }));
  const plain = e.ok(['takeover', 'B1', '--why', 'the session lets the engine have it']);
  fs.rmSync(path.join(e.dir, '.minions', 'local', 'server.json'));
  assert.match(plain, /^B1 taken over by w1-3 · cards 1 · /m);
  assert.match(plain, /^the engine starts its worker w1-3 on its next round: raise no agent for it yourself; to keep it with this session, take it over with --hand instead$/m);
  assert.doesNotMatch(plain, /Raise a fresh agent/);
  assert.match(tick(e), /A2 worker w1-3 started on B1/);
  await settle(e);
}));

test('engine: a takeover with the engine on and nothing driving it says so and names how to start one', withEnv({}, async (e) => {
  setup(e, { worker: DIES });
  e.ok(['add', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  assert.match(tick(e), /A1 worker w1 started on B1/);
  await settle(e);
  const out = e.ok(['takeover', 'B1', '--why', 'the server stopped']);
  assert.match(out, /^the engine is on, but no server or hub drives it now: its worker w1-2 starts only once one does \(.+ serve, or .+ hub\): raise no agent for it yourself; to keep it with this session, take it over with --hand instead$/m);
  assert.doesNotMatch(out, /on its next round/);
}));

test('engine: next says the engine waits for a server or hub when nothing drives it, and names how to start one', withEnv({}, async (e) => {
  setup(e);
  const undriven = e.ok(['next']);
  assert.match(undriven, /^the engine is on, but no server or hub drives it now: it makes the other moves only once one does \(.+ serve, or .+ hub\)$/m);
  assert.doesNotMatch(undriven, /it makes the other moves itself/);
  const server = path.join(e.dir, '.minions', 'local', 'server.json');
  fs.mkdirSync(path.dirname(server), { recursive: true });
  fs.writeFileSync(server, JSON.stringify({ pid: process.pid }));
  const driven = e.ok(['next']);
  fs.rmSync(server);
  assert.match(driven, /^the engine is on: it makes the other moves itself$/m);
}));

test('engine: a stalled review the engine opened is taken over by hand: review gives it a new code, the verdict lands the batch, the engine starts no more reviewers on it', withEnv({}, async (e) => {
  setup(e);
  await stallReview(e);
  tick(e);
  assert.match(e.ok(['next']), /V1 of B1 is stalled: .*→ minions show L1/);
  assert.match(e.ok(['brief', 'L1']), /have a fresh reviewer finish it by hand: minions review B1 gives V1 a new code/);
  const noCode = e.run(['verdict', 'V1', '--code', 'nope']);
  assert.notEqual(noCode.code, 0);
  assert.match(noCode.all, /minions review B1 takes V1 over with a new code/);
  const out = e.ok(['review', 'B1']);
  assert.match(out, /^V1 open: batch B1 · reviewer r1 · .* · a new code · taken over from the engine, which starts it no more$/m);
  const code = codeOf(out);
  assert.ok(code);
  e.ok(['set', 'attempts', '5', '--words', 'more tries']);
  assert.doesNotMatch(tick(e), /reviewer r1 started/);
  fs.writeFileSync(path.join(e.dir, '.minions', 'local', 'inbox', 'V1.json'), JSON.stringify({ findings: [], covered: 'everything' }));
  e.ok(['verdict', 'V1', '--code', code]);
  tick(e);
  assert.equal(e.json(['show', 'B1']).state, 'landed');
  assert.deepEqual(started(e), ['worker', 'reviewer', 'reviewer']);
}));

test('engine: review refuses to take over a review whose engine reviewer is still at work', withEnv({}, async (e) => {
  setup(e);
  e.ok(['set', 'runner.reviewer.cmd', runner(e, 'slow.mjs', `${HEAD}${GO}`), '--words', 'use the script']);
  e.ok(['add', 'secure it', '--c', '[see] it is safe', '--class', 'critical', '--area', 'auth', '--words', 'w']);
  tick(e);
  await settle(e);
  assert.match(tick(e), /A2 reviewer r1 started on V1/);
  const r = e.run(['review', 'B1']);
  assert.notEqual(r.code, 0);
  assert.match(r.all, /V1 is open on B1 and its reviewer A2 is at work/);
  go(e, 'V1');
  await settle(e);
}));

test('engine: the questions the tool writes itself reach a Polish owner in Polish, with no agents\' words', withEnv({}, async (e) => {
  setup(e, { worker: DIES });
  e.ok(['set', 'attempts', '1', '--words', 'w']);
  e.ok(['set', 'takeovers', '0', '--words', 'w']);
  e.ok(['add', 'make it', '--plain', 'Strona z fakturami będzie działać.', '--c', 'it works', '--area', 'a', '--words', 'Zróbcie to jak najszybciej proszę']);
  tick(e);
  await settle(e);
  tick(e);
  tick(e);
  e.ok(['set', 'budget.agents.day', '1', '--words', 'w']);
  e.ok(['add', 'another', '--c', 'it works', '--area', 'b', '--words', 'Zróbcie też to drugie proszę']);
  tick(e);
  tick(e);
  const asked = of(e, 'question').map((q) => q.text);
  assert.deepEqual(asked, [
    'Praca wróciła, a przekazanie jej nowemu wykonawcy nie jest dozwolone: porzucić ją czy pozwolić na więcej prób i przekazać ją jeszcze raz?',
    'Dzisiejszy limit uruchomień pomocników jest wyczerpany: podnieść go czy poczekać do jutra?',
  ]);
  assert.match(of(e, 'question')[0].context, / Chodzi o: „Strona z fakturami będzie działać\.”$/);
  for (const q of of(e, 'question')) assert.equal(partsProblem({ ...q, held: q.waits === 'held', nothing: q.waits === 'nothing' }), null, q.text);
  e.ok(['set', 'budget.agents.day', '9', '--words', 'w']);
  assert.match(tick(e), /withdrawn: the daily budget of agents is no longer used up/);
}));

test('engine: a runner that cannot start asks the owner in plain words once, and keeps the cause for the agents', withEnv({}, (e) => {
  setup(e);
  e.ok(['add', 'secure it', '--c', 'it is safe', '--area', 'a', '--words', 'w']);
  e.ok(['dispatch', '1']);
  const ctx = engineCtx(e.dir, e.env());
  const refused = () => {
    throw new Refusal("the record's path /a b holds a character that a runner prompt cannot carry", 'do: move it');
  };
  for (let i = 0; i < 2; i++) new Tick(ctx).start('reviewer', ctx.board().find('batch', 1).id, { cards: ctx.board().cardsOf([...ctx.board().cards.keys()]), prompt: refused });
  const qs = of(e, 'question');
  assert.equal(qs.length, 1);
  assert.equal(qs[0].text, 'A helper to check finished work could not be started, so that work waits: repair how helpers start on this machine, or leave it waiting?');
  assert.match(qs[0].context, / This is about: “secure it”$/);
  assert.equal(partsProblem({ ...qs[0], nothing: qs[0].waits === 'nothing' }), null);
  assert.equal(qs[0].detail, "the reviewer runner cannot start on B1: the record's path /a b holds a character that a runner prompt cannot carry");
}));
