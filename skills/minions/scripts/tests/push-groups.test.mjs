import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, git, beforeTracing } from './helpers.mjs';
import { setup, settle, of, HEAD } from './engine-kit.mjs';
import { Ctx } from '../lib/context.mjs';
import { parseArgs } from '../lib/args.mjs';
import { openLead } from '../lib/briefs.mjs';
import { holderLine, unheldWaits, waitIds } from '../lib/waits.mjs';
import { clockMs } from '../lib/clock.mjs';

const STATE = `import fs from 'node:fs';
import path from 'node:path';
const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\\/([A-Za-z]:)/, '$1'));
const file = path.join(here, 'ci.json');
export const read = () => JSON.parse(fs.readFileSync(file, 'utf8'));
export const write = (ci) => fs.writeFileSync(file, JSON.stringify(ci));
`;

// GitHub as a push to next starts it: one run of the pushed commit, in progress, and a count of the runs still going when the push came
const HOOK = `import { read, write } from './state.mjs';
let input = '';
for await (const chunk of process.stdin) input += chunk;
const ci = read();
for (const line of input.split('\\n').filter(Boolean)) {
  const [, sha, ref] = line.split(' ');
  if (ref !== 'refs/heads/next') continue;
  const going = ci.runs.filter((r) => r.status !== 'completed').length;
  ci.pushes.push({ sha, going });
  ci.runs.unshift({ databaseId: ci.runs.length + 1, name: 'ci', workflowName: 'CI', headSha: sha, status: 'in_progress', conclusion: '', url: 'https://github.com/o/r/actions/runs/' + (ci.runs.length + 1) });
}
write(ci);
`;

const GH = `import { read } from './state.mjs';
const args = process.argv.slice(2);
const ci = read();
const at = (flag) => args[args.indexOf(flag) + 1];
if (ci.fail) {
  process.stderr.write(ci.fail + '\\n');
  process.exit(1);
}
if (args[0] === 'run' && args[1] === 'list') {
  const runs = args.includes('--commit') ? ci.runs.filter((r) => r.headSha === at('--commit')) : ci.runs;
  process.stdout.write(JSON.stringify(runs));
} else if (args[0] === 'run' && args[1] === 'view' && args.includes('--json')) process.stdout.write(JSON.stringify({ jobs: ci.jobs[args[2]] ?? [] }));
else if (args[0] === 'run' && args[1] === 'view' && args.includes('--log-failed')) process.stdout.write(ci.logs[args[2]] ?? '');
else process.exit(1);
`;

function fakeGitHub(e) {
  const bin = path.join(e.base, 'fake-bin');
  fs.mkdirSync(bin, { recursive: true });
  fs.writeFileSync(path.join(bin, 'state.mjs'), STATE);
  fs.writeFileSync(path.join(bin, 'ci.json'), JSON.stringify({ runs: [], pushes: [], jobs: {}, logs: {} }));
  fs.writeFileSync(path.join(bin, 'hook.mjs'), HOOK);
  const gh = path.join(bin, 'gh.mjs');
  fs.writeFileSync(gh, GH);
  if (process.platform === 'win32') fs.writeFileSync(path.join(bin, 'gh.cmd'), `@node "${gh}" %*\r\n`);
  else fs.writeFileSync(path.join(bin, 'gh'), `#!/bin/sh\nexec node "${gh}" "$@"\n`, { mode: 0o755 });
  const bare = path.join(e.base, 'remote.git');
  git(e.base, 'init', '-q', '--bare', bare);
  fs.writeFileSync(path.join(bare, 'hooks', 'post-receive'), `#!/bin/sh\nexec node "${path.join(bin, 'hook.mjs').replaceAll('\\', '/')}"\n`, { mode: 0o755 });
  git(e.dir, 'remote', 'add', 'origin', bare);
  const read = () => JSON.parse(fs.readFileSync(path.join(bin, 'ci.json'), 'utf8'));
  const write = (ci) => fs.writeFileSync(path.join(bin, 'ci.json'), JSON.stringify(ci));
  return {
    env: { PATH: [bin, e.env().PATH].join(path.delimiter) },
    next: () => {
      try {
        return git(bare, 'rev-parse', '--verify', '-q', 'refs/heads/next');
      } catch {
        return null;
      }
    },
    pushes: () => read().pushes,
    fail(said) {
      write({ ...read(), fail: said });
    },
    runs(list) {
      write({ ...read(), runs: list });
    },
    again(sha) {
      const ci = read();
      Object.assign(ci.runs.find((r) => r.headSha === sha), { status: 'in_progress', conclusion: '' });
      write(ci);
    },
    end(sha, conclusion, { jobs = [], log = '' } = {}) {
      const ci = read();
      const run = ci.runs.find((r) => r.headSha === sha);
      Object.assign(run, { status: 'completed', conclusion });
      ci.jobs[run.databaseId] = jobs;
      ci.logs[run.databaseId] = log;
      write(ci);
    },
  };
}

