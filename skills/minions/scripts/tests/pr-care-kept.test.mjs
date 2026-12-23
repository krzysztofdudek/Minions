import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, git, commitFile, SCRIPT, TOOL, PATIENCE, cloneRepo, parts, stubDocker } from './helpers.mjs';
import { pidAlive } from '../lib/util.mjs';
import { fold } from '../lib/state.mjs';
import { visitWhy, visitPeriod } from '../lib/care.mjs';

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

  const owner = e.owner();
  const item = owner.waiting.find((w) => w.kind === 'merge');
  assert.equal(item.label, 'B1');
  assert.equal(item.url, 'https://forge.example/pull/1');
  assert.match(item.line, /^B1 \(card 1\) can be merged: https:\/\/forge\.example\/pull\/1 · said by w1 /);
  assert.deepEqual(Object.keys(item.lookParts), ['who', 'at', 'rest']);
  assert.equal(item.lookParts.at, of(e, 'pr.seen').pop().at, 'the page gets the time of the look, and ticks its age itself');
  assert.equal(owner.merges.batches[0].look.parts.who, 'said by w1');
  assert.equal(owner.merges.batches[0].can, true);
  assert.match(e.ok(['owner']), /^\s+can be merged now: said by w1 /m);
  assert.equal(e.state().waiting.find((w) => w.kind === 'merge').label, 'B1');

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

test('a card filed from a remark on a pull request is a finding, whoever files it: it waits in Ideas until the owner takes it in, and neither the session that leads the board nor another agent does', withEnv({}, (e) => {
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
  assert.doesNotMatch(e.ok(['next']), /wait for the word of the session that leads the board/, 'next offers the session no finding to take in');
  assert.match(e.ok(['show', '2']), /^held by: the owner, or a rule of his with from:remark, which lets in what a person asked on a pull request$/m);
  assert.deepEqual(e.owner().waiting.filter((w) => w.kind === 'idea').map((w) => w.label), ['2', '3'], 'and the owner\'s list holds them, not the list read at the release');
  assert.match(e.ok(['owner']), /^\d+\. 2 .*\n {3}.*The heading reads wrong for readers\.$/m);
  const byWorker = e.run(['accept', '2', '--note', 'the reviewer asked for it'], { env: { MINIONS_BY: 'w1' } });
  assert.equal(byWorker.code, 1, byWorker.all);
  assert.equal(e.json(['show', '2']).column, 'ideas');
  const byLead = e.run(['accept', '2', '--note', 'the reviewer asked for it']);
  assert.equal(byLead.code, 1, byLead.all);
  assert.match(e.ok(['accept', '2', '3', '--words', 'do what the reviewer asked']), /^card 2 joins B1, in its pull request https:\/\/forge\.example\/pull\/1/m);
  assert.deepEqual([2, 3].map((n) => e.json(['show', String(n)]).column), ['doing', 'doing'], 'the owner takes them in');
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

  e.ok(['add', '--kind', 'defect', '--under', '2.1', '--test', 'the heading says page', '--from', 'B1', '--remark', r2, '--again'], worker);
  const defect = card(5);
  assert.deepEqual([defect.kind, defect.remark?.url, defect.finding], ['defect', r2, true]);
  refused(['add', '--kind', 'defect', '--under', '2.1', '--test', 'the heading says page', '--from', 'B1', '--remark', r2, '--again'], /is filed already, as card 5/);
  e.ok(['ask', '--scope', 'once', 'The reviewer asks for a darker heading: may I make it darker?', ...parts({ options: ['make it darker', 'keep it'] }), '--from', 'B1', '--remark', r3], worker);
  assert.equal(fold(e.events().sort((x, y) => x.n - y.n)).column(defect), 'ideas', 'no remark enters work by itself');

  assert.match(e.ok(['accept', '5', '--words', 'yes, fix it there']), new RegExp(`^card 5 joins B1, in its pull request https://forge\\.example/pull/1: it came from the remark ${r2}; its worker commits the fix and reports again$`, 'm'));
  assert.equal(e.json(['show', '5']).column, 'doing');
  assert.equal(e.json(['show', '4']).column, 'ideas', 'the proposal waits for his yes');
}));
