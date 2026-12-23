import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { withEnv, script, git, commitFile, wtOf, skillPart } from '../board.mjs';
import { Ctx } from '../../lib/context.mjs';
import { parseArgs } from '../../lib/args.mjs';
import { placesOf } from '../../lib/places.mjs';

function setup(e, extra = []) {
  const check = script(e, 'check.mjs', "import fs from 'node:fs';\nprocess.exit(fs.existsSync('BROKEN') ? 1 : 0);\n");
  e.board('the goal', [...e.passing(check), ...extra]);
  return e.state().record.find((x) => x.do === 'init').loop;
}

function report(e, wt, data) {
  return e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify(data) });
}

// every message and every name a normal push sends: the commits of all branches and tags, and the names of those refs
function pushable(dir) {
  const names = git(dir, 'for-each-ref', '--format=%(refname:short)', 'refs/heads', 'refs/tags');
  const messages = git(dir, 'log', '--format=%B', '--branches', '--tags');
  return `${names}\n${messages}`;
}

function assertNoTrace(dir, loop) {
  const text = pushable(dir);
  assert.doesNotMatch(text, /minions/i);
  assert.doesNotMatch(text, /\b[BPVD]\d+\b/);
  assert.doesNotMatch(text, new RegExp(loop));
  assert.doesNotMatch(text, /^\d+[:;]/m);
}