async function land(e, title, env) {
  e.ok(['add', '--tag', 'feature:work', title, '--c', 'it works', '--area', 'a', '--words', 'w']);
  assert.match(e.ok(['_engine', '--once'], { env }), /dispatched/);
  await settle(e);
  return e.ok(['_engine', '--once'], { env });
}

const tip = (e) => git(e.dir, 'rev-parse', 'HEAD');

function libCtx(e) {
  const ctx = new Ctx({ args: parseArgs([]), cwd: e.dir, env: e.env(), stdin: () => '', command: 'test' });
  ctx.root = e.dir;
  return ctx;
}

// who holds the card now, and the waits that name it while nobody holds it
function holderOf(e, no) {
  const ctx = libCtx(e);
  const now = clockMs();
  const card = [...ctx.board().cards.values()].find((c) => String(c.no) === String(no));
  return { ...holderLine(ctx, card, now), waits: unheldWaits(ctx, now).filter((w) => waitIds(w).includes(card.id)) };
}

// a card whose one criterion is a green run of the whole suite, landed and waiting for it
async function landWhole(e, title, env) {
  const no = e.ok(['add', '--tag', 'feature:work', title, '--c', '[run:full] the whole suite is green', '--area', 'a', '--words', 'w']).match(/^(\d+)/m)[1];
  assert.match(e.ok(['_engine', '--once'], { env }), /dispatched/);
  await settle(e);
  e.ok(['_engine', '--once'], { env });
  return no;
}

// the first round pushes the target's tip as it stands; its run ends green before the work starts
function started(e, gh) {
  e.ok(['set', 'push.branch', 'next', '--words', 'push it on next']);
  e.ok(['set', 'push.ci', 'node "{templates}/GitHub CI.mjs"', '--words', 'the CI of a push is read from GitHub']);
  assert.match(e.ok(['_engine', '--once'], { env: gh.env }), /pushed to origin\/next/);
  gh.end(tip(e), 'success');
}

test('push groups: landings made while a CI run of next is unfinished go in one push once it ends, at the tip that holds them all, and no push comes while a run goes', withEnv({}, async (e) => {
  setup(e);
  beforeTracing(e);
  const gh = fakeGitHub(e);
  e.ok(['set', 'push.branch', 'next', '--words', 'push it on next']);
  e.ok(['set', 'push.ci', 'node "{templates}/GitHub CI.mjs"', '--words', 'the CI of a push is read from GitHub']);
  assert.match(e.ok(['_engine', '--once'], { env: gh.env }), /pushed to origin\/next/);
  const base = tip(e);
  assert.equal(gh.next(), base);

  const said = [];
  for (const title of ['make one', 'make two', 'make three']) said.push(await land(e, title, gh.env));
  assert.equal(of(e, 'batch.land').length, 3, 'the landings do not wait for the run');
  assert.notEqual(tip(e), base);
  assert.equal(gh.next(), base, 'nothing is pushed while the run of the earlier push goes');
  assert.match(said[0], new RegExp(`waits for the CI run of ${base.slice(0, 7)} on origin/next to end`));
  assert.doesNotMatch(e.ok(['_engine', '--once'], { env: gh.env }), /pushed/);

  gh.end(base, 'success');
  const out = e.ok(['_engine', '--once'], { env: gh.env });
  assert.match(out, new RegExp(`at ${tip(e).slice(0, 7)} pushed to origin/next`));
  assert.equal(gh.next(), tip(e), 'the push holds all three landings');
  assert.deepEqual(gh.pushes().map((p) => p.sha), [base, tip(e)], 'one push for the three');
  assert.deepEqual(gh.pushes().map((p) => p.going), [0, 0], 'no push came while a run of next went');
  assert.equal(of(e, 'push').filter((p) => p.state === 'pushed').length, 2);
}));

