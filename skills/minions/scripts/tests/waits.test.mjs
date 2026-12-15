import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { withEnv, wtOf, until, track, SCRIPT, PATIENCE } from './helpers.mjs';
import { HEAD, WORKER, SLOW, setup, tick, of, settle, go } from './engine-kit.mjs';
import { world, onMachine } from './sync-kit.mjs';
import { Ctx } from '../lib/context.mjs';
import { parseArgs } from '../lib/args.mjs';
import { leadMatters } from '../lib/matters.mjs';
import { conflictFiles, probeCost } from '../lib/health.mjs';

function libCtx(e) {
  const ctx = new Ctx({ args: parseArgs([]), cwd: e.dir, env: e.env(), stdin: () => '', command: 'test' });
  ctx.root = e.dir;
  return ctx;
}

const waitMatters = (e) => leadMatters(libCtx(e)).filter((m) => m.kind === 'wait');
const waits = (e) => e.json(['health', 'waits']).items;

test('a reported batch the engine has not landed shows in health with how long and the move; past wait.limit it goes to the lead once, with the move as its command', withEnv({}, async (e) => {
  setup(e);
  e.ok(['set', 'land.auto', 'false', '--words', 'by hand']);
  e.ok(['add', '--tag', 'feature:work', 'one', '--c', '[run] it works', '--area', 'a', '--words', 'w']);
  tick(e);
  await settle(e);
  assert.equal(e.json(['show', 'B1']).state, 'reported');
  const h = e.json(['health']).waits;
  assert.equal(h.label, 'longest wait without a holder');
  assert.match(h.text, /^B1 reported and not landed since \d{4}-\d\d-\d\dT\S+ \(under a minute\) → minions land B1$/);
  assert.equal(h.level, 'warn', 'under wait.limit');
  assert.match(e.ok(['health']), /^longest wait without a holder: B1 reported and not landed since .* → minions land B1/m);
  assert.deepEqual(waitMatters(e), [], 'not past wait.limit yet');
  e.ok(['set', 'wait.limit', '0', '--words', 'at once']);
  assert.equal(e.json(['health']).waits.level, 'bad');
  const [m] = waitMatters(e);
  assert.match(m.line, /^B1 reported and not landed for /);
  assert.equal(m.cmd, 'minions land B1');
  tick(e);
  assert.equal(of(e, 'lead.open').length, 0, 'no agent is raised for it');
  assert.equal(waitMatters(e).length, 1, 'one matter for one wait');
  e.ok(['land', 'B1']);
  assert.equal(e.json(['health']).waits.value, 0);
  assert.equal(e.json(['health']).waits.text, '0');
  assert.deepEqual(waitMatters(e), []);
}));

test("a card that stopped twice on a question shows in health with how long and the edit that gives it what the stops lacked as its move; it goes to the lead once, a rule of the lead does not end the wait, and the owner's question does", withEnv({}, async (e) => {
  setup(e, { check: true });
  e.ok(['engine', 'off', '--words', 'by hand']);
  e.ok(['add', '--tag', 'feature:work', 'pick a db', '--c', '[run] it works', '--area', 'db', '--words', 'w']);
  const inbox = path.join(e.dir, '.minions', 'local', 'inbox');
  let wt = null;
  const stop = (note) => {
    wt ??= wtOf(e.ok(['dispatch', '1']));
    fs.mkdirSync(inbox, { recursive: true });
    fs.writeFileSync(path.join(inbox, 'B1.json'), JSON.stringify({ cards: { 1: { state: 'stuck', note } } }));
    e.ok(['report', 'B1'], { cwd: wt });
  };
  stop('postgres or sqlite?');
  e.ok(['answer', 'Q1', 'sqlite']);
  assert.deepEqual(waits(e), [], 'one stop is no wait');
  stop('postgres or sqlite, again?');
  assert.deepEqual(waits(e), [], 'its question still waits for the lead');
  e.ok(['answer', 'Q2', 'sqlite, as before']);
  const [w] = waits(e);
  assert.equal(w.kind, 'stopped');
  assert.match(w.text, /^card 1 stopped 2 times on a question \(Q1 Q2\): it stays out of work until the owner speaks about it or its criteria or why change, and has waited for under a minute, since \S+ → minions edit 1 --add-c "<what the stops lacked>"$/);
  e.ok(['set', 'wait.limit', '0', '--words', 'at once']);
  e.ok(['engine', 'on', '--words', 'drive']);
  tick(e);
  tick(e);
  assert.equal(of(e, 'lead.open').length, 0);
  assert.deepEqual(waitMatters(e).map((m) => [m.wait.kind, m.cmd]), [['stopped', 'minions edit 1 --add-c "<what the stops lacked>"']], 'one matter for one wait');
  e.ok(['decide', 'use sqlite everywhere', '--scope', 'worker', '--scope', 'area:db']);
  assert.equal(waits(e).length, 1, 'a rule of the lead does not free it');
  e.ok(['ask', 'Which database does the app use?', '--context', 'Its worker asked twice.', '--option', 'sqlite => one file', '--option', 'postgres => a server', '--recommend', '1', '--because', 'it is simpler', '--blocks', '1']);
  assert.deepEqual(waits(e), [], 'his question holds it');
}));

