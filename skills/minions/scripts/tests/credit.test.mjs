import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, SCRIPT, PATIENCE } from './helpers.mjs';
import { pidAlive } from '../lib/util.mjs';
import { limitIn, limitInLog, clock } from '../lib/credit.mjs';
import { PRESETS } from '../lib/presets.mjs';

const S = JSON.stringify(SCRIPT);
const CLAUDE_SAID = "You've hit your weekly limit · resets 2am (Europe/Warsaw)";
const T3_SAID = `Delegated task (Minions B55: a plain line for the owner) [failed]:\nClaude API rate limit reached. Try again later.\n\nLast assistant message before the run failed:\n\n${CLAUDE_SAID}`;

const WORKER = `import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
const label = process.argv[2].match(/brief ([BVL]\\d+)/)[1];
const flag = path.join(process.env.MINIONS_ROOT, '..', 'out-of-credit');
if (fs.existsSync(flag)) {
  console.log(JSON.stringify({ status: 'failed', error: ${JSON.stringify(CLAUDE_SAID)} }));
  process.exit(1);
}
const gate = path.join(process.env.MINIONS_ROOT, '..', 'gate');
const go = path.join(process.env.MINIONS_ROOT, '..', 'go');
for (const end = Date.now() + ${PATIENCE}; fs.existsSync(gate) && !fs.existsSync(go) && Date.now() < end;) await new Promise((r) => setTimeout(r, 50));
const git = (...a) => spawnSync('git', a, { stdio: 'ignore' });
fs.writeFileSync('work-' + label + '.txt', 'x\\n');
git('add', '-A');
git('commit', '-q', '-m', 'work ' + label);
const r = spawnSync(process.execPath, [${S}, 'report', label, '--done', 'all', '--note', 'done'], { encoding: 'utf8' });
process.stdout.write(r.stdout + r.stderr);
`;

const tick = (e) => e.ok(['_engine', '--once']);
const of = (e, kind) => e.events().filter((x) => x.do === kind);

async function settle(e, ms = PATIENCE) {
  const end = Date.now() + ms;
  for (;;) {
    const alive = of(e, 'agent.start').filter((a) => a.pid && !fs.existsSync(path.join(e.dir, '.minions', 'local', 'agents', `A${a.no}.result.json`)) && !of(e, 'agent.end').some((x) => x.agent === a.id) && pidAlive(a.pid));
    if (!alive.length) return;
    if (Date.now() > end) throw new Error(`agents still running: ${alive.map((a) => `A${a.no}`).join(' ')}`);
    await new Promise((r) => setTimeout(r, 100));
  }
}

function setup(e) {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  e.ok(['set', 'runner.worker.cmd', `${script(e, 'worker.mjs', WORKER)} {prompt}`, '--words', 'use the script']);
  e.ok(['set', 'runner.worker.output', 't3-json', '--words', 'w']);
  e.ok(['set', 'runner.worker.limit', PRESETS['t3-workflow'].limit, '--words', 'w']);
  e.ok(['set', 'attempts', '1', '--words', 'w']);
  e.ok(['engine', 'on', '--words', 'drive']);
  e.ok(['tag', 'feature:work', '--title', 'The work', '--words', 'the work is on']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
}

test('credit: the t3 presets name what their platform printed when the weekly limit ran out', withEnv({}, (e) => {
  assert.equal(limitIn(`{"type":"result","is_error":true,"result":${JSON.stringify(CLAUDE_SAID)}}`, [PRESETS['t3-workflow'].limit]), CLAUDE_SAID);
  assert.equal(limitIn(JSON.stringify({ status: 'failed', error: T3_SAID }), [PRESETS['t3-workflow'].limit]), 'Claude API rate limit reached. Try again later.');
  assert.equal(limitIn('the tests failed: 3 of 200', [PRESETS['t3-workflow'].limit]), null);
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['runner', 'preset', 't3-workflow', '--words', 'use t3']);
  assert.match(e.ok(['runner']), /^worker: minions _t3-workflow .* · limit \/Claude API rate limit reached\|You've hit your \\w\+ limit\/$/m);
  assert.equal(e.json(['config'])['runner.reviewer.limit'], PRESETS['t3-workflow'].limit);
}));

test('credit: a runner set up without the limit setting takes the one of T3 when it reads T3\'s output, unless it is set to nothing', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['set', 'runner.worker.cmd', 'agent {prompt}', '--words', 'w']);
  assert.doesNotMatch(e.ok(['runner']), /limit/);
  const limit = () => e.json(['runner']).runners.worker.limit;
  e.ok(['set', 'runner.worker.output', 'text', '--words', 'w']);
  assert.equal(limit(), null);
  e.ok(['set', 'runner.worker.output', 't3-json', '--words', 'w']);
  assert.equal(limit(), PRESETS['t3-workflow'].limit);
  e.ok(['set', 'runner.worker.limit', '', '--words', 'w']);
  assert.equal(limit(), null);
}));