test('push groups: a card waiting for a green run of full is held by the push that carries its landing while the CI run of next goes, then by that run, and no lead is called for it', withEnv({}, async (e) => {
  setup(e);
  beforeTracing(e);
  const gh = fakeGitHub(e);
  e.ok(['set', 'push.branch', 'next', '--words', 'push it on next']);
  e.ok(['set', 'push.ci', 'node "{templates}/GitHub CI.mjs"', '--words', 'the CI of a push is read from GitHub']);
  e.ok(['set', 'checks.full.cmd', 'node -e 0', '--words', 'the whole suite']);
  e.ok(['set', 'checks.full.ci', 'true', '--words', 'this check reads the CI result of the push']);
  assert.match(e.ok(['_engine', '--once'], { env: gh.env }), /pushed to origin\/next/);
  const base = tip(e);
  const no = await landWhole(e, 'make one', gh.env);
  const landed = tip(e);
  assert.equal(gh.next(), base, 'the landing waits for the run of the push before it');

  let h = holderOf(e, no);
  assert.equal(h.held, true, h.text);
  assert.equal(h.text, `the push of main at ${landed.slice(0, 7)} to origin/next, which carries its landing, waits for the CI run of ${base.slice(0, 7)}`);
  assert.deepEqual(h.waits, [], 'no lead is called for a card a run holds');

  gh.end(base, 'success');
  assert.match(e.ok(['_engine', '--once'], { env: gh.env }), new RegExp(`at ${landed.slice(0, 7)} pushed to origin/next`));
  h = holderOf(e, no);
  assert.equal(h.held, true, h.text);
  assert.equal(h.text, `the CI run of ${landed.slice(0, 7)} on origin/next, which carries its landing`);
  assert.deepEqual(h.waits, [], 'no lead is called for a card a run holds');
}));

test('push groups: a card waiting for a green run of full is held by the run the engine makes once the CI run that carried its landing has ended green, and that run closes it', withEnv({}, async (e) => {
  setup(e);
  beforeTracing(e);
  const gh = fakeGitHub(e);
  e.ok(['set', 'push.branch', 'next', '--words', 'push it on next']);
  e.ok(['set', 'push.ci', 'node "{templates}/GitHub CI.mjs"', '--words', 'the CI of a push is read from GitHub']);
  e.ok(['set', 'checks.full.cmd', 'node -e 0', '--words', 'the whole suite']);
  e.ok(['set', 'checks.full.ci', 'true', '--words', 'this check reads the CI result of the push']);
  assert.match(e.ok(['_engine', '--once'], { env: gh.env }), /pushed to origin\/next/);
  gh.end(tip(e), 'success');
  const no = await landWhole(e, 'make one', gh.env);
  const landed = tip(e);
  assert.equal(gh.next(), landed, 'the landing is pushed once the run before it has ended');
  gh.end(landed, 'success');
  e.ok(['_engine', '--once'], { env: gh.env });

  const h = holderOf(e, no);
  assert.equal(h.held, true, h.text);
  assert.equal(h.text, `the run of full that reads the CI result of ${landed.slice(0, 7)}, which the engine makes next`);
  assert.deepEqual(h.waits, [], 'no lead is called for a card the engine holds');
  assert.match(e.ok(['_engine', '--once'], { env: gh.env }), new RegExp(`check full at ${landed.slice(0, 7)}, after its CI run ended green: green \\(R\\d+\\)`));
  assert.equal(e.json(['show', no]).column, 'done', 'that run closes the card');
}));

test('push groups: a card waiting for a green run of full stays held by the CI run of next after one read of GitHub failed during it, and no lead is called for it', withEnv({}, async (e) => {
  setup(e);
  beforeTracing(e);
  const gh = fakeGitHub(e);
  e.ok(['set', 'push.branch', 'next', '--words', 'push it on next']);
  e.ok(['set', 'push.ci', 'node "{templates}/GitHub CI.mjs"', '--words', 'the CI of a push is read from GitHub']);
  e.ok(['set', 'checks.full.cmd', 'node -e 0', '--words', 'the whole suite']);
  e.ok(['set', 'checks.full.ci', 'true', '--words', 'this check reads the CI result of the push']);
  assert.match(e.ok(['_engine', '--once'], { env: gh.env }), /pushed to origin\/next/);
  const base = tip(e);
  const no = await landWhole(e, 'make one', gh.env);
  gh.end(base, 'success');
  assert.match(e.ok(['_engine', '--once'], { env: gh.env }), new RegExp(`at ${tip(e).slice(0, 7)} pushed to origin/next`));
  const landed = tip(e);

  gh.fail('HTTP 403: API rate limit exceeded');
  e.ok(['_engine', '--once'], { env: gh.env });
  gh.fail(null);
  e.ok(['_engine', '--once'], { env: gh.env });
  const h = holderOf(e, no);
  assert.equal(h.held, true, h.text);
  assert.equal(h.text, `the CI run of ${landed.slice(0, 7)} on origin/next, which carries its landing`);
  assert.deepEqual(h.waits, [], 'no lead is called for a card a run holds');
}));

