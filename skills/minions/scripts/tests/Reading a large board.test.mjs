import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { withEnv, git, runInside, SCRIPT } from './helpers.mjs';
import { Config } from '../lib/config.mjs';

const THINGS = 8000;
const ACTS = 25000;
const TEST_NAMES = Array.from({ length: 400 }, (_, i) => `a test of the suite number ${i + 1}`);

// The bound is on seconds of processor of the thread of the command, without the helper threads of Node, which a busy machine stretches far less than seconds on the clock. It still stretches them, so they are
// counted against this fixed work of the kind a command spends its time on, which takes REFERENCE_SECS of them on a machine at rest.
const REFERENCE = "const s = JSON.stringify(Array.from({ length: 20000 }, (_, i) => ({ id: i, text: 'x'.repeat(100) }))); for (let i = 0; i < 20; i++) JSON.parse(s);";
const REFERENCE_SECS = 0.15;
// the clock says only that a command hangs: a busy machine alone has made one take 17 seconds
const CLOCK_MS = 120000;
const METER = "data:text/javascript,process.on('exit',()=>{const u=(process.threadCpuUsage??process.cpuUsage).call(process);process.stderr.write('\\nprocessor '+(u.user+u.system)/1e6)})";

function processor(args, cwd) {
  const r = spawnSync(process.execPath, ['--import', METER, ...args], { cwd, encoding: 'utf8', maxBuffer: 1 << 28, timeout: CLOCK_MS });
  assert.equal(r.error, undefined, `${args.at(-1)} within ${CLOCK_MS / 1000} s on the clock`);
  return { r, secs: Number(r.stderr.match(/processor ([\d.]+)$/)[1]) };
}

// The mix follows a board worked for three weeks: four checks, one of them with a result for each test and a command for chosen tests,
// runs that are most of the acts, named tests on many criteria, and cards, requirements, batches, decisions, questions and agents as things.
function largeBoard(dir, commit) {
  const events = path.join(dir, '.minions', 'events');
  const file = path.join(events, fs.readdirSync(events).find((f) => f.endsWith('.jsonl')));
  const lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  const writer = lines[0].id.slice(0, lines[0].id.lastIndexOf('.'));
  let n = lines.length;
  const start = Date.parse(lines[0].at);
  const out = [];
  const put = (by, body) => {
    n++;
    const id = `${writer}.${n}`;
    out.push(JSON.stringify({ id, n, at: new Date(start + n * 1000).toISOString().replace(/\.\d+Z$/, 'Z'), by, ...body }));
    return id;
  };
  const owner = { via: 'lead', words: 'go' };
  for (const [key, value] of [['checks.fast.cmd', 'true'], ['checks.fast.outcomes', 'tap:report.txt'], ['checks.fast.only', 'true {tests}'], ['checks.full.cmd', 'true'], ['checks.law.cmd', 'true'], ['checks.systems.cmd', 'true'], ['land.check', 'fast']]) put('lead', { do: 'config', key, value });
  const made = { card: 0, decision: 0, question: 0, batch: 0, agent: 0, run: 0 };
  const things = () => made.card + made.decision + made.question + made.batch + made.agent;
  const reqs = [];
  const cards = [];
  const addCard = (kind, extra) => put('owner', { ...owner, do: 'card.add', no: ++made.card, title: `Thing ${made.card} of a large board`, why: 'one of many, so that every view reads a board of the size reached after weeks of work', criteria: [{ text: `thing ${made.card} does what it says`, by: 'run' }], kind, area: `area${made.card % 12}`, tags: [], after: [], caused_by: [], rank: made.card, ...extra });
  for (let i = 0; i < 400; i++) {
    const req = addCard('requirement', { class: 'standard', from_cards: reqs.length ? [reqs[(i * 7) % reqs.length]] : [] });
    reqs.push(req);
    put('owner', { ...owner, do: 'card.accept', cards: [req] });
    put('lead', { do: 'criterion.tests', card: req, criterion: 0, check: 'fast', tests: [TEST_NAMES[i]] });
  }
  for (let i = 0; things() < THINGS; i++) {
    const card = addCard('task', { class: 'routine', from_cards: [reqs[i % reqs.length]] });
    cards.push(card);
    put('owner', { ...owner, do: 'card.accept', cards: [card] });
    if (i % 2 === 0) put('lead', { do: 'criterion.tests', card, criterion: 0, check: 'fast', tests: [TEST_NAMES[i % 400]] });
    if (i % 5 < 2) {
      const batch = put('lead', { do: 'batch.open', no: ++made.batch, cards: [card], worker: `w${made.batch}`, built: { decisions: [], defaults: [] } });
      if (i % 200) put('lead', { do: 'batch.cancel', batch, why: 'a later one takes its place' });
    }
    if (i % 5 === 2) put('owner', { ...owner, do: 'decision', no: ++made.decision, text: `Decision ${made.decision}: it holds where it says.`, scope: [[`card:${card}`], [`area:area${i % 12}`], ['reviewer']][i % 3], replaces: [] });
    if (i % 5 === 3) {
      const q = put('lead', { do: 'question', no: ++made.question, text: `Question ${made.question}?`, default: 'as it is', card, blocks: [], refs: [] });
      put('lead', { do: 'answer', question: q, text: 'as it is' });
    }
    if (i % 5 === 4) {
      const agent = put('engine', { do: 'agent.start', no: ++made.agent, role: 'worker', ref: card, runner: 'claude -p', model: 'claude-haiku-5-5', pid: 0, attempt: 1 });
      put('engine', { do: 'agent.end', agent, state: 'done', exit: 0, secs: 12.5 });
    }
  }
  for (let i = 0; n < ACTS; i++) {
    const tests = i % 100 === 0 ? TEST_NAMES.map((name) => ({ name, outcome: 'passed' })) : undefined;
    put('lead', { do: 'run', no: ++made.run, check: ['fast', 'full', 'law', 'systems'][i % 4], cmd: 'true', repo: null, where: 'target', commit, dirty: false, state: 'done', exit: 0, secs: 30.9, tail: 'ok', tests });
  }
  fs.appendFileSync(file, out.join('\n') + '\n');
  return { requirement: 1, card: made.card, batch: made.batch, things: things(), acts: n };
}