test('credit: only the platform\'s own final answer in a log counts, not what the agent read', withEnv({}, (e) => {
  const file = path.join(e.base, 'agent.log');
  const read = (output, ...lines) => {
    fs.writeFileSync(file, lines.map((l) => (typeof l === 'string' ? l : JSON.stringify(l))).join('\n') + '\n');
    return limitInLog(file, { output, usage: 'none', limit: PRESETS['t3-workflow'].limit });
  };
  const quoted = { status: 'running', threadId: 'th1', reply: CLAUDE_SAID };
  const final = (error) => ({ status: 'failed', threadId: 'th1', error });
  assert.equal(read('t3-json', quoted, final(CLAUDE_SAID)), CLAUDE_SAID);
  assert.equal(read('t3-json', quoted, final('')), null);
  assert.equal(read('t3-json', quoted, { status: 'completed', threadId: 'th1', reply: CLAUDE_SAID }), null);
  assert.equal(read('t3-json', quoted), null);
  assert.equal(read('t3-json', CLAUDE_SAID), CLAUDE_SAID);
  assert.equal(read('t3-json', { type: 'x', pad: CLAUDE_SAID + 'x'.repeat(2 * 1024 * 1024) }, final(CLAUDE_SAID)), CLAUDE_SAID);
  assert.equal(read('t3-json', JSON.stringify({ status: 'failed', reply: null, error: T3_SAID }, null, 2)), 'Claude API rate limit reached. Try again later.');
  assert.equal(read('t3-json', { status: 'failed', reply: CLAUDE_SAID, error: 'the thread was interrupted' }), null);
  assert.equal(read('t3-json', 'Claude API rate limit reached. Try again later.'), 'Claude API rate limit reached. Try again later.');
  assert.equal(read('text', 'worked', CLAUDE_SAID), CLAUDE_SAID);
}));

test('credit: an agent that ends on the usage limit is no attempt; the engine holds new agents, says so in next, owner and the page, tries one again after the pause and goes on when it runs', withEnv({}, async (e) => {
  setup(e);
  const flag = path.join(e.dir, '..', 'out-of-credit');
  fs.writeFileSync(flag, '');
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  e.ok(['add', '--tag', 'feature:work', 'other', '--c', 'it works', '--area', 'b', '--words', 'w']);
  const t1 = tick(e);
  assert.match(t1, /A1 worker w1 started on B1/);
  assert.match(t1, /A2 worker w2 started on B2/);
  await settle(e);
  const t2 = tick(e);
  assert.match(t2, /A1 ended: limit/);
  assert.doesNotMatch(t2, /started|escalated|Q\d/);
  const end = of(e, 'agent.end')[0];
  assert.deepEqual([end.state, end.limit], ['limit', CLAUDE_SAID]);
  const line = /^agents cannot run for lack of credit or a usage limit since \d{4}-\d\d-\d\d \d\d:\d\d UTC([+-]\d\d:\d\d)? \(A\d on B\d: "You've hit your weekly limit · resets 2am \(Europe\/Warsaw\)"\); the next try is due at \d{4}-\d\d-\d\d \d\d:\d\d UTC([+-]\d\d:\d\d)?$/m;
  assert.match(e.ok(['next']), line);
  assert.match(e.ok(['owner']), line);
  const board = e.json(['board']).board;
  assert.match(board.credit.line, line);
  assert.match(board.credit.short, /^no credit or usage left since /);
  assert.match(board.credit.unzoned, /since \{since\} \(A\d on B\d: .*the next try is due at \{next\}$/);
  assert.match(board.engine.why ?? '', /^$|agents cannot run|no hub runs the engine: minions hub/);
  assert.equal(of(e, 'lead.open').length, 0);
  assert.equal(of(e, 'question').length, 0);
  e.ok(['set', 'credit.pause', '0', '--words', 'try at once']);
  const t3 = tick(e);
  assert.match(t3, /A3 worker w\d started on B\d/);
  assert.doesNotMatch(t3, /(?<![\w-])A4(?!\w)/);
  assert.equal(of(e, 'agent.start')[2].attempt, 1);
  await settle(e);
  e.ok(['set', 'credit.pause', '30', '--words', 'wait again']);
  const t4 = tick(e);
  assert.match(t4, /A3 ended: limit/);
  assert.doesNotMatch(t4, /started/);
  fs.rmSync(flag);
  fs.writeFileSync(path.join(e.dir, '..', 'gate'), '');
  e.ok(['set', 'credit.pause', '0', '--words', 'try at once']);
  const t5 = tick(e);
  assert.match(t5, /A4 worker w\d started/);
  assert.doesNotMatch(t5, /(?<![\w-])A5(?!\w)/);
  assert.match(e.ok(['next']), /; A4 tries now$/m);
  fs.writeFileSync(path.join(e.dir, '..', 'go'), '');
  await settle(e);
  tick(e);
  await settle(e);
  tick(e);
  await settle(e);
  tick(e);
  assert.equal(e.json(['show', 'B1']).state, 'landed');
  assert.equal(e.json(['show', 'B2']).state, 'landed');
  assert.doesNotMatch(e.ok(['next']), /cannot run/);
  assert.equal(e.json(['board']).board.credit, null);
  assert.equal(of(e, 'lead.open').length, 0);
}));

test('credit: a reviewer that ends on the usage limit is no attempt: the review does not stall', withEnv({}, async (e) => {
  setup(e);
  e.ok(['set', 'runner.reviewer.cmd', `${script(e, 'reviewer.mjs', `console.log(${JSON.stringify(CLAUDE_SAID)}); process.exit(1);\n`)} {prompt}`, '--words', 'use the script']);
  e.ok(['set', 'runner.reviewer.limit', PRESETS['t3-workflow'].limit, '--words', 'w']);
  e.ok(['add', '--tag', 'feature:work', 'secure it', '--c', '[see] it is safe', '--class', 'critical', '--area', 'auth', '--words', 'w']);
  tick(e);
  await settle(e);
  assert.match(tick(e), /A2 reviewer r1 started on V1/);
  await settle(e);
  const t = tick(e);
  assert.match(t, /A2 ended: limit/);
  assert.doesNotMatch(t, /stalled|L\d/);
  assert.doesNotMatch(e.ok(['next']), /is stalled/);
  assert.equal(e.json(['health']).stalled.value, 0);
}));

test('credit: a session that leads by hand tells the tool what its child printed and gets the same line', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  e.ok(['dispatch', '1']);
  const not = e.ok(['ended', 'B1', '--said', 'the worker crashed on a test']);
  assert.match(not, /not what a platform prints when credit or a usage limit ran out: nothing recorded on B1/);
  assert.equal(of(e, 'agent.start').length, 0);
  const out = e.ok(['ended', 'B1', '--said', T3_SAID]);
  assert.match(out, /^agents cannot run for lack of credit or a usage limit since .* \(A1 on B1: "Claude API rate limit reached\. Try again later\."\); the next try is due at /m);
  assert.match(out, /counts as no attempt on B1/);
  assert.match(e.ok(['next']), /^agents cannot run for lack of credit/m);
  assert.equal(e.json(['show', 'B1']).state, 'open');
  e.ok(['report', 'B1', '--done', 'all', '--note', 'a later child did it'], { cwd: e.json(['show', 'B1']).worktree });
  assert.doesNotMatch(e.ok(['next']), /cannot run/);
}));