test('push groups: a card waiting for a green run of full is held again by the CI run of next once a cancelled run of it is started again, and nobody holds it between the two', withEnv({}, async (e) => {
  setup(e);
  beforeTracing(e);
  const gh = fakeGitHub(e);
  e.ok(['set', 'push.branch', 'next', '--words', 'push it on next']);
  e.ok(['set', 'push.ci', 'node "{templates}/GitHub CI.mjs"', '--words', 'the CI of a push is read from GitHub']);
  e.ok(['set', 'checks.full.cmd', 'node -e 0', '--words', 'the whole suite']);
  e.ok(['set', 'checks.full.ci', 'true', '--words', 'this check reads the CI result of the push']);
  assert.match(e.ok(['_engine', '--once'], { env: gh.env }), /pushed to origin\/next/);
  const base = tip(e);
  const no = await landWhole(e, 'make one', gh.env);
  gh.end(base, 'success');
  assert.match(e.ok(['_engine', '--once'], { env: gh.env }), new RegExp(`at ${tip(e).slice(0, 7)} pushed to origin/next`));
  const landed = tip(e);

  gh.end(landed, 'cancelled');
  assert.match(e.ok(['_engine', '--once'], { env: gh.env }), new RegExp(`CI of ${landed.slice(0, 7)} on origin/next ended without a result: cancelled`));
  let h = holderOf(e, no);
  assert.equal(h.held, false, h.text);

  gh.again(landed);
  assert.match(e.ok(['_engine', '--once'], { env: gh.env }), new RegExp(`CI of ${landed.slice(0, 7)} on origin/next runs again`));
  h = holderOf(e, no);
  assert.equal(h.held, true, h.text);
  assert.equal(h.text, `the CI run of ${landed.slice(0, 7)} on origin/next, which carries its landing`);
  assert.deepEqual(h.waits, [], 'no lead is called for a card a run holds');
  assert.match(e.ok(['health']), /CI running again/);
  assert.doesNotMatch(e.ok(['_engine', '--once'], { env: gh.env }), /CI of/, 'said once');
  assert.equal(of(e, 'ci').filter((c) => c.commit === landed).map((c) => c.state).join(), 'ended,going');

  gh.end(landed, 'cancelled');
  assert.match(e.ok(['_engine', '--once'], { env: gh.env }), /ended without a result: cancelled/);
  assert.equal(holderOf(e, no).held, false);
  gh.again(landed);
  e.ok(['_engine', '--once'], { env: gh.env });
  gh.end(landed, 'success');
  assert.match(e.ok(['_engine', '--once'], { env: gh.env }), /is green/);
  assert.equal(holderOf(e, no).text, `the run of full that reads the CI result of ${landed.slice(0, 7)}, which the engine makes next`);
  e.ok(['_engine', '--once'], { env: gh.env });
  assert.equal(e.json(['show', no]).column, 'done', 'that run closes the card');
}));

test('push groups: a check that cannot run on this machine holds nothing: a card waiting for a green run of full is nobody\'s, and a lead is called for it', withEnv({}, async (e) => {
  setup(e);
  beforeTracing(e);
  const gh = fakeGitHub(e);
  e.ok(['set', 'push.branch', 'next', '--words', 'push it on next']);
  e.ok(['set', 'push.ci', 'node -e "process.exit(127)"', '--words', 'the CI of a push is read where a program can run']);
  e.ok(['set', 'checks.full.cmd', 'node -e 0', '--words', 'the whole suite']);
  e.ok(['set', 'checks.full.ci', 'true', '--words', 'this check reads the CI result of the push']);
  assert.match(e.ok(['_engine', '--once'], { env: gh.env }), /pushed to origin\/next/);
  const no = await landWhole(e, 'make one', gh.env);
  assert.equal(gh.next(), tip(e), 'nothing waits for a check that cannot run here');
  e.ok(['_engine', '--once'], { env: gh.env });
  assert.match(e.ok(['health']), /CI not followed/);
  const h = holderOf(e, no);
  assert.equal(h.held, false, h.text);
  assert.equal(h.waits.length, 1, 'a lead is called for it, as before');
}));