test('a landing carries the message its worker wrote by the repository\'s rules, and nothing a push sends names the board, a label, the loop or a card number', withEnv({}, (e) => {
  const loop = setup(e);
  const greet = e.card('greet the visitor', '[run] it greets', ['--area', 'a', '--words', 'w']);
  const bye = e.card('say goodbye', '[run] it says goodbye', ['--area', 'a', '--words', 'w']);
  const out = e.ok(['dispatch', String(greet), String(bye)]);
  const wt = wtOf(out);
  assert.equal(git(wt, 'branch', '--show-current'), 'greet-the-visitor');
  const brief = e.ok(['brief', 'B1'], { cwd: wt });
  assert.match(brief, /^1\. Commit as you go, each message by the repository's own rules\. Never use `git stash`\.$/m);
  assert.match(brief, /^ {3}Nothing you write into the repository names Minions, a board label \(B12, P12\) or a card number: no code, comment, test, file, commit message, branch or pull request; the Minions repository itself is the one exception\./m);
  assert.doesNotMatch(brief, /card number: "/);
  assert.match(brief, /^ "landing_message": "the landing commit's message, by the repository's rules",$/m);
  assert.match(brief, new RegExp(`^ "commits": \\{"${greet}": \\["<commit>", …\\], "${bye}": \\["<commit>", …\\]\\},$`, 'm'));
  const hello = commitFile(wt, 'hello.txt', 'hello\n', 'Greet the visitor');
  const byeCommit = commitFile(wt, 'bye.txt', 'bye\n', 'Say goodbye');
  const res = report(e, wt, { cards: { [greet]: 'done', [bye]: 'done' }, commits: { [greet]: [hello.slice(0, 7)], [bye]: [byeCommit] }, landing_message: 'Greet visitors and say goodbye\n\nBoth lines show on the front page.' });
  assert.match(res, /^B1 landed at [0-9a-f]{7}/m);
  assert.equal(git(e.dir, 'log', '-1', '--format=%B', 'main'), 'Greet visitors and say goodbye\n\nBoth lines show on the front page.');
  assert.equal(git(e.dir, 'rev-list', '--parents', '-n', '1', 'main').split(' ').length, 3);
  assertNoTrace(e.dir, loop);
  const said = e.state().record.find((x) => x.do === 'batch.report').commits;
  const ids = [greet, bye].map((no) => e.state().record.find((x) => x.do === 'card.add' && x.no === no).id);
  assert.deepEqual(said, { [ids[0]]: [hello], [ids[1]]: [byeCommit] });
}));

test('a report that names a commit outside its branch for a card is refused', withEnv({}, (e) => {
  setup(e);
  const greet = e.card('greet the visitor', '[run] it greets', ['--area', 'a', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', String(greet)]));
  commitFile(wt, 'hello.txt', 'hello\n', 'Greet the visitor');
  const start = git(e.dir, 'rev-parse', 'main');
  const r = e.run(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { [greet]: 'done' }, commits: { [greet]: [start] } }) });
  assert.notEqual(r.code, 0);
  assert.match(r.all, new RegExp(`"commits" names [0-9a-f]+ for card ${greet}, and it is no commit of this branch`));
  assert.equal(git(e.dir, 'rev-parse', 'main'), start);
}));

test('a board set to squash lands one commit with the worker\'s message, and its revert carries git\'s own message', withEnv({}, (e) => {
  const loop = setup(e);
  e.ok(['set', 'land.join', 'squash', '--words', 'one commit per change']);
  const greet = e.card('greet the visitor', '[run] it greets', ['--area', 'a', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', String(greet)]));
  commitFile(wt, 'hello.txt', 'hello\n', 'Add the greeting');
  commitFile(wt, 'hello.txt', 'hello there\n', 'Make the greeting warmer');
  const before = git(e.dir, 'rev-parse', 'main');
  assert.match(report(e, wt, { cards: { [greet]: 'done' }, landing_message: 'Greet the visitor' }), /^B1 landed at/m);
  const landed = git(e.dir, 'rev-parse', 'main');
  assert.equal(git(e.dir, 'rev-parse', 'main^'), before);
  assert.equal(git(e.dir, 'rev-list', '--parents', '-n', '1', 'main').split(' ').length, 2);
  assert.equal(git(e.dir, 'log', '-1', '--format=%B', 'main'), 'Greet the visitor');
  assert.equal(fs.readFileSync(path.join(e.dir, 'hello.txt'), 'utf8'), 'hello there\n');
  const land = e.state().record.find((x) => x.do === 'batch.land');
  assert.equal(land.from, before);
  assert.deepEqual(Object.values(land.commits), [[landed]]);
  assert.match(e.ok(['revert', 'B1', '--why', 'not wanted']), /^B1 reverted at/m);
  assert.equal(git(e.dir, 'log', '-1', '--format=%B', 'main'), `Revert "Greet the visitor"\n\nThis reverts commit ${landed}.`);
  assert.equal(fs.existsSync(path.join(e.dir, 'hello.txt')), false);
  assertNoTrace(e.dir, loop);
}));

test('a board set to fast-forward puts the worker\'s commits on the target, rebased when the target moved, and the record follows the new commits', withEnv({}, (e) => {
  const loop = setup(e);
  e.ok(['set', 'land.join', 'ff', '--words', 'a straight line']);
  const greet = e.card('greet the visitor', '[run] it greets', ['--area', 'a', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', String(greet)]));
  const brief = e.ok(['brief', 'B1'], { cwd: wt });
  assert.doesNotMatch(brief, /landing_message/);
  const own = commitFile(wt, 'hello.txt', 'hello\n', 'Add the greeting');
  commitFile(e.dir, 'other.txt', 'other\n', 'Change something else');
  const side = git(e.dir, 'rev-parse', 'main');
  assert.match(report(e, wt, { cards: { [greet]: 'done' } }), /^B1 landed at/m);
  assert.equal(git(e.dir, 'rev-parse', 'main^'), side);
  assert.equal(git(e.dir, 'log', '-1', '--format=%s', 'main'), 'Add the greeting');
  assert.equal(git(e.dir, 'rev-list', '--merges', '--count', 'main'), '0');
  const made = git(e.dir, 'rev-parse', 'main');
  assert.notEqual(made, own);
  const land = e.state().record.find((x) => x.do === 'batch.land');
  assert.equal(land.commit, made);
  assert.deepEqual(Object.values(land.commits), [[made]]);
  assertNoTrace(e.dir, loop);
}));

test('the branches the tool makes follow the board\'s pattern, and a pattern without the name of the work is refused', withEnv({}, (e) => {
  setup(e);
  const bad = e.run(['set', 'branches', 'feature/work', '--words', 'w']);
  assert.notEqual(bad.code, 0);
  assert.match(bad.all, /branches is how the branches the tool makes are named, with \{name\} where the name of the work goes/);
  e.ok(['set', 'branches', 'feature/{name}', '--words', 'our branches start with feature/']);
  const greet = e.card('greet the visitor', '[run] it greets', ['--area', 'a', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', String(greet)]));
  assert.equal(git(wt, 'branch', '--show-current'), 'feature/greet-the-visitor');
}));

test('a landing stopped after the target moved is found again by the commit the record kept, with no mark in the commit', withEnv({}, (e) => {
  const loop = setup(e);
  e.ok(['set', 'land.auto', 'false', '--words', 'by hand']);
  const greet = e.card('greet the visitor', '[run] it greets', ['--area', 'a', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', String(greet)]));
  commitFile(wt, 'README.md', 'hello from the batch\n', 'Greet the visitor');
  assert.match(e.ok(['report', 'B1', '--done', 'all'], { cwd: wt }), /B1 reported: ready to land/);
  fs.writeFileSync(path.join(e.dir, 'README.md'), 'not committed\n');
  const busy = e.run(['land', 'B1']).all;
  assert.match(busy, /B1 green, not landed: uncommitted changes in .* overlap the landing \(([0-9a-f]{7}) is kept\)/);
  const intended = e.state().record.filter((x) => x.do === 'batch.landing').at(-1).commit;
  git(e.dir, 'checkout', '--', 'README.md');
  git(e.dir, 'merge', '--ff-only', '-q', intended);
  const out = e.ok(['land', 'B1']);
  assert.match(out, /^found a landing of B1 that was not recorded: recorded it$/m);
  assert.equal(e.state().record.filter((x) => x.do === 'batch.land').length, 1);
  assert.equal(e.state().record.find((x) => x.do === 'batch.land').commit, intended);
  assert.equal(e.json(['show', String(greet)]).column, 'done');
  assertNoTrace(e.dir, loop);
}));

test('a revert that only changes the record first records a landing a stop cut off', withEnv({}, (e) => {
  setup(e);
  e.ok(['set', 'land.auto', 'false', '--words', 'by hand']);
  const count = e.matter('count the visitors', ['--result', 'record', '--c', 'counted', '--area', 'm', '--words', 'w']);
  const greet = e.card('greet the visitor', '[run] it greets', ['--area', 'a', '--words', 'w']);
  const record = wtOf(e.ok(['dispatch', String(count)]));
  fs.writeFileSync(path.join(e.dir, '.minions', 'local', 'inbox', 'B1.json'), JSON.stringify({ cards: { [count]: { state: 'done', doc: '12 visitors' } } }));
  e.ok(['report', 'B1'], { cwd: record });
  if (e.json(['show', 'B1']).state !== 'landed') e.ok(['land', 'B1']);
  const wt = wtOf(e.ok(['dispatch', String(greet)]));
  commitFile(wt, 'README.md', 'hello from the batch\n', 'Greet the visitor');
  e.ok(['report', 'B2', '--done', 'all'], { cwd: wt });
  fs.writeFileSync(path.join(e.dir, 'README.md'), 'not committed\n');
  assert.match(e.run(['land', 'B2']).all, /B2 green, not landed/);
  const intended = e.state().record.filter((x) => x.do === 'batch.landing').at(-1).commit;
  git(e.dir, 'checkout', '--', 'README.md');
  git(e.dir, 'merge', '--ff-only', '-q', intended);
  const out = e.ok(['revert', 'B1', '--why', 'counted wrong']);
  assert.match(out, /^found a landing of B2 that was not recorded: recorded it$/m);
  assert.match(out, /^B1 reverted in the record/m);
  assert.equal(e.json(['show', String(greet)]).column, 'done');
}));

test('scrub rewrites a landing made with the old marks, and the commit numbered after its card, into commits with none; the record names the new commits', withEnv({}, (e) => {
  const loop = setup(e);
  e.ok(['set', 'land.auto', 'false', '--words', 'by hand']);
  const half = e.card('half', '[run] works', ['--area', 'c', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', String(half)]));
  commitFile(wt, 'c.txt', 'c\n', `${half}: add c`);
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  const branch = git(wt, 'branch', '--show-current');
  git(wt, 'checkout', '-q', '--detach', git(e.dir, 'rev-parse', 'main'));
  git(wt, 'merge', '--no-ff', '-q', '-m', `Land B1: ${half} half`, '-m', `Minions-Batch: B1\nMinions-Loop: ${loop}`, branch);
  const merge = git(wt, 'rev-parse', 'HEAD');
  e.ok(['run', 'fast'], { cwd: wt });
  git(e.dir, 'merge', '--ff-only', '-q', merge);
  assert.match(e.ok(['land', 'B1']), /^found a landing of B1 that was not recorded: recorded it$/m);
  const tree = git(e.dir, 'rev-parse', 'main^{tree}');
  const dry = e.ok(['scrub', '--dry']);
  assert.match(dry, /^would rewrite 2 commits of main from [0-9a-f]{7}: 1 landing, 0 reverts, 1 commit with card numbers or the board's lines$/m);
  assert.equal(git(e.dir, 'rev-parse', 'main'), merge);
  const refused = e.run(['scrub']);
  assert.notEqual(refused.code, 0);
  assert.match(refused.all, /needs his exact words/);
  const out = e.ok(['scrub', '--words', 'clean the history']);
  assert.match(out, /^rewrote 2 commits of main: 1 landing, 0 reverts, 1 commit with card numbers or the board's lines; main is at [0-9a-f]{7} \(was [0-9a-f]{7}\), with the same files; the record names the new commits$/m);
  const now = git(e.dir, 'rev-parse', 'main');
  assert.notEqual(now, merge);
  assert.equal(git(e.dir, 'rev-parse', 'main^{tree}'), tree);
  assert.equal(git(e.dir, 'log', '-1', '--format=%B', 'main'), "Merge branch 'half'");
  assert.equal(git(e.dir, 'log', '-1', '--format=%s', 'main^2'), 'add c');
  assertNoTrace(e.dir, loop);
  assert.equal(e.json(['show', 'B1']).landed.commit, now);
  assert.match(e.ok(['scrub', '--dry']), /^nothing to rewrite/m);
}));

test('the commits a cancelled batch leaves are kept under a reference that names neither the tool, the loop nor a label, and a reference an older version kept goes when its batch lands', withEnv({}, (e) => {
  const loop = setup(e);
  const greet = e.card('greet the visitor', '[run] it greets', ['--area', 'a', '--words', 'w']);
  const bye = e.card('say goodbye', '[run] it says goodbye', ['--area', 'a', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', String(greet)]));
  const started = commitFile(wt, 'hello.txt', 'hel\n', 'Start the greeting');
  e.ok(['cancel', 'B1', '--why', 'not now']);
  const wt2 = wtOf(e.ok(['dispatch', String(bye)]));
  const start = git(e.dir, 'rev-parse', 'main');
  git(e.dir, 'update-ref', `refs/minions/${loop}/B2`, start);
  commitFile(wt2, 'bye.txt', 'bye\n', 'Say goodbye');
  assert.match(e.ok(['report', 'B2', '-'], { cwd: wt2, input: JSON.stringify({ cards: { [bye]: 'done' }, landing_message: 'Say goodbye' }) }), /^B2 landed at/m);
  const refs = git(e.dir, 'for-each-ref', '--format=%(refname) %(objectname)');
  assert.doesNotMatch(refs, /minions/i);
  assert.doesNotMatch(refs, new RegExp(loop));
  assert.doesNotMatch(refs, /\b[BPVD]\d+\b/);
  assert.match(refs, new RegExp(`^refs/keep/[0-9a-f]{16} ${started}$`, 'm'));
}));

test('a shared board does not sync its record through a repository it works on, and its start says so', withEnv({}, (e) => {
  const check = script(e, 'check.mjs', 'process.exit(0);\n');
  const init = e.board('the goal', ['--shared', '--check', `fast=${check}`]);
  assert.match(init, /a repository the board does not work on, such as a workspace, never a code repository it changes/);
  e.ok(['repo', 'add', 'code', e.dir]);
  const r = e.run(['sync']);
  assert.notEqual(r.code, 0);
  assert.match(r.all, /the record is not synced: it sits in .*, the repository repo the board works on, and a repository the board works on never carries its record/);
  assert.match(r.all, /^do: start the shared board in a folder of a repository the board does not work on, such as a workspace/m);
  assert.equal(git(e.dir, 'for-each-ref', 'refs/minions-record'), '');
}));

test('the skill, its part on driving by hand and every agent definition tell agents to write no sign of the board into a repository', () => {
  const dir = fileURLToPath(new URL('../../..', import.meta.url));
  const top = path.join(dir, '..', '..');
  assert.match(fs.readFileSync(path.join(dir, 'SKILL.md'), 'utf8'), /^- \*\*A repository carries no sign of the board\.\*\*$/m);
  const part = skillPart('Driving by hand');
  assert.match(part, /^## A repository carries no sign of the board$/m);
  assert.match(part, /names Minions, a board label \(B12, P12, V12, D12\) or a board card number: not code, comments, test names, file names, commit messages, branch names, pull requests or changelog lines\. The one exception is the repository of Minions itself/);
  assert.match(part, /`minions scrub --words "…"`/);
  for (const f of ['agents/worker.md', 'agents/reviewer.md', 'com.github.copilot/agents/worker.agent.md', 'com.github.copilot/agents/reviewer.agent.md']) {
    assert.match(fs.readFileSync(path.join(top, f), 'utf8'), /nothing you write into a repository names Minions, a board label \(B12, P12, V12, D12\) or a board card number/, f);
  }
});

test('a reviewer\'s brief makes a sign of the board written into the repository a finding', withEnv({}, (e) => {
  setup(e);
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
  const greet = e.card('greet the visitor', '[run] it greets', ['--area', 'a', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', String(greet)]));
  commitFile(wt, 'hello.txt', 'hello\n', 'Greet the visitor');
  report(e, wt, { cards: { [greet]: 'done' } });
  e.ok(['review', 'B1']);
  assert.match(e.ok(['brief', 'V1']), /^ {3}A sign of the board written into the repository \(Minions, a board label, a card number\) is a finding, unless it is Minions itself\.$/m);
}));

test('a requirement\'s places in code come from the commits the record names for its cards, with no card number in them', withEnv({}, (e) => {
  setup(e);
  const invoices = e.leaf('invoices show the tax', '[run] an invoice shows the tax', ['--words', 'agreed']);
  const tax = Number(e.ok(['add', '--under', `${invoices}.1`, '--area', 'a', '--words', 'w']).match(/^(\d+) /m)[1]);
  const footer = e.card('the footer', '[run] it shows', ['--area', 'b', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', String(tax)]));
  commitFile(wt, 'src/tax.mjs', 'export const rate = 0.23;\n', 'Show the tax line');
  assert.match(report(e, wt, { cards: { [tax]: 'done' }, landing_message: 'Show the tax on invoices' }), /^B1 landed at/m);
  const other = wtOf(e.ok(['dispatch', String(footer)]));
  commitFile(other, 'src/footer.mjs', 'export const footer = 1;\n', 'Add the footer');
  e.ok(['report', 'B2', '--done', 'all'], { cwd: other });
  const ctx = new Ctx({ args: parseArgs([]), cwd: e.dir, env: e.env(), stdin: () => '', command: 'test' });
  ctx.root = e.dir;
  assert.deepEqual(placesOf(ctx, ctx.board().cards.get(e.state().record.find((x) => x.do === 'card.add' && x.no === invoices).id)), { files: ['src/tax.mjs'], cards: [tax] });
}));

test('scrub leaves every commit a remote already holds as it is', withEnv({}, (e) => {
  setup(e);
  const greet = e.card('greet the visitor', '[run] it greets', ['--area', 'a', '--words', 'w']);
  const bye = e.card('say goodbye', '[run] it says goodbye', ['--area', 'a', '--words', 'w']);
  const save = (file, text, subject) => {
    fs.writeFileSync(path.join(e.dir, file), text);
    git(e.dir, 'add', '--', file);
    git(e.dir, 'commit', '-q', '-m', subject);
    return git(e.dir, 'rev-parse', 'HEAD');
  };
  const origin = path.join(e.base, 'origin.git');
  git(e.base, 'init', '-q', '--bare', origin);
  git(e.dir, 'remote', 'add', 'origin', origin);
  const held = save('hello.txt', 'hello\n', `${greet}: greet the visitor`);
  git(e.dir, 'push', '-q', 'origin', 'main');
  const local = save('bye.txt', 'bye\n', `${bye}: say goodbye`);
  assert.match(e.ok(['scrub', '--dry']), /^would rewrite 1 commit of main from [0-9a-f]{7}: 0 landings, 0 reverts, 1 commit with card numbers or the board's lines$/m);
  assert.match(e.ok(['scrub', '--words', 'clean the history']), /^rewrote 1 commit of main: 0 landings, 0 reverts, 1 commit with card numbers or the board's lines; main is at [0-9a-f]{7} \(was [0-9a-f]{7}\)/m);
  assert.equal(git(e.dir, 'rev-parse', 'origin/main'), held);
  assert.equal(git(e.dir, 'rev-parse', 'main~1'), held);
  assert.equal(git(e.dir, 'log', '-1', '--format=%s', 'main~1'), `${greet}: greet the visitor`);
  assert.notEqual(git(e.dir, 'rev-parse', 'main'), local);
  assert.equal(git(e.dir, 'log', '-1', '--format=%s', 'main'), 'say goodbye');
}));