test('an agent silent past agent.silent shows in health with how long and its log as the move; it goes to the lead once, and no question to the owner', withEnv({}, async (e) => {
  setup(e, { worker: SLOW });
  e.ok(['set', 'agent.silent', '0', '--words', 'at once']);
  e.ok(['set', 'wait.limit', '0', '--words', 'at once']);
  e.ok(['add', '--tag', 'feature:work', 'one', '--c', '[run] it works', '--area', 'a', '--words', 'w']);
  assert.match(tick(e), /A1 worker w1 started on B1/);
  const [w] = waits(e);
  assert.equal(w.kind, 'silent');
  assert.match(w.text, /^A1 \(worker on B1\) silent for under a minute, since \S+, past wait\.limit → minions log A1$/);
  for (let i = 0; i < 3; i++) assert.doesNotMatch(tick(e), /wait on|to the owner/);
  const [m] = waitMatters(e);
  assert.deepEqual([m.wait.kind, m.cmd], ['silent', 'minions log A1']);
  assert.deepEqual([of(e, 'lead.open').length, of(e, 'question').length], [0, 0], 'no call and no question');
  go(e, 'B1');
  await settle(e);
}));

test('a card in two open batches shows in health with how long and the cancel as its move; it goes to the lead once', withEnv({ git: false }, async (e) => {
  const w = world(e);
  const mac = onMachine(e, w.one.m, 'Mac');
  const gaia = onMachine(e, w.two.m, 'Gaia');
  mac.ok(['set', 'sync.push', 'true', '--words', 'push the record']);
  mac.ok(['add', '--tag', 'feature:work', 'the card', '--c', '[see] it shows', '--area', 'a', '--words', 'w']);
  mac.ok(['sync']);
  gaia.ok(['sync']);
  mac.ok(['dispatch', '1', '--here', '--worker', 'w-mac']);
  gaia.ok(['dispatch', '1', '--here', '--worker', 'w-gaia']);
  for (let i = 0; i < 2; i++) {
    mac.ok(['sync']);
    gaia.ok(['sync']);
  }
  const [t] = mac.json(['health', 'waits']).items;
  assert.equal(t.kind, 'twin');
  assert.match(t.text, /^card 1 in B\S+ and B\S+ at once for under a minute, since \S+ → minions cancel B\S+ --why "…"$/);
  mac.ok(['set', 'runner.worker.cmd', 'node -e 0 {prompt}', '--words', 'w']);
  mac.ok(['set', 'wait.limit', '0', '--words', 'at once']);
  mac.ok(['engine', 'on', '--words', 'drive']);
  mac.ok(['_engine', '--once']);
  const twins = mac.json(['board']).matters.filter((m) => m.kind === 'wait' && /^card 1 in B\S+ and B\S+ at once/.test(m.line));
  assert.equal(twins.length, 1);
  assert.match(twins[0].cmd, /^minions cancel B\S+ --why "…"$/);
}));