test('push groups: a card held by a run whose read failed is nobody\'s once that run ends without a reason', withEnv({}, async (e) => {
  setup(e);
  beforeTracing(e);
  const gh = fakeGitHub(e);
  e.ok(['set', 'push.branch', 'next', '--words', 'push it on next']);
  e.ok(['set', 'push.ci', 'node "{templates}/GitHub CI.mjs"', '--words', 'the CI of a push is read from GitHub']);
  e.ok(['set', 'checks.full.cmd', 'node -e 0', '--words', 'the whole suite']);
  e.ok(['set', 'checks.full.ci', 'true', '--words', 'this check reads the CI result of the push']);
  assert.match(e.ok(['_engine', '--once'], { env: gh.env }), /pushed to origin\/next/);
  const base = tip(e);
  const no = await landWhole(e, 'make one', gh.env);
  gh.end(base, 'success');
  assert.match(e.ok(['_engine', '--once'], { env: gh.env }), new RegExp(`at ${tip(e).slice(0, 7)} pushed to origin/next`));

  gh.fail('HTTP 403: API rate limit exceeded');
  e.ok(['_engine', '--once'], { env: gh.env });
  assert.equal(holderOf(e, no).held, true, 'held while the read fails');
  gh.fail(null);
  gh.runs([]);
  e.ok(['_engine', '--once'], { env: gh.env });
  const h = holderOf(e, no);
  assert.equal(h.held, false, h.text);
  assert.equal(h.waits.length, 1, 'a lead is called for it, as before');
}));

test('push groups: while gh cannot answer, health says the tip is held back from the branch, since when and how many landings wait, until the push comes', withEnv({}, async (e) => {
  setup(e);
  beforeTracing(e);
  const gh = fakeGitHub(e);
  e.ok(['set', 'push.branch', 'next', '--words', 'push it on next']);
  e.ok(['set', 'push.ci', 'node "{templates}/GitHub CI.mjs"', '--words', 'the CI of a push is read from GitHub']);
  assert.match(e.ok(['_engine', '--once'], { env: gh.env }), /pushed to origin\/next/);
  const base = tip(e);
  assert.doesNotMatch(e.ok(['health']), /held back/, 'nothing is held while no landing waits');

  gh.fail('HTTP 502: Bad Gateway (https://api.github.com/graphql)');
  const said = [];
  for (const title of ['make one', 'make two']) said.push(await land(e, title, gh.env));
  assert.equal(of(e, 'batch.land').length, 2);
  assert.equal(gh.next(), base, 'nothing is pushed while GitHub does not answer');
  assert.match(said[0], new RegExp(`held back from origin/next: the CI cannot say whether the run of ${base.slice(0, 7)} ended \\(gh run list ended with an error: HTTP 502`));
  const held = of(e, 'push.held');
  assert.equal(held.length, 1, 'the hold is recorded once while its reason stays the same');
  const health = e.ok(['health']);
  assert.match(health, new RegExp(`push after landing: ${base.slice(0, 7)} pushed to origin/next .*· the tip is held back from origin/next since ${held[0].at.replace(/[.]/g, '\\.')}, 2 landings wait: the CI does not answer whether the run of ${base.slice(0, 7)} ended \\(gh run list ended with an error: HTTP 502: Bad Gateway`));
  assert.equal(e.json(['health']).push.level, 'warn');

  gh.fail(null);
  gh.end(base, 'success');
  assert.match(e.ok(['_engine', '--once'], { env: gh.env }), new RegExp(`at ${tip(e).slice(0, 7)} pushed to origin/next`));
  assert.doesNotMatch(e.ok(['health']), /held back/, 'the push ends the hold');
}));

const WORKER = `${HEAD}fs.mkdirSync('lib', { recursive: true });
fs.writeFileSync('lib/work-' + label + '.mjs', 'export const done = true;\\n');
git('add', '-A');
git('commit', '-q', '-m', 'work ' + label);
m('report', label, '--done', 'all');
`;

