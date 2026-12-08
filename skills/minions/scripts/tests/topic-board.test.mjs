import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { withEnv, makeRepo, commitFile, git, codeOf, trackEvents, cloneRepo, parts, midday, boardOf } from './helpers.mjs';
import { makeServer, listenFree } from '../lib/server.mjs';
import { quote } from '../lib/util.mjs';

const TOPIC = ['Topics', '2026.12.05 - Board per topic'];
const PATTERN = '{repo}.trees/{name}';
const ENV = { MINIONS_WORKTREES: undefined };

const wtOf = (out) => out.match(/^B\d+ open: .* · (.+)$/m)[1];
const inboxOf = (brief) => brief.match(/^(.*\.json)$/m)[1];

function at(e, dir) {
  return {
    run: (args, cwd = dir) => e.run(args, { cwd, env: ENV }),
    ok: (args, cwd = dir) => e.ok(args, { cwd, env: ENV }),
    json: (args, cwd = dir) => e.json(args, { cwd, env: ENV }),
  };
}

function checked(e, dir, name) {
  const repo = makeRepo(dir);
  const log = path.join(e.base, 'checked.txt');
  commitFile(repo, 'verify.mjs', `import fs from 'node:fs';\nfs.appendFileSync(${JSON.stringify(log)}, '${name} ' + process.cwd() + '\\n');\n`, 'verify');
  return repo;
}

function checkedIn(e) {
  return fs.readFileSync(path.join(e.base, 'checked.txt'), 'utf8').split('\n').filter(Boolean).map((l) => [l.slice(0, l.indexOf(' ')), l.slice(l.indexOf(' ') + 1)]);
}