test('health counts the files of landing conflicts over the last 7 days, the most often first, and the seconds the probes took per landing', () => {
  const now = Date.parse('2026-12-06T12:00:00Z');
  const day = 86400000;
  const iso = (ms) => new Date(ms).toISOString();
  const fail = (files, ago) => ({ kind: 'conflict', detail: files.join(', '), files: null, at: iso(now - ago) });
  const batches = new Map([
    ['b1', { id: 'b1', fails: [fail(['CHANGELOG.md', 'lib/a.mjs'], day), fail(['CHANGELOG.md'], 2 * day)], landed: { n: 10 } }],
    ['b2', { id: 'b2', fails: [fail(['CHANGELOG.md'], 3 * day), fail(['old.txt'], 9 * day), { kind: 'red', detail: 'x', at: iso(now) }], landed: { n: 20 } }],
    ['b3', { id: 'b3', fails: [], landed: null }],
  ]);
  assert.deepEqual(conflictFiles({ batches }, now), [{ file: 'CHANGELOG.md', n: 3 }, { file: 'lib/a.mjs', n: 1 }]);
  const runs = new Map([
    ['r1', { probe: 'p1', batch: 'b1', where: 'landing', secs: 4, n: 9 }],
    ['r2', { probe: 'p2', batch: 'b1', where: 'landing', secs: 6, n: 9 }],
    ['r3', { probe: 'p1', batch: 'b2', where: 'target', secs: 20, n: 19 }],
    ['r4', { probe: 'p1', batch: 'b2', where: 'batch', secs: 99, n: 19 }],
    ['r5', { check: 'fast', batch: 'b2', where: 'landing', secs: 99, n: 19 }],
  ]);
  assert.equal(probeCost({ batches, runs }), 15);
  assert.equal(probeCost({ batches: new Map(), runs: new Map() }), null);
});

test('a defect with no probe and no check of its own shows no wait in health, raises no lead call, and the engine gives it to a worker at once', withEnv({}, async (e) => {
  setup(e);
  e.ok(['add', '--tag', 'feature:work', 'the search box jumps', '--kind', 'defect', '--c', '[see] the search box stays on its row', '--words', 'w']);
  assert.doesNotMatch(e.ok(['health', 'waits']), /card 1/);
  const first = tick(e);
  assert.doesNotMatch(first, /L\d+ wait/);
  assert.match(first, /B1 dispatched: 1 card/);
  assert.deepEqual(waitMatters(e), []);
  assert.equal(of(e, 'lead.open').length, 0);
  await settle(e);
}));

test('a defect whose check is green on the target gets no lead call and goes to a worker', withEnv({}, async (e) => {
  setup(e);
  e.ok(['add', '--tag', 'feature:work', 'the search box jumps', '--kind', 'defect', '--c', '[run] the search box stays on its row', '--words', 'w']);
  const first = tick(e);
  assert.doesNotMatch(first, /L\d+ wait/);
  assert.match(first, /B1 dispatched: 1 card/);
  await settle(e);
  assert.deepEqual(waitMatters(e), []);
  assert.equal(of(e, 'lead.open').length, 0);
}));

test('a ready defect no command shows is called on by no lead over several rounds, so no count of calls starts on it and the owner is asked nothing', withEnv({}, async (e) => {
  setup(e);
  e.ok(['add', '--tag', 'feature:work', 'the search box jumps', '--kind', 'defect', '--c', '[see] the search box stays on its row', '--words', 'w']);
  for (let i = 0; i < 3; i++) {
    tick(e);
    await settle(e);
  }
  assert.deepEqual(waitMatters(e), []);
  assert.equal(of(e, 'lead.open').length, 0);
  assert.equal(of(e, 'question').length, 0);
  assert.equal(of(e, 'batch.open').length, 1);
}));

test('a defect no command shows goes to a worker with no lead call, so no lead takes it into work and the owner is asked nothing', withEnv({}, async (e) => {
  setup(e);
  e.ok(['add', '--tag', 'feature:work', 'the search box jumps', '--kind', 'defect', '--c', '[see] the search box stays on its row', '--words', 'w']);
  assert.match(tick(e), /B1 dispatched: 1 card/);
  await settle(e);
  assert.equal(of(e, 'lead.open').length, 0);
  assert.equal(of(e, 'question').length, 0, 'nobody asked the owner');
  assert.match(e.ok(['show', '1']), /^accepted: owner$/m, 'it stays taken in by the owner\'s words alone');
}));

test('a defect no command shows is dropped by no lead: no call is raised, and it stays in work', withEnv({}, async (e) => {
  setup(e);
  e.ok(['add', '--tag', 'feature:work', 'the search box jumps', '--kind', 'defect', '--c', '[see] the search box stays on its row', '--words', 'w']);
  assert.match(tick(e), /B1 dispatched: 1 card/);
  await settle(e);
  assert.equal(of(e, 'lead.open').length, 0);
  assert.equal(of(e, 'card.drop').length, 0);
  assert.notEqual(e.json(['show', '1']).column, 'dropped');
}));