test('push groups: a red run files a card that lists the landings of its group and names the one whose changed files the failing tests reach', withEnv({}, async (e) => {
  setup(e, { worker: WORKER });
  beforeTracing(e);
  fs.mkdirSync(path.join(e.dir, 'tests'));
  fs.writeFileSync(path.join(e.dir, 'tests', 'work.test.mjs'), "import { done } from '../lib/work-B3.mjs';\n");
  fs.writeFileSync(path.join(e.dir, 'tests', 'other.test.mjs'), "import fs from 'node:fs';\n");
  git(e.dir, 'add', 'tests');
  git(e.dir, 'commit', '-q', '-m', 'the tests');
  const gh = fakeGitHub(e);
  started(e, gh);
  await land(e, 'make one', gh.env);
  const one = tip(e);
  assert.equal(gh.next(), one);
  await land(e, 'make two', gh.env);
  await land(e, 'make three', gh.env);
  assert.equal(gh.next(), one);
  const log = [
    'test (windows-latest)\tRun tests\t2026-12-09T10:00:00.1234567Z ✖ failing tests:',
    'test (windows-latest)\tRun tests\t2026-12-09T10:00:00.1234567Z test at D:\\a\\r\\r\\tests\\work.test.mjs:1:1',
    'test (windows-latest)\tRun tests\t2026-12-09T10:00:00.1234567Z ✖ work is done (1.2ms)',
  ].join('\n');
  const jobs = [{ name: 'test (windows-latest)', conclusion: 'failure', steps: [{ name: 'Run tests', conclusion: 'failure' }] }];
  gh.end(one, 'failure', { jobs, log });
  e.ok(['_engine', '--once'], { env: gh.env });
  const group = tip(e);
  assert.equal(gh.next(), group);

  gh.end(group, 'failure', { jobs, log });
  const out = e.ok(['_engine', '--once'], { env: gh.env });
  const no = out.match(new RegExp(`CI of ${group.slice(0, 7)} on origin/next is red: filed card (\\d+)`))?.[1];
  assert.ok(no, out);
  const card = e.json(['show', no]);
  assert.match(card.why, /the landings this push carried: B2 \(card 2\), B3 \(card 3\)/);
  assert.doesNotMatch(card.why, /B1 \(card 1\)/, 'the landing of the earlier push is not in the group');
  assert.match(card.why, /the failing tests reach what B3 \(card 3\) changed: lib\/work-B3\.mjs/);
  assert.match(e.ok(['show', no]), /^caused by: 3$/m);
}));

test('push groups: when the failing tests reach what no single landing of the group changed, the card lists the group and names none', withEnv({}, async (e) => {
  setup(e, { worker: WORKER });
  beforeTracing(e);
  const gh = fakeGitHub(e);
  started(e, gh);
  await land(e, 'make one', gh.env);
  const one = tip(e);
  assert.equal(gh.next(), one);
  await land(e, 'make two', gh.env);
  await land(e, 'make three', gh.env);
  const log = "not ok 1 - it holds\n  location: '/home/runner/work/r/r/elsewhere.test.mjs:1:1'\n";
  const jobs = [{ name: 'test (ubuntu-latest)', conclusion: 'failure', steps: [{ name: 'Run tests', conclusion: 'failure' }] }];
  gh.end(one, 'failure', { jobs, log });
  e.ok(['_engine', '--once'], { env: gh.env });
  const group = tip(e);
  gh.end(group, 'failure', { jobs, log });
  const no = e.ok(['_engine', '--once'], { env: gh.env }).match(/is red: filed card (\d+)/)?.[1];
  assert.ok(no);
  const card = e.json(['show', no]);
  assert.match(card.why, /the landings this push carried: B2 \(card 2\), B3 \(card 3\)/);
  assert.doesNotMatch(card.why, /the failing tests reach/);
}));

// a card waiting for a full run, landed with two more landings behind it in one push, whose run goes
async function carriedLanding(e, gh) {
  e.ok(['set', 'push.branch', 'next', '--words', 'push it on next']);
  e.ok(['set', 'push.ci', 'node "{templates}/GitHub CI.mjs"', '--words', 'the CI of a push is read from GitHub']);
  e.ok(['set', 'checks.full.cmd', 'node -e 0', '--words', 'the whole suite']);
  e.ok(['set', 'checks.full.ci', 'true', '--words', 'this check reads the CI result of the push']);
  assert.match(e.ok(['_engine', '--once'], { env: gh.env }), /pushed to origin\/next/);
  const base = tip(e);
  const no = await landWhole(e, 'make one', gh.env);
  await land(e, 'make two', gh.env);
  await land(e, 'make three', gh.env);
  assert.equal(gh.next(), base);
  gh.end(base, 'success');
  assert.match(e.ok(['_engine', '--once'], { env: gh.env }), new RegExp(`at ${tip(e).slice(0, 7)} pushed to origin/next`));
  return { no, carried: tip(e) };
}

// the call the engine raises on a wait past its limit, with the decision the lead records on it
function callOn(e, no, lead = 1) {
  const ctx = libCtx(e);
  const card = [...ctx.board().cards.values()].find((c) => String(c.no) === String(no));
  ctx.append([{ do: 'lead.open', no: lead, situation: 'wait', ref: card.id, key: `unheld:${card.id}`, cards: [card.id] }]);
  return e.ok(['decide', 'the run that goes brings it', '--scope', `card:${no}`, '--by', 'lead']).match(/\bD\d+/)[0];
}