test('credit: a T3 turn cut short before it had a thread is a limit; one that had a thread is failed', withEnv({}, (e) => {
  const file = path.join(e.base, 'agent.log');
  const cut = "the agent's turn was cut short: failed";
  const read = (...lines) => {
    fs.writeFileSync(file, lines.map((l) => JSON.stringify(l)).join('\n') + '\n');
    return limitInLog(file, { output: 't3-json', limit: PRESETS['t3-workflow'].limit });
  };
  assert.equal(read({ status: 'failed', error: cut }), cut);
  assert.equal(read({ status: 'running', threadId: 'th1', runId: 'r1' }, { status: 'failed', threadId: 'th1', error: cut }), null);
  assert.equal(read({ status: 'failed', threadId: 'th1', error: cut }), null);
  assert.equal(read({ status: 'failed', error: 'the tests failed: 3 of 200' }), null);
}));

test('credit: an agent cut short before its thread existed ends on the usage limit: no attempt, no question, and it tries again once the pause is over', withEnv({}, async (e) => {
  setup(e);
  const cut = script(e, 'cut.mjs', "console.log(JSON.stringify({ status: 'failed', error: \"the agent's turn was cut short: failed\" })); process.exit(1);\n");
  e.ok(['set', 'runner.worker.cmd', `${cut} {prompt}`, '--words', 'cut short']);
  e.ok(['add', '--tag', 'feature:work', 'make it', '--c', 'it works', '--area', 'a', '--words', 'w']);
  assert.match(tick(e), /A1 worker w\d started on B1/);
  await settle(e);
  const t = tick(e);
  assert.match(t, /A1 ended: limit/);
  assert.doesNotMatch(t, /started|escalated|Q\d/);
  const end = of(e, 'agent.end')[0];
  assert.deepEqual([end.state, end.limit], ['limit', "the agent's turn was cut short: failed"]);
  assert.equal(of(e, 'question').length, 0);
  e.ok(['set', 'credit.pause', '0', '--words', 'try at once']);
  assert.match(tick(e), /A2 worker w\d started on B1/);
  assert.equal(of(e, 'agent.start')[1].attempt, 1);
  await settle(e);
}));

test('credit: a time on the command line names its zone', () => {
  const zone = process.env.TZ;
  try {
    for (const [tz, want] of [['UTC', '2026-12-04 19:53 UTC'], ['Europe/Warsaw', '2026-12-04 20:53 UTC+01:00'], ['America/St_Johns', '2026-12-04 16:23 UTC-03:30']]) {
      process.env.TZ = tz;
      assert.equal(clock('2026-12-04T19:53:00.000Z'), want);
    }
  } finally {
    if (zone === undefined) delete process.env.TZ;
    else process.env.TZ = zone;
  }
});