test('a question to the owner about a defect no command shows holds the card until he answers, with no wait call, and his answer lets a worker take it', withEnv({}, async (e) => {
  setup(e);
  e.ok(['add', '--tag', 'feature:work', 'the search box jumps', '--kind', 'defect', '--c', '[see] the search box stays on its row', '--words', 'w']);
  e.ok(['ask', 'Does the search box jump on a phone?', '--context', 'No command shows the jump.', '--option', 'yes => the card is worked', '--option', 'no => the card is dropped', '--recommend', '1', '--because', 'phone users report it', '--blocks', '1']);
  const refused = e.run(['dispatch', '1']);
  assert.equal(refused.code, 1);
  assert.match(refused.err, /card 1 is blocked by Q1/);
  assert.doesNotMatch(tick(e), /L\d+ wait|B1 dispatched/, 'the question holds the card');
  assert.deepEqual(waitMatters(e), []);
  assert.equal(of(e, 'lead.open').length, 0);
  e.ok(['answer', 'Q1', 'it jumps on phones too', '--words', 'it jumps on phones too']);
  assert.match(tick(e), /B1 dispatched: 1 card/);
  await settle(e);
}));

const WAIT_FOR_FILE = `import fs from 'node:fs';
const go = process.argv[2];
const end = Date.now() + ${PATIENCE};
while (!fs.existsSync(go) && Date.now() < end) await new Promise((r) => setTimeout(r, 50));
`;

const WAITS_FOR_GPU = (wait) => `${HEAD}const use = spawnSync(process.execPath, [${JSON.stringify(SCRIPT)}, 'use', 'gpu', '--', process.execPath, ${JSON.stringify(wait)}, path.join(process.env.MINIONS_ROOT, '..', 'go-' + label)], { encoding: 'utf8' });
process.stdout.write(use.stdout + use.stderr);
${WORKER.slice(HEAD.length)}`;

const resourceTable = (e) => {
  try {
    return JSON.parse(fs.readFileSync(path.join(e.base, 'home', 'resources.json'), 'utf8'));
  } catch {
    return {};
  }
};

test('an agent whose batch has a command that waits for a resource of this machine is not silent, though its files do not move', withEnv({}, async (e) => {
  e.ok(['hub', 'resource', 'gpu', '--what', 'loading or running a model']);
  const wait = path.join(e.base, 'wait-for-file.mjs');
  fs.writeFileSync(wait, WAIT_FOR_FILE);
  setup(e, { worker: WAITS_FOR_GPU(wait) });
  e.ok(['set', 'agent.silent', '0', '--words', 'at once']);
  e.ok(['add', '--tag', 'feature:work', 'one', '--c', '[run] it works', '--area', 'a', '--words', 'w']);
  const nowhere = path.join(e.base, 'nowhere');
  fs.mkdirSync(nowhere);
  track(spawn(process.execPath, [SCRIPT, 'use', 'gpu', '--', process.execPath, wait, path.join(e.base, 'go-holder')], { cwd: nowhere, env: e.env(), stdio: 'ignore' }));
  await until('the holder uses the resource', () => resourceTable(e).gpu?.using.length === 1);
  assert.match(tick(e), /A1 worker w1 started on B1/);
  await until('the worker\'s command waits for the resource', () => resourceTable(e).gpu?.waiting.length === 1);
  assert.deepEqual(waits(e).filter((w) => w.kind === 'silent'), [], 'the worker waits for gpu, so it is not silent');
  assert.match(e.ok(['show', 'B1']), /^waits for gpu, used by .+ since \d\d:\d\d$/m);
  go(e, 'holder');
  await until('the worker\'s command uses the resource', () => resourceTable(e).gpu?.using.some((x) => x.batch === 'B1'));
  assert.match(e.ok(['show', 'B1']), /^uses gpu since \d\d:\d\d \(".*wait-for-file\.mjs.*"\)$/m);
  go(e, 'B1');
  await settle(e);
  assert.equal(e.json(['show', 'B1']).state, 'landed', 'the worker reported once its command ended, and its work landed');
}));