test('push groups: a card waiting for a green run of full is held by the CI run of next over a later commit that carries its landing, and a lead call on it closes with the decision it recorded', withEnv({}, async (e) => {
  setup(e);
  beforeTracing(e);
  const gh = fakeGitHub(e);
  const { no, carried } = await carriedLanding(e, gh);
  const h = holderOf(e, no);
  assert.equal(h.held, true, h.text);
  assert.equal(h.text, `the CI run of ${carried.slice(0, 7)} on origin/next, which carries its landing`);
  const decided = callOn(e, no);
  assert.match(e.ok(['lead', 'L1', '--made', decided, '--note', 'the run brings it']), /^L1 closed: made/m);
}));

test('push groups: a card waiting for a full run is held again by the CI run of next once that commit runs again after a red result, and a lead call on it closes with the decision it recorded', withEnv({}, async (e) => {
  setup(e);
  beforeTracing(e);
  const gh = fakeGitHub(e);
  const { no, carried } = await carriedLanding(e, gh);
  e.ok(['set', 'checks.full.cmd', 'node -e "process.exit(1)"', '--words', 'the whole suite']);
  gh.end(carried, 'failure', { jobs: [{ name: 'test (ubuntu-latest)', conclusion: 'failure', steps: [{ name: 'Run tests', conclusion: 'failure' }] }], log: "not ok 1 - it holds\n  location: '/home/runner/work/r/r/elsewhere.test.mjs:1:1'\n" });
  assert.match(e.ok(['_engine', '--once'], { env: gh.env }), /is red: no new card, as 1 test failed here for the first time/);
  gh.again(carried);
  assert.match(e.ok(['_engine', '--once'], { env: gh.env }), new RegExp(`CI of ${carried.slice(0, 7)} on origin/next runs again`));
  const h = holderOf(e, no);
  assert.equal(h.held, true, h.text);
  assert.equal(h.text, `the CI run of ${carried.slice(0, 7)} on origin/next, which carries its landing`);
  const decided = callOn(e, no);
  assert.match(e.ok(['lead', 'L1', '--made', decided, '--note', 'the run brings it']), /^L1 closed: made/m);
}));

test('push groups: once the CI run of next over the commit that carries a card\'s landing has ended green, a lead call on the card closes with the decision it recorded', withEnv({}, async (e) => {
  setup(e);
  beforeTracing(e);
  const gh = fakeGitHub(e);
  const { no, carried } = await carriedLanding(e, gh);
  gh.end(carried, 'success');
  assert.match(e.ok(['_engine', '--once'], { env: gh.env }), new RegExp(`${carried.slice(0, 7)} on origin/next is green`));
  assert.equal(holderOf(e, no).text, `the run of full that reads the CI result of ${carried.slice(0, 7)}, which the engine makes next`);
  const decided = callOn(e, no);
  assert.match(e.ok(['lead', 'L1', '--made', decided, '--note', 'the run brings it']), /^L1 closed: made/m);
  assert.match(e.ok(['_engine', '--once'], { env: gh.env }), new RegExp(`check full at ${carried.slice(0, 7)}, after its CI run ended green: green`));
  assert.equal(e.json(['show', no]).column, 'done', 'that run closes the card');
}));

test('push groups: once the CI run of next over the commit that carries a card\'s landing has ended red, a lead call on the card closes with the decision it recorded', withEnv({}, async (e) => {
  setup(e);
  beforeTracing(e);
  const gh = fakeGitHub(e);
  const { no, carried } = await carriedLanding(e, gh);
  e.ok(['set', 'checks.full.cmd', 'node -e "process.exit(1)"', '--words', 'the whole suite']);
  gh.end(carried, 'failure', { jobs: [{ name: 'test (ubuntu-latest)', conclusion: 'failure', steps: [{ name: 'Run tests', conclusion: 'failure' }] }], log: "not ok 1 - it holds\n  location: '/home/runner/work/r/r/elsewhere.test.mjs:1:1'\n" });
  assert.match(e.ok(['_engine', '--once'], { env: gh.env }), /is red: no new card, as 1 test failed here for the first time/);
  assert.match(e.ok(['_engine', '--once'], { env: gh.env }), new RegExp(`check full at ${carried.slice(0, 7)}, after its CI run ended red: red`));
  assert.equal(holderOf(e, no).held, false, holderOf(e, no).text);
  const decided = callOn(e, no);
  assert.match(e.ok(['lead', 'L1', '--made', decided, '--note', 'the run brings it']), /^L1 closed: made/m);
}));