test('on a generated board of 8,000 things and 25,000 acts each command that only reads answers within 5 seconds', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['set', 'product', 'none']);
  const board = largeBoard(e.dir, git(e.dir, 'rev-parse', 'HEAD').trim());
  assert.ok(board.things >= THINGS && board.acts >= ACTS, `${board.things} things and ${board.acts} acts`);
  const slow = [];
  for (const command of [['show', `${board.card}`], ['show', `${board.requirement}`], ['next'], ['list'], ['list', 'runs'], ['brief', `B1`], ['health'], ['today'], ['today', '--json'], ['requirements'], ['owner'], ['stats'], ['runs'], ['config']]) {
    let secs = Infinity;
    // other work on the machine only ever adds time, so a command over the bound is judged by the fastest of three runs
    for (let i = 0; i < 3 && secs >= 5; i++) {
      const { r, secs: took } = processor([SCRIPT, ...command, '--root', e.dir], e.dir);
      const busy = Math.max(1, processor(['-e', REFERENCE], e.dir).secs / REFERENCE_SECS);
      secs = Math.min(secs, took / busy);
      console.log(`${command.join(' ')}: ${took.toFixed(2)} s of processor on a machine ${busy.toFixed(1)} times slower, exit ${r.status}`);
      assert.equal(r.status, 0, `${command.join(' ')}: ${r.stderr}`);
    }
    if (secs >= 5) slow.push(`${command.join(' ')} ${secs.toFixed(1)} s`);
  }
  assert.deepEqual(slow, []);

  const worked = [];
  const own = Config.prototype.checkOf;
  Config.prototype.checkOf = function (name) {
    worked.push(name);
    return own.call(this, name);
  };
  try {
    // inside this process also when the suite starts one for each command: the count is of this process's calls
    assert.equal(runInside(['show', `${board.card}`], { cwd: e.dir, env: e.env() }).code, 0);
  } finally {
    Config.prototype.checkOf = own;
  }
  // at most once for each check after each setting, over runs that ask thousands of times
  assert.ok(worked.length > 0 && worked.length <= 4 * 10, `what a check is was worked out ${worked.length} times for one command`);
}));
