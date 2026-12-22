import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, git, commitFile, SCRIPT, TOOL, PATIENCE, cloneRepo, parts, stubDocker } from './helpers.mjs';
import { pidAlive } from '../lib/util.mjs';
import { fold } from '../lib/state.mjs';
import { visitWhy, visitPeriod } from '../lib/care.mjs';
import { engineCtx } from '../lib/engine.mjs';
import { watchEvents } from '../lib/watch.mjs';

const S = JSON.stringify(SCRIPT);
const wtOf = (out) => out.match(/^B\d+ open: .* · (.+)$/m)[1];
const of = (e, kind) => e.events().filter((x) => x.do === kind);

const VISITOR = `import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
const m = (...a) => { const r = spawnSync(process.execPath, [${S}, ...a], { encoding: 'utf8' }); process.stdout.write(r.stdout + r.stderr); return r; };
const prompt = process.argv[2];
const label = prompt.match(/ visit (B\\d+)/)[1];
const root = process.env.MINIONS_ROOT;
const out = path.join(root, '..');
fs.writeFileSync(path.join(out, 'prompt-' + label + '.txt'), prompt);
const brief = m('visit', label).stdout;
fs.appendFileSync(path.join(out, 'briefs-' + label + '.txt'), brief + '\\n=====\\n');
if (/not open yet/.test(brief)) m('pr', label, 'https://forge.example/pull/1');
const plan = JSON.parse(fs.readFileSync(path.join(out, 'plan.json'), 'utf8'));
m('pr', label, '--seen', ...plan);
`;

function prBoard(e, init = []) {
  const check = script(e, 'check.mjs', "import fs from 'node:fs';\nprocess.exit(fs.existsSync('broken.txt') ? 1 : 0);\n");
  const origin = path.join(e.base, 'origin.git');
  git(e.base, 'clone', '-q', '--bare', e.dir, origin);
  git(e.dir, 'remote', 'add', 'origin', origin);
  git(e.dir, 'fetch', '-q', 'origin');
  e.ok(['init', 'the goal', '--words', 'go', '--local', '--check', `fast=${check}`, ...init]);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['set', 'deliver', 'pr', '--words', 'the collective branch comes after the pull requests']);
  const forge = path.join(e.base, 'forge');
  cloneRepo(origin, forge);
  git(forge, 'config', 'user.name', 'Forge');
  git(forge, 'config', 'user.email', 'forge@example.com');
  git(forge, 'config', 'commit.gpgsign', 'false');
  return { origin, forge };
}

function forgeMerges(e, forge, branch) {
  git(forge, 'fetch', '-q', 'origin');
  git(forge, 'checkout', '-q', '-B', 'main', 'origin/main');
  git(forge, 'fetch', '-q', e.dir, `refs/heads/${branch}`);
  git(forge, 'merge', '--no-ff', '-q', '-m', 'Merge pull request', 'FETCH_HEAD');
  git(forge, 'push', '-q', 'origin', 'main');
}

function work(e, no, files) {
  const out = e.ok(['dispatch', String(no)]);
  const wt = wtOf(out);
  for (const [f, t] of files) commitFile(wt, f, t, `${no}: ${f}`);
  return { wt, branch: git(wt, 'branch', '--show-current') };
}

function plan(e, args) {
  fs.writeFileSync(path.join(e.base, 'plan.json'), JSON.stringify(args));
}

async function settle(e, ms = PATIENCE) {
  const end = Date.now() + ms;
  for (;;) {
    const alive = of(e, 'agent.start').filter((a) => !fs.existsSync(path.join(e.dir, '.minions', 'local', 'agents', `A${a.no}.result.json`)) && !of(e, 'agent.end').some((x) => x.agent === a.id) && pidAlive(a.pid));
    if (!alive.length) return;
    if (Date.now() > end) throw new Error(`agents still running: ${alive.map((a) => `A${a.no}`).join(' ')}`);
    await new Promise((r) => setTimeout(r, 100));
  }
}

const tick = (e) => e.ok(['_engine', '--once']);

test('a batch that waits for its pull request frees its worker slot and counts against pr.open, which the owner need not set', withEnv({}, (e) => {
  prBoard(e);
  e.ok(['set', 'wip', '1']);
  for (const [t, a] of [['a page', 'pages'], ['a style', 'styles'], ['a menu', 'menus']]) e.ok(['add', '--tag', 'feature:work', t, '--c', '[run] green', '--area', a, '--words', 'w']);
  const b1 = work(e, 1, [['page.txt', 'the page\n']]);
  assert.deepEqual(e.json(['next']).moves.filter((m) => / dispatch /.test(m.cmd)), [], 'B1 at work holds the one slot');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: b1.wt });
  assert.ok(e.json(['next']).moves.some((m) => /dispatch 2$/.test(m.cmd)), 'green, B1 gives up its slot');
  e.ok(['set', 'pr.open', '1']);
  assert.ok(!e.json(['next']).moves.some((m) => / dispatch /.test(m.cmd)), 'one pull request waits and pr.open is 1');
  assert.match(e.ok(['next']), /cards 2 3 stay in Ready: 1 pull request waits to be merged \(B1\) and pr\.open is 1: nothing new starts until one lands/);
  e.ok(['set', 'pr.open', '2']);
  assert.doesNotMatch(e.ok(['next']), /pr\.open is/);
  assert.equal(of(e, 'config').find((x) => x.key === 'pr.open').by, 'lead', 'pr.open needs no words');
  assert.notEqual(e.run(['set', 'merge.by', 'worker']).code, 0, 'merge.by is the owner\'s');
  assert.notEqual(e.run(['set', 'pr.status', 'gh pr view', '--by', 'agentA']).code, 0, 'pr.status is the console\'s');
}));