test('push groups: on a board whose full check runs only on GitHub, no try-line tells anyone to run full, while the run goes, after it ended without a result, and after it ended green', withEnv({}, async (e) => {
  setup(e);
  beforeTracing(e);
  const gh = fakeGitHub(e);
  const { no, carried } = await carriedLanding(e, gh);
  const quiet = (out) => assert.doesNotMatch(out, /run full\b/);
  quiet(e.ok(['health', 'waits']));
  quiet(e.ok(['next']));
  gh.end(carried, 'cancelled');
  assert.match(e.ok(['_engine', '--once'], { env: gh.env }), /ended without a result: cancelled/);
  quiet(e.ok(['health', 'waits']));
  const waiting = callOn(e, no, 1);
  const refused = e.run(['lead', 'L1', '--made', waiting, '--note', 'the run brings it']);
  assert.equal(refused.code, 1);
  assert.match(refused.all, /cannot close yet: card \d+ \(checking\) waits for a green run of full on main and nobody brings it/);
  quiet(refused.all);
  gh.again(carried);
  e.ok(['_engine', '--once'], { env: gh.env });
  quiet(e.ok(['next']));
  gh.end(carried, 'success');
  e.ok(['_engine', '--once'], { env: gh.env });
  quiet(e.ok(['health', 'waits']));
  quiet(e.ok(['next']));
  quiet(e.ok(['show', no]));
  const closing = callOn(e, no, 2);
  quiet(e.ok(['lead', 'L2', '--made', closing, '--note', 'the run brings it']));
}));

test('A card whose proof waits for a full run counts a CI run on the push branch over a commit that contains its landing, in progress or done, as the run that brings it, and a lead call on it closes with the decision it recorded', withEnv({}, async (e) => {
  setup(e);
  beforeTracing(e);
  const gh = fakeGitHub(e);
  e.ok(['set', 'push.branch', 'next', '--words', 'push it on next']);
  e.ok(['set', 'push.ci', 'node "{templates}/GitHub CI.mjs"', '--words', 'the CI of a push is read from GitHub']);
  e.ok(['set', 'checks.full.cmd', 'node -e 0', '--words', 'the whole suite']);
  e.ok(['set', 'checks.full.ci', 'true', '--words', 'this check reads the CI result of the push']);
  assert.match(e.ok(['_engine', '--once'], { env: gh.env }), /pushed to origin\/next/);
  const base = tip(e);
  const no = await landWhole(e, 'make one', gh.env);
  gh.end(base, 'success');
  assert.match(e.ok(['_engine', '--once'], { env: gh.env }), new RegExp(`at ${tip(e).slice(0, 7)} pushed to origin/next`));
  const landed = tip(e);
  e.ok(['set', 'checks.full.cmd', 'node -e "process.exit(1)"', '--words', 'the whole suite']);
  gh.end(landed, 'failure');
  assert.match(e.ok(['_engine', '--once'], { env: gh.env }), /is red: filed card/);
  gh.again(landed);
  e.ok(['_engine', '--once'], { env: gh.env });
  assert.equal(holderOf(e, no).held, true, holderOf(e, no).text);

  const callOn = (ctx) => {
    const card = [...ctx.board().cards.values()].find((c) => String(c.no) === String(no));
    return openLead(ctx, 'wait', card.id, { key: `unheld:${card.id}`, cards: [card.id] });
  };
  const inProgress = callOn(libCtx(e));
  e.ok(['decide', 'the card waits for the full run that goes on next', '--scope', 'lead']);
  assert.match(e.ok(['lead', `L${inProgress.no}`, '--made', 'D1', '--note', 'the run going on next brings it']), new RegExp(`^L${inProgress.no} closed: made D1`, 'm'));

  e.ok(['set', 'checks.full.cmd', 'node -e 0', '--words', 'the whole suite']);
  gh.end(landed, 'success');
  assert.match(e.ok(['_engine', '--once'], { env: gh.env }), /is green/);
  assert.equal(holderOf(e, no).text, `the run of full that reads the CI result of ${landed.slice(0, 7)}, which the engine makes next`);
  const done = callOn(libCtx(e));
  e.ok(['decide', 'the run that went green on next brings the full run', '--scope', 'lead']);
  assert.match(e.ok(['lead', `L${done.no}`, '--made', 'D2', '--note', 'the green run brings it']), new RegExp(`^L${done.no} closed: made D2`, 'm'));
}));