function topicIn(workspace) {
  const dir = path.join(workspace, ...TOPIC);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

const trees = (repo) => path.join(path.dirname(repo), `${path.basename(repo)}.trees`);

function strip(state) {
  const s = JSON.parse(JSON.stringify(state));
  delete s.at;
  for (const b of s.columns.doing) delete b.secs;
  for (const a of s.agents) delete a.secs;
  return s;
}

async function served(root, fn) {
  const { server, token } = makeServer(root);
  const port = await listenFree(server, '127.0.0.1', 0);
  const base = `http://127.0.0.1:${port}/`;
  const get = async (p) => {
    const r = await fetch(new URL(p, base));
    return { status: r.status, text: await r.text() };
  };
  const act = async (body) => (await fetch(new URL('act', base), {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-minions-token': token }, body: JSON.stringify(body),
  })).status;
  try {
    await fn({ get, act });
  } finally {
    server.closeAllConnections?.();
    await new Promise((r) => server.close(r));
  }
}

// The page and the commands must agree on "today". One zone for the whole run keeps every read on one local day, so a run across midnight cannot split them.
function oneLocalDay(fn) {
  return async (t) => {
    const zone = process.env.TZ;
    Object.assign(process.env, midday());
    try {
      return await fn(t);
    } finally {
      if (zone === undefined) delete process.env.TZ;
      else process.env.TZ = zone;
    }
  };
}

test('a record in a folder under a repository\'s top works whole: add, dispatch, report, land, review and the page, each card in its own repository', oneLocalDay(withEnv({ git: false }, async (e) => {
  const workspace = checked(e, path.join(e.base, 'Workspace'), 'workspace');
  const api = checked(e, path.join(e.base, 'code', 'api'), 'api');
  const web = checked(e, path.join(e.base, 'code', 'web'), 'web');
  const topic = topicIn(workspace);
  const m = at(e, topic);
  assert.match(m.ok(['init', 'one board per topic', '--words', 'go', '--check', 'fast=node verify.mjs']), /^target main /m);
  assert.ok(fs.existsSync(path.join(topic, '.minions', 'events')));
  assert.ok(!fs.existsSync(path.join(workspace, '.minions')));
  m.ok(['set', 'worktrees', PATTERN, '--words', 'there']);
  m.ok(['repo', 'add', 'api', api]);
  m.ok(['repo', 'add', 'web', path.relative(topic, web)]);
  m.ok(['add', 'api page', '--c', '[run] the page is there', '--c', '[see] reads well', '--area', 'a', '--repo', 'api', '--words', 'w']);
  m.ok(['add', 'web sign-in', '--c', '[run] it signs in', '--class', 'critical', '--area', 'w', '--repo', 'web', '--words', 'w']);
  m.ok(['add', 'topic note', '--c', '[run] the note is there', '--area', 'n', '--words', 'w']);
  m.ok(['add', 'api list', '--c', '[run] the list is there', '--area', 'l', '--repo', 'api', '--words', 'w']);
  const there = 'node -e "process.exit(require(\'fs\').existsSync(\'page.txt\')?0:1)"';
  assert.match(m.ok(['probe', '1', there]), /^P1 guards card 1: red now/m);
  const wt1 = wtOf(m.ok(['dispatch', '1']));
  const wt2 = wtOf(m.ok(['dispatch', '2']));
  const wt3 = wtOf(m.ok(['dispatch', '3']));
  for (const [wt, repo] of [[wt1, api], [wt2, web], [wt3, workspace]]) {
    assert.equal(path.dirname(wt), trees(repo));
    assert.equal(git(wt, 'rev-parse', '--git-common-dir'), path.join(repo, '.git').split(path.sep).join('/'));
  }

  const brief = m.ok(['brief', 'B1'], wt1);
  assert.match(brief, /^# Worker brief · batch B1$/m);
  commitFile(wt1, 'page.txt', 'page\n', '1: page');
  m.ok(['run', 'fast'], wt1);
  fs.writeFileSync(path.join(e.base, 'shot.txt'), 'the picture');
  fs.writeFileSync(inboxOf(brief), JSON.stringify({
    cards: { 1: { state: 'done', proof: 'page.txt' } },
    exhibits: [{ card: 1, path: path.join(e.base, 'shot.txt'), caption: 'the page' }],
  }));
  assert.match(m.ok(['report', 'B1'], wt1), /^B1 landed at [0-9a-f]{7} · fast green .* · probes 1\/1/m);
  assert.ok(git(api, 'ls-files').split('\n').includes('page.txt'));
  assert.ok(!fs.existsSync(wt1));

  commitFile(wt2, 'signin.txt', 'in\n', '2: sign in');
  assert.match(m.ok(['report', 'B2', '--done', 'all'], wt2), /B2 reported: waits for a review/);
  const opened = m.ok(['review', 'B2']);
  assert.ok(opened.includes(wt2));
  const reviewBrief = m.ok(['brief', 'V1'], wt2);
  assert.match(reviewBrief, /^# Reviewer brief · review V1 of batch B2$/m);
  fs.writeFileSync(inboxOf(reviewBrief), JSON.stringify({ findings: [], covered: 'signin.txt' }));
  assert.match(m.ok(['verdict', 'V1', '--code', codeOf(opened)], wt2), /^B2 landed at [0-9a-f]{7} · fast green/m);
  assert.ok(git(web, 'ls-files').split('\n').includes('signin.txt'));

  commitFile(wt3, path.posix.join('Topics', 'note.txt'), 'note\n', '3: note');
  assert.match(m.ok(['report', 'B3', '--done', 'all'], wt3), /^B3 landed at [0-9a-f]{7} · fast green/m);
  assert.ok(git(workspace, 'ls-files').split('\n').includes('Topics/note.txt'));

  const own = path.join(e.base, 'own checkout');
  const asked = m.ok(['dispatch', '4', '--bring']);
  assert.ok(asked.includes(`In your own checkout of ${api}`) && asked.includes(`--root ${quote(topic)}`));
  git(api, 'worktree', 'add', '-q', '-b', 'mine', own, 'main');
  assert.match(m.ok(['brief', 'B4', '--root', topic], own), /^B4 lives here now: /m);
  commitFile(own, 'list.txt', 'list\n', '4: list');
  assert.match(m.ok(['report', 'B4', '--done', 'all'], own), /^B4 landed at [0-9a-f]{7} · fast green/m);
  assert.ok(git(api, 'ls-files').split('\n').includes('list.txt'));

  const debt = m.ok(['review', '--debt', '--repo', 'api']);
  const debtWt = debt.match(/Go to (.*) and run: /)[1];
  assert.equal(path.dirname(debtWt), trees(api));
  const debtBrief = m.ok(['brief', 'V2'], debtWt);
  assert.match(debtBrief, /api page/);
  assert.match(debtBrief, /api list/);
  assert.doesNotMatch(debtBrief, /topic note|web sign-in/);
  fs.writeFileSync(inboxOf(debtBrief), JSON.stringify({ findings: [], covered: 'all' }));
  m.ok(['verdict', 'V2', '--code', codeOf(debt)], debtWt);
  assert.ok(!fs.existsSync(debtWt));

  const runs = checkedIn(e);
  for (const [name, dir] of runs) {
    const repo = { workspace, api, web }[name];
    assert.ok(dir === repo || path.dirname(dir) === trees(repo) || (name === 'api' && dir === own), `${name} checked in ${dir}`);
  }
  for (const name of ['workspace', 'api', 'web']) assert.ok(runs.some((r) => r[0] === name), `${name} never checked`);
  assert.deepEqual([1, 2, 3, 4].map((n) => m.json(['show', String(n)]).column), ['done', 'done', 'done', 'done']);
  assert.match(m.ok(['doctor']), /^target main checked out at /m);

  await served(topic, async ({ get, act }) => {
    const state = await boardOf(async () => JSON.parse((await get('state')).text));
    assert.deepEqual(strip(state), strip(m.json(['board'])));
    assert.equal(state.board.root, topic);
    assert.equal(state.columns.done.count, 4);
    assert.deepEqual(state.away, []);
    const card = JSON.parse((await get('state?card=1')).text);
    assert.equal(card.card.title, 'api page');
    assert.equal((await get(card.card.exhibits[0].url)).text, 'the picture');
    assert.equal((await act({ do: 'add', card: { title: 'from the page', repo: 'web', c: ['[see] there'] } })), 404);
    m.ok(['add', 'from the page', '--repo', 'web', '--c', '[see] there', '--words', 'w']);
    assert.match(m.ok(['show', '5']), /· repo web · /);
  });
})));

test('a board in a topic folder counts as side work only commits that touch its folder, and its debt review covers that folder and what its batches changed', withEnv({ git: false }, (e) => {
  const workspace = makeRepo(path.join(e.base, 'Workspace'));
  const topic = topicIn(workspace);
  const m = at(e, topic);
  m.ok(['init', 'one board per topic', '--words', 'go', '--check', 'fast=node -e 0']);
  m.ok(['set', 'worktrees', PATTERN, '--words', 'there']);
  commitFile(workspace, 'Sources/other topic.md', 'another topic\n', 'another topic');
  assert.match(m.ok(['health']), /side work: 0 commits/);
  const rel = path.posix.join(...TOPIC);
  commitFile(workspace, path.posix.join(rel, 'plan.md'), 'plan\n', 'the plan of this topic');
  assert.match(m.ok(['health']), /side work: 1 commit\b/);

  m.ok(['add', 'the summary', '--c', '[run] there', '--area', 'g', '--words', 'w']);
  const wt = wtOf(m.ok(['dispatch', '1']));
  commitFile(wt, 'Generated/summary.md', 'summary\n', '1: summary');
  assert.match(m.ok(['report', 'B1', '--done', 'all'], wt), /^B1 landed at [0-9a-f]{7}/m);
  commitFile(workspace, 'Sources/later.md', 'later, elsewhere\n', 'elsewhere');

  const debt = m.ok(['review', '--debt']);
  const debtWt = debt.match(/Go to (.*) and run: /)[1];
  const brief = m.ok(['brief', 'V1'], debtWt);
  const diff = brief.match(/\(`(git diff [^`]+)`\)/)[1];
  assert.ok(diff.endsWith(` -- "${rel}" ":(exclude)${rel}/.minions" Generated/summary.md`), diff);
  assert.match(brief, /a folder of a repository that holds other work too/);
  const shown = execSync(diff.replace('git diff ', 'git diff --name-only '), { cwd: debtWt, encoding: 'utf8' }).split('\n').filter(Boolean).sort();
  assert.deepEqual(shown, ['Generated/summary.md', `${rel}/plan.md`]);
}));

test('a topic folder whose name has letters outside English counts its side work, and its debt review names such files as they are', withEnv({ git: false }, (e) => {
  const workspace = makeRepo(path.join(e.base, 'Workspace'));
  const rel = 'Topics/2026.12.01 - Środowisko pracy';
  const topic = path.join(workspace, ...rel.split('/'));
  fs.mkdirSync(topic, { recursive: true });
  const m = at(e, topic);
  m.ok(['init', 'one board per topic', '--words', 'go', '--check', 'fast=node -e 0']);
  m.ok(['set', 'worktrees', PATTERN, '--words', 'there']);
  commitFile(workspace, `${rel}/plan.md`, 'plan\n', 'the plan of this topic');
  assert.match(m.ok(['health']), /side work: 1 commit\b/);

  m.ok(['add', 'the summary', '--c', '[run] there', '--area', 'g', '--words', 'w']);
  const wt = wtOf(m.ok(['dispatch', '1']));
  commitFile(wt, 'Generated/Podsumowanie źródeł.md', 'summary\n', '1: summary');
  assert.match(m.ok(['report', 'B1', '--done', 'all'], wt), /^B1 landed at [0-9a-f]{7}/m);
  const debtWt = m.ok(['review', '--debt']).match(/Go to (.*) and run: /)[1];
  const diff = m.ok(['brief', 'V1'], debtWt).match(/\(`(git diff [^`]+)`\)/)[1];
  const shown = execSync(diff.replace('git diff ', 'git -c core.quotePath=false diff --name-only '), { cwd: debtWt, encoding: 'utf8' }).split('\n').filter(Boolean).sort();
  assert.deepEqual(shown, ['Generated/Podsumowanie źródeł.md', `${rel}/plan.md`]);
}));

test('each named repository lands on its own target branch: one whose main line is not the board\'s target names it once and its cards are dispatched and landed there', withEnv({ git: false }, (e) => {
  const workspace = checked(e, path.join(e.base, 'Workspace'), 'workspace');
  const api = checked(e, path.join(e.base, 'code', 'api'), 'api');
  git(api, 'branch', '-m', 'main', 'master');
  const topic = topicIn(workspace);
  const m = at(e, topic);
  m.ok(['init', 'two main lines', '--words', 'go', '--check', 'fast=node verify.mjs']);
  m.ok(['set', 'worktrees', PATTERN, '--words', 'there']);
  assert.match(m.ok(['repo', 'add', 'api', api]), /^api has no branch main, where its work would land: name the one it lands on: .*set target\.api <branch> --words/m);
  m.ok(['add', 'api page', '--c', '[run] the page is there', '--area', 'a', '--repo', 'api', '--words', 'w']);
  m.ok(['add', 'topic note', '--c', '[run] the note is there', '--area', 'n', '--words', 'w']);
  assert.match(m.run(['dispatch', '1']).all, /main does not exist in .*\n.*set target\.api <branch>/);
  assert.match(m.run(['set', 'target.api', 'master']).all, /owner's: it needs his exact words/);
  m.ok(['set', 'target.api', 'master', '--words', 'api lands on master']);
  const wt1 = wtOf(m.ok(['dispatch', '1']));
  const wt2 = wtOf(m.ok(['dispatch', '2']));
  commitFile(wt1, 'page.txt', 'page\n', '1: page');
  assert.match(m.ok(['report', 'B1', '--done', 'all'], wt1), /^B1 landed at [0-9a-f]{7}/m);
  assert.ok(git(api, 'ls-tree', '-r', '--name-only', 'master').split('\n').includes('page.txt'));
  commitFile(wt2, 'Topics/note.txt', 'note\n', '2: note');
  assert.match(m.ok(['report', 'B2', '--done', 'all'], wt2), /^B2 landed at [0-9a-f]{7}/m);
  assert.ok(git(workspace, 'ls-tree', '-r', '--name-only', 'main').split('\n').includes('Topics/note.txt'));
  assert.deepEqual([1, 2].map((n) => m.json(['show', String(n)]).column), ['done', 'done']);
  m.ok(['add', 'api list', '--c', '[run] the list is there', '--area', 'l', '--repo', 'api', '--words', 'w']);
  const here = m.ok(['dispatch', '3', '--here']);
  assert.ok(here.includes(api), here);
}));

test('a record in a folder outside any repository: cards of named repositories are dispatched, checked and landed there', withEnv({ git: false, name: 'A topic' }, (e) => {
  const api = checked(e, path.join(e.base, 'api'), 'api');
  const m = at(e, e.dir);
  assert.match(m.ok(['init', 'no repository here', '--words', 'go', '--check', 'fast=node verify.mjs']), /^target main /m);
  m.ok(['set', 'worktrees', PATTERN, '--words', 'there']);
  m.ok(['repo', 'add', 'api', api]);
  m.ok(['add', 'api page', '--c', '[run] the page is there', '--area', 'a', '--repo', 'api', '--words', 'w']);
  const wt = wtOf(m.ok(['dispatch', '1']));
  assert.equal(path.dirname(wt), trees(api));
  commitFile(wt, 'page.txt', 'page\n', '1: page');
  assert.match(m.ok(['report', 'B1', '--done', 'all'], wt), /^B1 landed at [0-9a-f]{7} · fast green/m);
  assert.ok(git(api, 'ls-files').split('\n').includes('page.txt'));
  assert.equal(m.json(['show', '1']).column, 'done');
  const debt = m.ok(['review', '--debt', '--repo', 'api']);
  assert.equal(path.dirname(debt.match(/Go to (.*) and run: /)[1]), trees(api));
}));

function identify(dir) {
  git(dir, 'config', 'user.name', 'Test');
  git(dir, 'config', 'user.email', 'test@example.com');
  git(dir, 'config', 'core.autocrlf', 'false');
  git(dir, 'config', 'commit.gpgsign', 'false');
}

function clone(from, to) {
  cloneRepo(from, to);
  identify(to);
  return to;
}

function save(workspace, msg) {
  git(workspace, 'add', '-A');
  git(workspace, 'commit', '-q', '-m', msg);
}

function pull(workspace) {
  git(workspace, 'pull', '-q', '--no-rebase', '--no-edit');
}

const eventFiles = (topic) => fs.readdirSync(path.join(topic, '.minions', 'events')).sort();

function sameBoard(a, b) {
  const [x, y] = [a, b].map((m) => {
    const s = strip(m.json(['board']));
    delete s.board.root;
    return s;
  });
  assert.deepEqual(y, x);
}

test('a shared record in a topic folder is committed and pulled between two clones while one of them works', withEnv({ git: false }, (e) => {
  const origin = path.join(e.base, 'origin.git');
  const seed = checked(e, path.join(e.base, 'seed'), 'workspace');
  git(e.base, 'clone', '-q', '--bare', seed, origin);
  const one = clone(origin, path.join(e.base, 'one', 'Workspace'));
  const two = clone(origin, path.join(e.base, 'two', 'Workspace'));
  const code = checked(e, path.join(e.base, 'code'), 'api');
  const apiOne = clone(code, path.join(e.base, 'one', 'api'));
  const apiTwo = clone(code, path.join(e.base, 'two', 'api'));
  const topicOne = topicIn(one);
  const topicTwo = path.join(two, ...TOPIC);
  const a = at(e, topicOne);
  const b = at(e, topicTwo);

  a.ok(['init', 'shared topic', '--shared', '--words', 'go', '--check', 'fast=node verify.mjs']);
  a.ok(['set', 'worktrees', PATTERN, '--words', 'there']);
  a.ok(['repo', 'add', 'api', apiOne]);
  a.ok(['add', 'api page', '--c', '[run] the page is there', '--area', 'a', '--repo', 'api', '--words', 'w']);
  trackEvents(one, topicOne);
  save(one, 'board');
  git(one, 'push', '-q');
  pull(two);
  b.ok(['repo', 'add', 'api', apiTwo]);

  const wt = wtOf(a.ok(['dispatch', '1']));
  b.ok(['add', 'second page', '--c', '[run] there', '--area', 'b', '--repo', 'api', '--words', 'w']);
  a.ok(['add', 'third page', '--c', '[run] there', '--area', 'c', '--repo', 'api', '--words', 'w']);
  save(two, 'a card from two');
  git(two, 'push', '-q');
  assert.notEqual(git(one, 'status', '--porcelain'), '');
  commitFile(wt, 'page.txt', 'page\n', '1: page');
  git(one, 'fetch', '-q');
  git(one, 'merge', '-q', '--ff-only', 'origin/main');
  assert.match(a.ok(['next']), /renumber/);
  a.ok(['renumber']);
  assert.match(a.ok(['report', 'B1', '--done', 'all'], wt), /^B1 landed at [0-9a-f]{7} · fast green/m);
  save(one, 'work from one');
  git(one, 'push', '-q');
  b.ok(['ask', 'which colour?', ...parts({ meanwhile: 'gold' })]);
  save(two, 'a question from two');
  pull(two);
  git(two, 'push', '-q');
  pull(one);
  git(apiTwo, 'pull', '-q', '--no-rebase', apiOne, 'main');

  assert.equal(git(one, 'rev-parse', 'HEAD'), git(two, 'rev-parse', 'HEAD'));
  assert.equal(eventFiles(topicOne).length, 2);
  assert.deepEqual(eventFiles(topicTwo), eventFiles(topicOne));
  assert.deepEqual(git(one, 'ls-files', '--', TOPIC.join('/')).split('\n').filter((f) => f.includes('/local/')), []);
  sameBoard(a, b);
  assert.equal(b.json(['show', '1']).column, 'done');
  assert.equal(b.json(['board']).columns.ready.length, 2);
  assert.doesNotMatch(b.ok(['next']), /renumber/);
}));