test('the engine starts a visit that opens the pull request and records what it saw; none while it waits only on the owner\'s merge, until a wake; a visit is no attempt', withEnv({}, async (e) => {
  prBoard(e);
  e.ok(['add', '--tag', 'feature:work', 'a page', '--c', '[run] green', '--area', 'pages', '--plain', 'Readers get a page of their own.', '--words', 'w']);
  const b1 = work(e, 1, [['page.txt', 'the page\n']]);
  e.ok(['report', 'B1', '--done', 'all'], { cwd: b1.wt });
  e.ok(['set', 'runner.worker.cmd', `${script(e, 'visitor.mjs', VISITOR)} {prompt}`, '--words', 'use the script']);
  e.ok(['engine', 'on', '--words', 'drive']);
  plan(e, ['--gates', 'pending', '--mergeable', 'no']);

  const first = tick(e);
  assert.match(first, /A1 visit w1 started on B1/);
  await settle(e);
  const start = of(e, 'agent.start')[0];
  assert.deepEqual([start.role, start.by], ['visit', 'engine']);
  const visitPrompt = fs.readFileSync(path.join(e.base, 'prompt-B1.txt'), 'utf8');
  assert.match(visitPrompt, /^You look after the pull request of a Minions batch\. Run: node \S+ visit B1 --key \w+\. Do what it prints/);
  assert.ok(visitPrompt.includes(`Run: ${TOOL} visit B1 --key `), visitPrompt);
  const brief = fs.readFileSync(path.join(e.base, 'briefs-B1.txt'), 'utf8');
  assert.match(brief, /^# Visit brief · the pull request of batch B1$/m);
  assert.match(brief, /^not open yet: it goes into main$/m);
  assert.match(brief, /^the owner merges it \(merge\.by\)$/m);
  assert.match(brief, /^5\. Never write under the pull request: no comment, reply, review/m);
  assert.match(brief, /^6\. Never merge it: the owner merges it\./m);
  const own = [e.base, fs.realpathSync.native(e.base)].flatMap((p) => [p, p.split(path.sep).join('/')]).reduce((text, p) => text.split(p).join(''), brief.split('\n=====')[0]);
  assert.ok(own.length < 2750, `the visit brief is ${own.length} characters, the board's folder left out`);
  assert.equal(of(e, 'batch.pr')[0].by, 'w1');
  const seen = of(e, 'pr.seen');
  assert.deepEqual(seen.map((x) => [x.by, x.gates, x.mergeable, !!x.tool]), [['w1', 'pending', false, false]]);
  assert.match(e.ok(['show', 'B1']), /^merge: the owner merges it \(merge\.by\) · last look: said by w1 just now: gates pending · no remark · cannot be merged yet$/m);

  assert.doesNotMatch(tick(e), /visit/, 'within pr.visit nothing starts again');
  assert.equal(of(e, 'agent.end')[0].state, 'done');
  e.ok(['set', 'pr.visit', '0']);
  plan(e, ['--gates', 'green', '--mergeable', 'yes']);
  assert.doesNotMatch(tick(e), /visit/, 'the period is over and no visit starts on the clock: without pr.status a join or a wake brings one');
  e.ok(['pr', 'B1', '--wake', '--why', 'the checks went green']);
  assert.match(tick(e), /A2 visit w1 started on B1/, 'a wake brings the next visit');
  await settle(e);
  const brief2 = fs.readFileSync(path.join(e.base, 'briefs-B1.txt'), 'utf8').split('\n=====\n')[1];
  assert.match(brief2, /^https:\/\/forge\.example\/pull\/1 into main$/m);
  assert.match(brief2, /^last look: said by w1 /m);
  assert.doesNotMatch(tick(e), /visit/, 'it waits only on the owner\'s merge: no visit');

  const owner = e.json(['owner']);
  const item = owner.waiting.find((w) => w.kind === 'merge');
  assert.equal(item.label, 'B1');
  assert.equal(item.url, 'https://forge.example/pull/1');
  assert.match(item.line, /^B1 \(card 1\) can be merged: https:\/\/forge\.example\/pull\/1 · said by w1 /);
  assert.deepEqual(Object.keys(item.lookParts), ['who', 'at', 'rest']);
  assert.equal(item.lookParts.at, of(e, 'pr.seen').pop().at, 'the page gets the time of the look, and ticks its age itself');
  assert.equal(owner.merges.batches[0].look.parts.who, 'said by w1');
  assert.equal(owner.merges.batches[0].can, true);
  assert.match(e.ok(['owner']), /^\s+can be merged now: said by w1 /m);
  assert.equal(e.json(['board']).waiting.find((w) => w.kind === 'merge').label, 'B1');

  assert.match(e.ok(['pr', 'B1', '--wake', '--why', 'a new review']), /^B1 woken: a new review: the engine looks at its pull request at its next round$/m);
  assert.match(tick(e), /A3 visit w1 started on B1/, 'a wake brings a visit');
  await settle(e);
  assert.equal(of(e, 'pr.wake')[0].by, 'lead');
  assert.deepEqual(e.json(['show', 'B1']).looks.length, 3);
  const b = e.json(['show', 'B1']);
  assert.equal(b.state, 'reported');
  assert.equal(of(e, 'agent.start').filter((a) => a.role === 'worker').length, 0, 'no worker was started: visits are no attempts');
  assert.doesNotMatch(e.ok(['next']), /is stale/);
  assert.match(e.ok(['next']), /stale 0/);
}));

test('pr.status is run by the tool, which records what it answered as its own; an answer it cannot read records nothing', withEnv({}, (e) => {
  prBoard(e);
  e.ok(['add', '--tag', 'feature:work', 'a page', '--c', '[run] green', '--area', 'pages', '--words', 'w']);
  const b1 = work(e, 1, [['page.txt', 'the page\n']]);
  e.ok(['report', 'B1', '--done', 'all'], { cwd: b1.wt });
  assert.notEqual(e.run(['pr', 'B1', '--look']).code, 0, 'no pr.status set');
  e.ok(['pr', 'B1', 'https://forge.example/pull/1']);
  const answer = path.join(e.base, 'answer.json');
  const status = script(e, 'status.mjs', `import fs from 'node:fs';\nconst a = JSON.parse(fs.readFileSync(${JSON.stringify(answer)}, 'utf8'));\nif (a.url) a.remarks = [process.env.MINIONS_PR_URL + '#r1'];\nprocess.stdout.write(typeof a.raw === 'string' ? a.raw : JSON.stringify(a));\n`);
  e.ok(['set', 'pr.status', status, '--words', 'ask the forge']);
  fs.writeFileSync(answer, JSON.stringify({ gates: 'red', url: true, mergeable: false }));
  const out = e.ok(['pr', 'B1', '--look']);
  assert.match(out, /^B1 https:\/\/forge\.example\/pull\/1: seen by the tool \(pr\.status\) just now: gates red · 1 remark · cannot be merged yet$/m);
  assert.match(out, /^1 remark not filed yet: https:\/\/forge\.example\/pull\/1#r1$/m);
  const seen = of(e, 'pr.seen').pop();
  assert.deepEqual([seen.tool, seen.gates, seen.remarks], [true, 'red', ['https://forge.example/pull/1#r1']]);
  fs.writeFileSync(answer, JSON.stringify({ raw: 'all fine' }));
  const bad = e.run(['pr', 'B1', '--look']);
  assert.notEqual(bad.code, 0);
  assert.match(bad.all, /pr\.status answered something the tool does not read/);
  assert.equal(of(e, 'pr.seen').length, 1);
}));

test('merge.by says who merges each repository\'s pull requests: repo add and show say it, and the visit brief merges only when the forge allows it', withEnv({}, (e) => {
  prBoard(e);
  const other = path.join(e.base, 'other');
  git(e.base, 'init', '-q', '-b', 'main', other);
  assert.match(e.ok(['repo', 'add', 'other', other]), /^repository other at .* · its pull requests are merged by the owner \(merge\.by\.other; the owner's words change it\)$/m);
  assert.notEqual(e.run(['set', 'merge.by.other', 'worker']).code, 0);
  e.ok(['set', 'merge.by.other', 'worker', '--words', 'merge them yourselves there']);
  assert.match(e.ok(['repo', 'add', 'other', other]), /merged by the worker that stays with them/);
  assert.match(e.ok(['config']), /merge\.by\.other = worker/);

  e.ok(['add', '--tag', 'feature:work', 'a page', '--c', '[run] green', '--area', 'pages', '--words', 'w']);
  const b1 = work(e, 1, [['page.txt', 'the page\n']]);
  e.ok(['report', 'B1', '--done', 'all'], { cwd: b1.wt });
  e.ok(['pr', 'B1', 'https://forge.example/pull/1']);
  assert.match(e.ok(['visit', 'B1']), /^6\. Never merge it: the owner merges it\./m);
  e.ok(['pr', 'B1', '--seen', '--gates', 'green', '--mergeable', 'yes'], { env: { MINIONS_BY: 'w1' } });
  assert.match(e.ok(['next']), /B1 can be merged, said by w1 just now: https:\/\/forge\.example\/pull\/1; the owner merges it/, 'next says who said it and when');
  e.ok(['set', 'merge.by', 'worker', '--words', 'merge them yourselves']);
  const brief = e.ok(['visit', 'B1']);
  assert.match(brief, /^its worker merges it \(merge\.by\)$/m);
  assert.match(brief, /^6\. Merge it only when the forge reports that it can be merged: every required check green, every required approval given, no conflict\. Use the forge's own merge with the method the repository requires; never bypass a rule of the forge\. Then: .*land B1 /m);
  assert.equal(e.json(['show', 'B1']).mergeBy, 'worker');
  e.ok(['pr', 'B1', '--seen', '--gates', 'green', '--mergeable', 'yes']);
  const owner = e.json(['owner']);
  assert.equal(owner.merges.count, 0, 'its worker merges it: nothing waits on the owner');
  assert.ok(!owner.waiting.some((w) => w.kind === 'merge'));
}));

test('a remark is filed once as a card or a question with its address; the card joins the pull request\'s batch when the owner accepts it, and lands with it', withEnv({}, (e) => {
  const { forge } = prBoard(e);
  e.ok(['add', '--tag', 'feature:work', 'a page', '--c', '[run] green', '--area', 'pages', '--words', 'w']);
  const b1 = work(e, 1, [['page.txt', 'the page\n']]);
  e.ok(['report', 'B1', '--done', 'all'], { cwd: b1.wt });
  e.ok(['pr', 'B1', 'https://forge.example/pull/1']);
  const r1 = 'https://forge.example/pull/1#discussion_r1';
  const r2 = 'https://forge.example/pull/1#discussion_r2';
  e.ok(['pr', 'B1', '--seen', '--gates', 'green', '--remark', r1, '--remark', r2, '--mergeable', 'no'], { env: { MINIONS_BY: 'w1' } });
  assert.match(e.ok(['show', 'B1']), new RegExp(`^remarks not filed yet: ${r1} ${r2}$`, 'm'));

  assert.notEqual(e.run(['add', 'the title says page', '--plain', 'The heading reads wrong for readers.', '--c', 'the heading says page', '--remark', r1], { env: { MINIONS_BY: 'w1' } }).code, 0, 'a remark needs its batch');
  const filed = e.ok(['add', 'the title says page', '--plain', 'The heading reads wrong for readers.', '--c', '[run] green', '--area', 'pages', '--from', 'B1', '--remark', r1], { env: { MINIONS_BY: 'w1' } });
  assert.match(filed, /^2 ideas/m);
  e.ok(['ask', '--scope', 'once', 'The reviewer asks why the page is plain: may I answer that the style comes next?', ...parts({ options: ['say the style comes next', 'add the style now'] }), '--from', 'B1', '--remark', r2], { env: { MINIONS_BY: 'w1' } });
  assert.doesNotMatch(e.ok(['show', 'B1']), /remarks not filed yet/);
  const twice = e.run(['add', 'the heading says page', '--plain', 'The heading reads wrong.', '--c', '[run] green', '--area', 'pages', '--from', 'B1', '--remark', r1], { env: { MINIONS_BY: 'w1' } });
  assert.notEqual(twice.code, 0, 'a remark filed as a card is not filed again as a card');
  assert.match(twice.all, new RegExp(`the remark ${r1} is filed already, as card 2: a remark is filed once`));
  const asked = e.run(['ask', 'The reviewer asks for a new heading: change it?', ...parts(), '--from', 'B1', '--remark', r1], { env: { MINIONS_BY: 'w1' } });
  assert.notEqual(asked.code, 0, 'nor as a question');
  assert.match(e.run(['add', 'why plain', '--plain', 'The page is plain.', '--c', '[run] green', '--area', 'pages', '--from', 'B1', '--remark', r2], { env: { MINIONS_BY: 'w1' } }).all, /is filed already, as Q\d+/);
  assert.match(e.ok(['visit', 'B1']), new RegExp(`^remarks filed already, never again: ${r1} ${r2}$`, 'm'));
  assert.match(e.ok(['show', '2']), new RegExp(`^from the remark ${r1} on the pull request of B1$`, 'm'));
  const q = e.json(['owner']).waiting.find((w) => w.kind === 'question');
  assert.equal(q.remark, r2);
  assert.match(q.line, new RegExp(`the remark ${r2} on the pull request of B1: you answer it there`));

  const acc = e.ok(['accept', '2', '--words', 'yes, fix it there']);
  assert.match(acc, new RegExp(`^card 2 joins B1, in its pull request https://forge\\.example/pull/1: it came from the remark ${r1}; its worker commits the fix and reports again$`, 'm'));
  assert.equal(e.json(['show', '2']).column, 'doing');
  assert.match(e.ok(['show', 'B1']), /^joined from a remark since the last report: 2 \(/m);
  assert.match(e.ok(['visit', 'B1']), /^joined since the last report: 2 the title says page \(from the remark /m);
  assert.match(e.ok(['next']), /card 2 joined it from a remark: its worker commits the fix and reports again/);
  assert.equal(e.json(['owner']).merges.batches[0].joined[0], 2);

  commitFile(b1.wt, 'page.txt', 'the page, titled\n', '2: the title');
  const again = e.ok(['report', 'B1', '--done', 'all'], { cwd: b1.wt });
  assert.match(again, /^B1 green on origin\/main /m);
  assert.match(again, /^in a pull request: https:\/\/forge\.example\/pull\/1/m, 'the recorded pull request stays recorded');
  forgeMerges(e, forge, b1.branch);
  assert.match(e.ok(['land', 'B1']), /^B1 landed at .* · cards 1 2 done$/m);
}));

test('a card filed from a remark on a pull request is a finding, whoever files it: it waits in Ideas until the session that leads the board takes it in, and no other agent does', withEnv({}, (e) => {
  prBoard(e);
  e.ok(['add', '--tag', 'feature:work', 'a page', '--c', '[run] green', '--area', 'pages', '--words', 'w']);
  const b1 = work(e, 1, [['page.txt', 'the page\n']]);
  e.ok(['report', 'B1', '--done', 'all'], { cwd: b1.wt });
  e.ok(['pr', 'B1', 'https://forge.example/pull/1']);
  const r1 = 'https://forge.example/pull/1#discussion_r1';
  const r2 = 'https://forge.example/pull/1#discussion_r2';
  e.ok(['pr', 'B1', '--seen', '--gates', 'green', '--remark', r1, '--remark', r2, '--mergeable', 'no'], { env: { MINIONS_BY: 'w1' } });
  e.ok(['add', 'the title says page', '--plain', 'The heading reads wrong for readers.', '--c', '[run] green', '--area', 'pages', '--from', 'B1', '--remark', r1], { env: { MINIONS_BY: 'w1' } });
  e.ok(['add', 'the footer says page', '--plain', 'The footer reads wrong for readers.', '--c', '[run] green', '--area', 'pages', '--from', 'B1', '--remark', r2]);
  assert.deepEqual(e.json(['list', 'findings']).findings.map((c) => c.no), [2, 3], 'a remark\'s card is a finding, filed by the worker or by the session');
  assert.deepEqual([2, 3].map((n) => e.json(['show', String(n)]).column), ['ideas', 'ideas']);
  assert.match(e.ok(['next']), /^\d+\. 2 cards in Ideas wait for the word of the session that leads the board or the owner's: 2 3 → minions accept 2 --note "…"$/m, 'next names them for the session');
  assert.match(e.ok(['show', '2']), /^held by: the session that leads the board, or a rule of the owner's with from:remark, which lets in what a person asked on a pull request$/m);
  assert.deepEqual(e.json(['owner']).waiting.filter((w) => w.kind === 'idea').map((w) => w.label), ['2', '3'], 'and the owner\'s list holds them, not the list read at the release');
  assert.match(e.ok(['owner']), /^\d+\. 2 .*\n {3}.*The heading reads wrong for readers\.$/m);
  const byWorker = e.run(['accept', '2', '--note', 'the reviewer asked for it'], { env: { MINIONS_BY: 'w1' } });
  assert.equal(byWorker.code, 1, byWorker.all);
  assert.equal(e.json(['show', '2']).column, 'ideas');
  assert.match(e.ok(['accept', '2', '3', '--note', 'the reviewer asked for it on the pull request']), /^card 2 joins B1, in its pull request https:\/\/forge\.example\/pull\/1/m);
  assert.deepEqual([2, 3].map((n) => e.json(['show', String(n)]).column), ['doing', 'doing'], 'the session that leads the board takes them in');
}));

test('a decision of the owner that accepts cards from remarks lets them join at filing; a pull request merged before the joined card was reported lands without it', withEnv({}, (e) => {
  const { forge } = prBoard(e);
  e.ok(['add', '--tag', 'feature:work', 'a page', '--c', '[run] green', '--area', 'pages', '--words', 'w']);
  const b1 = work(e, 1, [['page.txt', 'the page\n']]);
  e.ok(['report', 'B1', '--done', 'all'], { cwd: b1.wt });
  e.ok(['pr', 'B1', 'https://forge.example/pull/1']);
  assert.notEqual(e.run(['decide', 'fixes asked on a pull request join it', '--accepts', 'from:remarks', '--words', 'w']).code, 0);
  e.ok(['decide', 'fixes asked on a pull request join it', '--scope', 'lead', '--accepts', 'from:remark', '--words', 'yes, let them join']);
  const filed = e.ok(['add', 'a typo', '--plain', 'A word on the page is misspelt.', '--c', '[run] green', '--area', 'pages', '--from', 'B1', '--remark', 'https://forge.example/pull/1#r9'], { env: { MINIONS_BY: 'w1' } });
  assert.match(filed, /^card 2 joins B1, in its pull request https:\/\/forge\.example\/pull\/1/m);
  assert.deepEqual(of(e, 'batch.join').map((x) => x.cards.length), [1]);
  forgeMerges(e, forge, b1.branch);
  const landed = e.ok(['land', 'B1']);
  assert.match(landed, /^B1 landed at .* · cards 1 done/m);
  const two = e.json(['show', '2']);
  assert.equal(two.column, 'ready');
  assert.match(e.ok(['show', '2']), /it joined the pull request after the last report, and the pull request was merged without it/);
}));

test('with pr.status the engine looks by itself and starts a visit only for what the look asks: a red gate, a remark not filed, or a merge that is its worker\'s', withEnv({}, async (e) => {
  prBoard(e);
  e.ok(['add', '--tag', 'feature:work', 'a page', '--c', '[run] green', '--area', 'pages', '--words', 'w']);
  const b1 = work(e, 1, [['page.txt', 'the page\n']]);
  e.ok(['report', 'B1', '--done', 'all'], { cwd: b1.wt });
  e.ok(['pr', 'B1', 'https://forge.example/pull/1']);
  const answer = path.join(e.base, 'answer.json');
  e.ok(['set', 'pr.status', script(e, 'status.mjs', `import fs from 'node:fs';\nprocess.stdout.write(fs.readFileSync(${JSON.stringify(answer)}, 'utf8'));\n`), '--words', 'ask the forge']);
  e.ok(['set', 'runner.worker.cmd', `${script(e, 'visitor.mjs', VISITOR)} {prompt}`, '--words', 'use the script']);
  e.ok(['engine', 'on', '--words', 'drive']);
  plan(e, ['--gates', 'green', '--mergeable', 'no']);
  fs.writeFileSync(answer, JSON.stringify({ gates: 'pending', remarks: [], mergeable: false }));
  assert.doesNotMatch(tick(e), /visit/, 'pending gates ask for nothing');
  assert.deepEqual(of(e, 'pr.seen').map((x) => [x.tool, x.gates]), [[true, 'pending']]);
  assert.doesNotMatch(tick(e), /visit/);
  assert.equal(of(e, 'pr.seen').length, 1, 'the next look comes after pr.visit minutes or a wake');

  fs.writeFileSync(answer, JSON.stringify({ gates: 'red', remarks: [], mergeable: false }));
  e.ok(['pr', 'B1', '--wake', '--why', 'a check ended']);
  assert.match(tick(e), /A1 visit w1 started on B1/, 'the wake brings a look, and the red gate a visit');
  await settle(e);
  assert.deepEqual(of(e, 'pr.seen').map((x) => [!!x.tool, x.gates]), [[true, 'pending'], [true, 'red'], [false, 'green']]);

  fs.writeFileSync(answer, JSON.stringify({ gates: 'green', remarks: [], mergeable: true }));
  e.ok(['set', 'pr.visit', '0']);
  assert.doesNotMatch(tick(e), /visit/, 'the owner merges it: a pull request that can be merged needs no visit');
  e.ok(['set', 'merge.by', 'worker', '--words', 'merge them yourselves']);
  assert.match(tick(e), /visit w1 started on B1/, 'its worker merges it: the visit merges');
  await settle(e);
}));

test('with pr.status a status the last visit met brings no other visit however many looks find it again; a new remark brings the next, and the pull request holds one question to the owner at a time', withEnv({}, async (e) => {
  prBoard(e);
  e.ok(['add', '--tag', 'feature:work', 'a page', '--c', '[run] green', '--area', 'pages', '--words', 'w']);
  const b1 = work(e, 1, [['page.txt', 'the page\n']]);
  e.ok(['report', 'B1', '--done', 'all'], { cwd: b1.wt });
  e.ok(['pr', 'B1', 'https://forge.example/pull/1']);
  const answer = path.join(e.base, 'answer.json');
  e.ok(['set', 'pr.status', script(e, 'status.mjs', `import fs from 'node:fs';\nprocess.stdout.write(fs.readFileSync(${JSON.stringify(answer)}, 'utf8'));\n`), '--words', 'ask the forge']);
  e.ok(['set', 'runner.worker.cmd', `${script(e, 'visitor.mjs', VISITOR)} {prompt}`, '--words', 'use the script']);
  e.ok(['engine', 'on', '--words', 'drive']);
  e.ok(['set', 'pr.visit', '0']);
  plan(e, ['--gates', 'red', '--mergeable', 'no']);
  fs.writeFileSync(answer, JSON.stringify({ gates: 'red', remarks: [], mergeable: false }));
  const visits = () => of(e, 'agent.start').filter((a) => a.role === 'visit').length;
  for (let i = 0; i < 3; i++) {
    tick(e);
    await settle(e);
  }
  assert.equal(visits(), 1, 'one visit for one status');
  assert.ok(of(e, 'pr.seen').filter((x) => x.tool).length >= 3, 'the tool looked at every round');
  const r1 = 'https://forge.example/pull/1#r1';
  const r2 = 'https://forge.example/pull/1#r2';
  fs.writeFileSync(answer, JSON.stringify({ gates: 'red', remarks: [r1], mergeable: false }));
  for (let i = 0; i < 3; i++) {
    tick(e);
    await settle(e);
  }
  assert.equal(visits(), 2, 'the new remark brought one more visit, and no third while it stands as it is');
  e.ok(['ask', '--scope', 'once', 'The reviewer asks why the page is plain: may I answer that the style comes next?', ...parts({ options: ['say the style comes next', 'add the style now'] }), '--from', 'B1', '--remark', r1], { env: { MINIONS_BY: 'w1' } });
  const before = e.events().length;
  const second = e.run(['ask', 'The reviewer asks for a darker heading: may I make it darker?', ...parts({ options: ['make it darker', 'keep it'] }), '--from', 'B1', '--remark', r2], { env: { MINIONS_BY: 'w1' } });
  assert.equal(second.code, 1, second.all);
  assert.match(second.err, /the pull request of B1 already waits on the owner's answer to Q1: one question to him per pull request/);
  assert.equal(e.events().length, before, 'nothing is recorded');
}));

test('with pr.status a pull request its last visit left as it found it waits by name in next and the watch, and a status that changed and came back brings the next visit', withEnv({}, async (e) => {
  prBoard(e);
  e.ok(['add', '--tag', 'feature:work', 'a page', '--c', '[run] green', '--area', 'pages', '--words', 'w']);
  const b1 = work(e, 1, [['page.txt', 'the page\n']]);
  e.ok(['report', 'B1', '--done', 'all'], { cwd: b1.wt });
  e.ok(['pr', 'B1', 'https://forge.example/pull/1']);
  const answer = path.join(e.base, 'answer.json');
  const status = (gates) => fs.writeFileSync(answer, JSON.stringify({ gates, remarks: [], mergeable: false }));
  e.ok(['set', 'pr.status', script(e, 'status.mjs', `import fs from 'node:fs';\nprocess.stdout.write(fs.readFileSync(${JSON.stringify(answer)}, 'utf8'));\n`), '--words', 'ask the forge']);
  e.ok(['set', 'runner.worker.cmd', `${script(e, 'visitor.mjs', VISITOR)} {prompt}`, '--words', 'use the script']);
  e.ok(['engine', 'on', '--words', 'drive']);
  e.ok(['set', 'pr.visit', '0']);
  plan(e, ['--gates', 'pending', '--mergeable', 'no']);
  const visits = () => of(e, 'agent.start').filter((a) => a.role === 'visit').length;
  const rounds = async (n) => {
    for (let i = 0; i < n; i++) {
      tick(e);
      await settle(e);
    }
  };
  status('red');
  await rounds(1);
  assert.equal(visits(), 1, 'the red gate brought a visit');
  assert.doesNotMatch(e.ok(['next']), /stands as its last visit found it/, 'no wait before a look after the visit');
  status('pending');
  await rounds(1);
  status('red');
  await rounds(1);
  assert.equal(visits(), 2, 'red, then pending, then red again is a change since the visit: it brings the next one');
  await rounds(3);
  assert.equal(visits(), 2, 'no third visit while the status stands as the second met it');
  const line = /the pull request of B1 \(https:\/\/forge\.example\/pull\/1\) stands as its last visit found it at .*: a gate is red; no visit comes until its status changes or the owner answers a question about it, so whoever leads the board looks at it/;
  assert.match(e.ok(['next']), line);
  assert.deepEqual(e.json(['board']).board.holds.map((h) => [h.kind, h.batch]).filter(([k]) => k === 'pr'), [['pr', 'B1']]);
  const stuck = watchEvents(engineCtx(e.dir, e.env())).filter((x) => x.event === 'stuck' && /the engine waits: the pull request of B1/.test(x.line));
  assert.equal(stuck.length, 1, 'the watch reports it once');
  status('pending');
  await rounds(1);
  assert.doesNotMatch(e.ok(['next']), /stands as its last visit found it/, 'the wait ends once the status changes');
}));

test('a pr.status that cannot answer is shown where the owner looks, and visits look after the pull request every pr.visit until it answers again', withEnv({}, async (e) => {
  prBoard(e);
  e.ok(['add', '--tag', 'feature:work', 'a page', '--c', '[run] green', '--area', 'pages', '--words', 'w']);
  const b1 = work(e, 1, [['page.txt', 'the page\n']]);
  e.ok(['report', 'B1', '--done', 'all'], { cwd: b1.wt });
  e.ok(['pr', 'B1', 'https://forge.example/pull/1']);
  const answer = path.join(e.base, 'answer.json');
  fs.writeFileSync(answer, 'fail');
  e.ok(['set', 'pr.status', script(e, 'status.mjs', `import fs from 'node:fs';\nconst a = fs.readFileSync(${JSON.stringify(answer)}, 'utf8');\nif (a === 'fail') { process.stderr.write('gh: authentication required\\n'); process.exit(4); }\nprocess.stdout.write(a);\n`), '--words', 'ask the forge']);
  e.ok(['set', 'runner.worker.cmd', `${script(e, 'visitor.mjs', VISITOR)} {prompt}`, '--words', 'use the script']);
  e.ok(['engine', 'on', '--words', 'drive']);
  plan(e, ['--gates', 'pending', '--mergeable', 'no']);

  assert.match(tick(e), /A1 visit w1 started on B1/, 'the tool cannot look, so a visit looks');
  await settle(e);
  assert.equal(of(e, 'pr.blind').length, 1);
  assert.match(of(e, 'pr.blind')[0].said, /^ended with 4: gh: authentication required$/);
  assert.doesNotMatch(tick(e), /visit/, 'within pr.visit neither a look nor a visit comes again');
  assert.equal(of(e, 'pr.blind').length, 1);
  const line = /the tool cannot look: pr\.status ended with 4: gh: authentication required \(first just now, last just now\); visits look after it every pr\.visit minutes until it answers/;
  assert.match(e.ok(['owner']), line);
  assert.match(e.ok(['next']), /B1: the tool cannot look: pr\.status ended with 4/);
  assert.match(e.ok(['next']), /minions pr B1 --look/);
  assert.match(e.ok(['show', 'B1']), line);
  assert.match(e.ok(['visit', 'B1']), line);
  assert.equal(e.json(['owner']).merges.batches[0].blind.startsWith('the tool cannot look'), true);

  e.ok(['set', 'pr.visit', '0']);
  assert.match(tick(e), /A2 visit w1 started on B1/, 'the period is over: the next visit comes as without pr.status');
  await settle(e);
  assert.equal(of(e, 'pr.blind').length, 2);
  assert.equal(e.json(['show', 'B1']).blind.since, of(e, 'pr.blind')[0].at, 'the failure counts from its first time');

  fs.writeFileSync(answer, JSON.stringify({ gates: 'pending', remarks: [], mergeable: false }));
  assert.doesNotMatch(tick(e), /visit/, 'pr.status answers again: a visit starts only for what its look asks');
  assert.doesNotMatch(e.ok(['owner']), /cannot look/);
  assert.doesNotMatch(e.ok(['next']), /cannot look/);
}));

test('a pull request that goes into the branch of a batch below is never merged by its worker before that batch lands', withEnv({}, (e) => {
  prBoard(e);
  e.ok(['set', 'merge.by', 'worker', '--words', 'merge them yourselves']);
  e.ok(['add', '--tag', 'feature:work', 'a page', '--c', '[run] green', '--area', 'pages', '--words', 'w']);
  e.ok(['add', '--tag', 'feature:work', 'a style for the page', '--c', '[run] green', '--area', 'styles', '--after', '1', '--words', 'w']);
  const b1 = work(e, 1, [['page.txt', 'the page\n']]);
  e.ok(['report', 'B1', '--done', 'all'], { cwd: b1.wt });
  e.ok(['pr', 'B1', 'https://forge.example/pull/1']);
  const b2 = work(e, 2, [['style.txt', 'bold\n']]);
  e.ok(['report', 'B2', '--done', 'all'], { cwd: b2.wt });
  e.ok(['pr', 'B2', 'https://forge.example/pull/2']);
  assert.match(e.ok(['visit', 'B2']), /^6\. Never merge it while B1, whose branch it goes into, has not landed: that pull request is merged first\./m);
  assert.match(e.ok(['visit', 'B1']), /^6\. Merge it only when the forge reports that it can be merged/m);
}));

test('without pr.status a pull request that waits on someone gets no visit from the clock: a card joining it or a wake brings one', withEnv({}, (e) => {
  prBoard(e);
  e.ok(['add', '--tag', 'feature:work', 'a page', '--c', '[run] green', '--area', 'pages', '--words', 'w']);
  const b1 = work(e, 1, [['page.txt', 'the page\n']]);
  e.ok(['report', 'B1', '--done', 'all'], { cwd: b1.wt });
  e.ok(['pr', 'B1', 'https://forge.example/pull/1']);
  const w1 = { env: { MINIONS_BY: 'w1' } };
  const seen = (...a) => e.ok(['pr', 'B1', '--seen', ...a], w1);
  seen('--gates', 'pending', '--mergeable', 'no');
  for (let i = 0; i < 4; i++) seen('--gates', 'pending', '--mergeable', 'no');
  assert.match(e.ok(['show', 'B1']), /^no visit comes on the clock: only a card joining it or `.*pr B1 --wake` brings the next one$/m);
  const nextOut = e.ok(['next']);
  assert.match(nextOut, /B1 is in a pull request: https:\/\/forge\.example\/pull\/1; no visit comes on the clock: only a card joining it or a platform wake brings the next one → .*show B1$/m);
  assert.doesNotMatch(nextOut, /--wake/);

  const at = Date.parse('2026-12-05T10:00:00Z');
  const fresh = () => {
    const b = fold(e.events());
    const batch = [...b.batches.values()][0];
    const n = batch.looks[batch.looks.length - 1].n;
    b.agents.set('visit', { id: 'visit', ref: batch.id, role: 'visit', n, at: new Date(at).toISOString(), state: 'done' });
    return { b, batch, n };
  };
  const waited = fresh();
  assert.equal(visitWhy(waited.b, waited.batch, at + 91 * 60000), null, 'the period passes and no visit starts');
  assert.equal(visitWhy(waited.b, waited.batch, at + 24 * 60 * 60000), null, 'a day later none either');

  const joined = fresh();
  joined.batch.joined.push({ card: joined.batch.active[0], n: joined.n + 1, at: new Date(at).toISOString(), by: 'w1' });
  assert.match(visitWhy(joined.b, joined.batch, at + 91 * 60000), /^card 1 joined it$/, 'a card joining it brings a visit');

  const woken = fresh();
  woken.batch.wakes.push({ why: 'a review came', n: woken.n + 1, at: new Date(at).toISOString() });
  assert.equal(visitWhy(woken.b, woken.batch, at + 60000), 'a platform woke it', 'a wake brings a visit at once');
}));

test('while pr.status cannot look, the period doubles from pr.visit with each unchanged look up to pr.visit.max, a changed look brings pr.visit back, and a red gate is no wait on someone', withEnv({}, (e) => {
  prBoard(e);
  e.ok(['add', '--tag', 'feature:work', 'a page', '--c', '[run] green', '--area', 'pages', '--words', 'w']);
  const b1 = work(e, 1, [['page.txt', 'the page\n']]);
  e.ok(['report', 'B1', '--done', 'all'], { cwd: b1.wt });
  e.ok(['pr', 'B1', 'https://forge.example/pull/1']);
  e.ok(['set', 'pr.status', script(e, 'status.mjs', `process.stderr.write('gh: authentication required\\n');\nprocess.exit(4);\n`), '--words', 'ask the forge']);
  assert.notEqual(e.run(['pr', 'B1', '--look']).code, 0, 'the command cannot answer: no look is recorded');
  assert.equal(of(e, 'pr.blind').length, 1);
  const w1 = { env: { MINIONS_BY: 'w1' } };
  const seen = (...a) => e.ok(['pr', 'B1', '--seen', ...a], w1);
  const period = () => {
    const b = fold(e.events());
    return visitPeriod(b, [...b.batches.values()][0]);
  };
  seen('--gates', 'pending', '--mergeable', 'no');
  assert.equal(period(), 30, 'one look: pr.visit');
  const periods = [];
  for (let i = 0; i < 4; i++) {
    seen('--gates', 'pending', '--mergeable', 'no');
    periods.push(period());
  }
  assert.deepEqual(periods, [60, 120, 240, 240]);
  assert.match(e.ok(['show', 'B1']), /^visits every 240 minutes: it waits on someone and 5 looks in a row found it unchanged; the period doubles from pr\.visit with each such look up to pr\.visit\.max, and a wake brings a visit at once$/m);
  e.ok(['set', 'pr.visit.max', '90']);
  assert.equal(period(), 90, 'pr.visit.max is a setting');
  assert.equal(of(e, 'config').find((x) => x.key === 'pr.visit.max').by, 'lead', 'it needs no words');

  const b = fold(e.events());
  const batch = [...b.batches.values()][0];
  const at = Date.parse('2026-12-05T10:00:00Z');
  b.agents.set('visit', { id: 'visit', ref: batch.id, role: 'visit', n: batch.looks[batch.looks.length - 1].n, at: new Date(at).toISOString(), state: 'done' });
  assert.equal(visitWhy(b, batch, at + 80 * 60000), null, 'within the longer period no visit');
  assert.match(visitWhy(b, batch, at + 91 * 60000), /^the last look was /);
  batch.wakes.push({ why: 'a review came', n: batch.looks[batch.looks.length - 1].n + 1, at: new Date(at).toISOString() });
  assert.equal(visitWhy(b, batch, at + 60000), 'a platform woke it', 'a wake brings a visit at once');

  seen('--gates', 'green', '--mergeable', 'no');
  assert.equal(period(), 30, 'a look that changed brings pr.visit back');
  seen('--gates', 'red', '--mergeable', 'no');
  seen('--gates', 'red', '--mergeable', 'no');
  assert.equal(period(), 30, 'a red gate is no wait on someone');
}));

const T3LIKE = `import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
const [repo, ref, prompt] = process.argv.slice(2);
const label = prompt.match(/ visit (B\\d+)/)[1];
const git = (cwd, ...a) => spawnSync('git', a, { cwd, encoding: 'utf8' });
const m = (cwd, ...a) => spawnSync(process.execPath, [${S}, ...a], { cwd, encoding: 'utf8' });
const out = path.join(process.env.MINIONS_ROOT, '..');
const dir = path.join(out, 'platform', label + '-' + process.pid);
const how = fs.existsSync(path.join(out, 'detached')) ? ['--detach'] : ['-b', 'platform-' + process.pid];
git(repo, 'worktree', 'add', '-q', ...how, dir, ref);
fs.appendFileSync(path.join(out, 'made.txt'), dir + '\\n');
m(dir, 'visit', label, '--key', prompt.match(/--key (\\w+)/)[1]);
if (fs.existsSync(path.join(out, 'commit-there'))) {
  fs.writeFileSync(path.join(dir, 'stray.txt'), 'x\\n');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'stray');
}
const plan = JSON.parse(fs.readFileSync(path.join(out, 'plan.json'), 'utf8'));
m(dir, 'pr', label, '--seen', ...plan);
`;

test('a visit started by a platform that makes a checkout of its own leaves none behind: the checkout and its branch go when the visit ends, unless they hold commits that are nowhere else', withEnv({}, async (e) => {
  prBoard(e);
  e.ok(['add', '--tag', 'feature:work', 'a page', '--c', '[run] green', '--area', 'pages', '--words', 'w']);
  const b1 = work(e, 1, [['page.txt', 'the page\n']]);
  e.ok(['report', 'B1', '--done', 'all'], { cwd: b1.wt });
  e.ok(['pr', 'B1', 'https://forge.example/pull/1']);
  e.ok(['set', 'runner.worker.cmd', `${script(e, 'platform.mjs', T3LIKE)} {repo} {ref} {prompt}`, '--words', 'use the platform']);
  e.ok(['set', 'pr.visit', '0']);
  e.ok(['engine', 'on', '--words', 'drive']);
  plan(e, ['--gates', 'pending', '--mergeable', 'no']);
  const made = () => fs.readFileSync(path.join(e.base, 'made.txt'), 'utf8').trim().split('\n');
  const worktrees = () => git(e.dir, 'worktree', 'list', '--porcelain');

  assert.match(tick(e), /A1 visit w1 started on B1/);
  await settle(e);
  const first = made()[0];
  const other = path.join(e.base, 'someone else');
  git(e.dir, 'worktree', 'add', '-q', '-b', 'someone-else', other, b1.branch);
  e.ok(['visit', 'B1'], { cwd: other });
  e.ok(['visit', 'B1', '--key', 'not-the-key'], { cwd: other });
  assert.equal(of(e, 'visit.checkout').length, 1);
  assert.equal(fs.realpathSync(of(e, 'visit.checkout')[0].path), fs.realpathSync(first));
  fs.writeFileSync(path.join(e.base, 'commit-there'), '');
  assert.doesNotMatch(tick(e), /visit/, 'the round that ends A1 starts no visit on the clock: a wake does');
  assert.ok(!fs.existsSync(first), 'the checkout the platform made is gone');
  assert.doesNotMatch(worktrees(), new RegExp(path.basename(first)));
  const firstBranch = of(e, 'visit.checkout')[0].branch;
  assert.match(firstBranch, /^platform-\d+$/);
  assert.equal(git(e.dir, 'branch', '--list', firstBranch), '', 'and so is its branch');
  assert.ok(fs.existsSync(b1.wt), 'the batch\'s own checkout stays');
  assert.ok(fs.existsSync(other) && git(e.dir, 'branch', '--list', 'someone-else') !== '', 'a checkout that read the brief without the visit\'s key is someone else\'s and stays');
  e.ok(['pr', 'B1', '--wake', '--why', 'the checks went green']);
  assert.match(tick(e), /A2 visit w1 started on B1/, 'a wake brings the next visit');

  await settle(e);
  tick(e);
  const second = made()[1];
  assert.ok(fs.existsSync(second), 'a checkout whose branch holds a commit that is nowhere else stays');
  assert.match(git(e.dir, 'branch', '--list', of(e, 'visit.checkout')[1].branch), /platform-/);
}));

test('a visit that ends removes the dev container started in the checkout a platform made for it, and keeps the one of a checkout that stays', { skip: process.platform === 'win32' && 'a stub run by its shebang line' }, withEnv({}, async (e) => {
  prBoard(e);
  e.ok(['add', '--tag', 'feature:work', 'a page', '--c', '[run] green', '--area', 'pages', '--words', 'w']);
  const b1 = work(e, 1, [['page.txt', 'the page\n']]);
  e.ok(['report', 'B1', '--done', 'all'], { cwd: b1.wt });
  e.ok(['pr', 'B1', 'https://forge.example/pull/1']);
  e.ok(['set', 'runner.worker.cmd', `${script(e, 'platform.mjs', T3LIKE)} {repo} {ref} {prompt}`, '--words', 'use the platform']);
  e.ok(['set', 'pr.visit', '0']);
  const elsewhere = path.join(e.base, 'elsewhere');
  const docker = stubDocker(e, { id9: elsewhere });
  const was = process.env.PATH;
  process.env.PATH = docker.PATH;
  try {
    e.ok(['engine', 'on', '--words', 'drive']);
    plan(e, ['--gates', 'pending', '--mergeable', 'no']);
    const made = () => fs.readFileSync(path.join(e.base, 'made.txt'), 'utf8').trim().split('\n');
    assert.match(tick(e), /A1 visit w1 started on B1/);
    await settle(e);
    const first = made()[0];
    docker.set({ ...docker.left(), id1: first });
    fs.writeFileSync(path.join(e.base, 'commit-there'), '');
    assert.doesNotMatch(tick(e), /visit/, 'the round that ends A1 starts no visit on the clock: a wake does');
    assert.ok(!fs.existsSync(first));
    assert.deepEqual(docker.calls('rm'), ['rm -f -v id1']);
    assert.deepEqual(docker.left(), { id9: elsewhere });
    e.ok(['pr', 'B1', '--wake', '--why', 'the checks went green']);
    assert.match(tick(e), /A2 visit w1 started on B1/, 'a wake brings the next visit');
    await settle(e);
    const second = made()[1];
    docker.set({ ...docker.left(), id2: second });
    tick(e);
    assert.ok(fs.existsSync(second), 'a checkout whose branch holds a commit that is nowhere else stays');
    assert.deepEqual(docker.calls('rm'), ['rm -f -v id1']);
    assert.deepEqual(docker.left(), { id9: elsewhere, id2: second });
  } finally {
    process.env.PATH = was;
  }
}));

test('a checkout a platform made without a branch goes when the visit ends, and stays when its HEAD holds a commit that is nowhere else', withEnv({}, async (e) => {
  prBoard(e);
  e.ok(['add', '--tag', 'feature:work', 'a page', '--c', '[run] green', '--area', 'pages', '--words', 'w']);
  const b1 = work(e, 1, [['page.txt', 'the page\n']]);
  e.ok(['report', 'B1', '--done', 'all'], { cwd: b1.wt });
  e.ok(['pr', 'B1', 'https://forge.example/pull/1']);
  e.ok(['set', 'runner.worker.cmd', `${script(e, 'platform.mjs', T3LIKE)} {repo} {ref} {prompt}`, '--words', 'use the platform']);
  e.ok(['set', 'pr.visit', '0']);
  e.ok(['engine', 'on', '--words', 'drive']);
  plan(e, ['--gates', 'pending', '--mergeable', 'no']);
  fs.writeFileSync(path.join(e.base, 'detached'), '');
  const made = () => fs.readFileSync(path.join(e.base, 'made.txt'), 'utf8').trim().split('\n');

  assert.match(tick(e), /A1 visit w1 started on B1/);
  await settle(e);
  fs.writeFileSync(path.join(e.base, 'commit-there'), '');
  assert.doesNotMatch(tick(e), /visit/, 'the round that ends A1 starts no visit on the clock: a wake does');
  assert.ok(!fs.existsSync(made()[0]), 'a detached checkout with nothing of its own is gone');
  e.ok(['pr', 'B1', '--wake', '--why', 'the checks went green']);
  assert.match(tick(e), /A2 visit w1 started on B1/, 'a wake brings the next visit');
  await settle(e);
  tick(e);
  const second = made()[1];
  assert.ok(fs.existsSync(second), 'a detached checkout whose HEAD holds a commit that is nowhere else stays');
  assert.equal(git(second, 'log', '-1', '--format=%s'), 'stray');
}));

test('on a board that traces its work the brief of a visit files a remark under the criterion it asks for, and that form files it once with its address', withEnv({ traces: true }, (e) => {
  prBoard(e);
  e.ok(['add', 'the pages', '--kind', 'requirement', '--plain', 'Pages read well.', '--words', 'w']);
  e.ok(['add', 'a page has a heading', '--kind', 'requirement', '--from', '1', '--plain', 'A page has a heading.', '--c', '[run] a page has text', '--c', '[run] the heading says page', '--words', 'w']);
  e.ok(['add', '--under', '2.1', '--tag', 'feature:work', '--area', 'pages', '--words', 'w']);
  const b1 = work(e, 3, [['page.txt', 'the page\n']]);
  e.ok(['report', 'B1', '--done', 'all'], { cwd: b1.wt });
  e.ok(['pr', 'B1', 'https://forge.example/pull/1']);
  const r1 = 'https://forge.example/pull/1#discussion_r1';
  const visit = e.ok(['visit', 'B1']);
  assert.match(visit, /add --kind defect --under <requirement>\.<n> --test "<failing test>" --from B1 --remark <address>/);
  assert.match(visit, /add "<title>" --kind requirement --plain "…" --c "<criterion>" --from B1 --remark <address>/);
  assert.match(visit, /waits on the list of findings/);
  const worker = { env: { MINIONS_BY: 'w1' } };
  e.ok(['pr', 'B1', '--seen', '--gates', 'green', '--remark', r1, '--mergeable', 'no'], worker);
  const file = ['add', '--kind', 'defect', '--under', '2.2', '--test', 'the heading says page', '--from', 'B1', '--remark', r1];
  assert.match(e.ok(file, worker), /^4 ideas/m);
  const filed = e.json(['show', '4']);
  assert.deepEqual([filed.kind, filed.remark, filed.brings], ['defect', r1, [{ requirement: 2, criteria: [2] }]]);
  assert.match(e.run([...file, '--again'], worker).all, /is filed already, as card 4/);
}));

test('on a board that traces its work a remark files a defect on the criterion it shows unmet, a proposed requirement or a question, an agent files no requirement, and the owner\'s yes lets a defect join the pull request', withEnv({ traces: true }, (e) => {
  prBoard(e);
  e.ok(['add', 'the pages', '--kind', 'requirement', '--plain', 'Pages read well.', '--words', 'w']);
  e.ok(['add', 'a page has a heading', '--kind', 'requirement', '--from', '1', '--plain', 'A page has a heading.', '--c', '[run] the heading says page', '--words', 'w']);
  e.ok(['add', '--under', '2.1', '--tag', 'feature:work', '--area', 'pages', '--words', 'w']);
  const b1 = work(e, 3, [['page.txt', 'the page\n']]);
  e.ok(['report', 'B1', '--done', 'all'], { cwd: b1.wt });
  e.ok(['pr', 'B1', 'https://forge.example/pull/1']);
  const [r1, r2, r3, r4] = ['1', '2', '3', '4'].map((n) => `https://forge.example/pull/1#discussion_r${n}`);
  const worker = { env: { MINIONS_BY: 'w1' } };
  e.ok(['pr', 'B1', '--seen', '--gates', 'green', '--remark', r1, '--remark', r2, '--remark', r3, '--remark', r4, '--mergeable', 'no'], worker);
  const card = (no) => fold(e.events().sort((x, y) => x.n - y.n)).find('card', no);
  const refused = (args, said) => {
    const before = e.events().length;
    const r = e.run(args, worker);
    assert.notEqual(r.code, 0, args.join(' '));
    assert.match(r.err, said);
    assert.equal(e.events().length, before, `${args.join(' ')} records nothing`);
  };

  refused(['add', 'a page shows its author', '--kind', 'requirement', '--plain', 'A reader sees who wrote a page.', '--c', '[see] the author shows under the title'], /a requirement is filed by the session that leads the board or by the owner/);
  refused(['add', '--kind', 'task', '--under', '2.1', '--from', 'B1', '--remark', r1], /a remark that shows a criterion unmet is a defect, so its kind is defect or left out, got task/);
  refused(['add', '--under', '2.1', '--from', 'B1', '--remark', r1], /the failing test, or a command that exits 1 while the fault is there/);
  refused(['add', 'the title says page', '--plain', 'The heading reads wrong.', '--c', '[run] the heading says page', '--from', 'B1', '--remark', r1], /files a defect on the criterion it shows unmet, a proposed requirement or a question/);
  refused(['add', 'a page shows its author', '--kind', 'requirement', '--plain', 'A reader sees who wrote a page.', '--from', 'B1', '--remark', r1], /a proposed requirement has no \[run\] or \[see\] criterion/);

  e.ok(['add', 'a page shows its author', '--kind', 'requirement', '--plain', 'A reader sees who wrote a page.', '--c', '[see] the author shows under the title', '--from', 'B1', '--remark', r1], worker);
  const proposal = card(4);
  assert.deepEqual([proposal.kind, proposal.beyond, proposal.finding, proposal.remark?.url, proposal.accepted ?? null], ['requirement', true, true, r1, null]);
  assert.equal(fold(e.events().sort((x, y) => x.n - y.n)).column(proposal), 'ideas');
  assert.deepEqual(e.json(['list', 'findings']).findings.map((c) => c.no), [4], 'the proposed requirement waits on the list of findings');

  e.ok(['add', '--kind', 'defect', '--under', '2.1', '--test', 'the heading says page', '--from', 'B1', '--remark', r2], worker);
  const defect = card(5);
  assert.deepEqual([defect.kind, defect.remark?.url, defect.finding], ['defect', r2, true]);
  refused(['add', '--kind', 'defect', '--under', '2.1', '--test', 'the heading says page', '--from', 'B1', '--remark', r2, '--again'], /is filed already, as card 5/);
  e.ok(['ask', '--scope', 'once', 'The reviewer asks for a darker heading: may I make it darker?', ...parts({ options: ['make it darker', 'keep it'] }), '--from', 'B1', '--remark', r3], worker);
  assert.equal(fold(e.events().sort((x, y) => x.n - y.n)).column(defect), 'ideas', 'no remark enters work by itself');

  assert.match(e.ok(['accept', '5', '--words', 'yes, fix it there']), new RegExp(`^card 5 joins B1, in its pull request https://forge\\.example/pull/1: it came from the remark ${r2}; its worker commits the fix and reports again$`, 'm'));
  assert.equal(e.json(['show', '5']).column, 'doing');
  assert.equal(e.json(['show', '4']).column, 'ideas', 'the proposal waits for his yes');
}));
