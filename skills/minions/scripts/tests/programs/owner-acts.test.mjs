import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, git, makeRepo, commitFile, jsonWhenWhole, SCRIPT, wtOf, parts } from '../board.mjs';

const ADD = ['add', 'menu', '--result', 'record', '--c', '[run] green', '--area', 'ui', '--words', 'The menu shows.'];
// the acts recorded with these words of his, with the way each came in
const spoken = (e, words) => e.state().record.filter((x) => x.by === 'owner' && x.words === words).map((x) => x.via).sort();
const column = (e, no) => e.json(['show', no]).column;
// this machine's name in the record, as an answer's own entry carries it
function writerOf(e) {
  e.ok(['ask', '--scope', 'once', 'who am I?', ...parts()]);
  const q = e.json(['list', 'questions']).questions.at(-1).label;
  e.ok(['answer', q, '--read', 'rule', '--words', 'me']);
  return e.json(['show', q]).answer.id.split('.')[0];
}

function setup(e) {
  e.board('the goal', ['--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  return String(e.card('one', '[see] works', ['--tag', 'feature:work', '--area', 'a', '--words', 'w']));
}

function refused(e, args, opts, who) {
  let r;
  assert.equal(e.wrote(() => { r = e.run(args, opts); }), false, 'nothing is recorded');
  assert.equal(r.code, 1, r.all);
  assert.match(r.err, new RegExp(`is the owner's: this call comes from ${who}, an agent of this board, .*; nothing is recorded$`, 'm'));
  assert.match(r.err, /^do: go on with everything else; name what needs this act of his as waiting on him in what you hand in, and it stops nothing else\. /m);
  assert.doesNotMatch(r.err, /ask him|minions ask/);
  assert.doesNotMatch(r.err, /the owner's exact words/);
}

test('an act with the owner\'s words is refused from a worker\'s checkout or environment with nothing recorded, and recorded from the console', withEnv({}, (e) => {
  const one = setup(e);
  const wt = wtOf(e.ok(['dispatch', one]));
  const sub = path.join(wt, 'deep');
  fs.mkdirSync(sub);
  const elsewhere = path.join(e.base, 'elsewhere');
  fs.mkdirSync(elsewhere);
  refused(e, ADD, { cwd: wt }, 'w1');
  refused(e, ADD, { cwd: sub }, 'w1');
  refused(e, [...ADD, '--by', 'console', '--root', e.dir], { cwd: wt }, 'w1');
  refused(e, ADD, { env: { MINIONS_BY: 'w1' } }, 'w1');
  refused(e, [...ADD, '--by', 'lead'], { env: { MINIONS_BY: 'w1' } }, 'w1');
  const writer = writerOf(e);
  refused(e, ADD, { env: { MINIONS_AGENT: `${writer}-A7`, MINIONS_BY: 'lead', MINIONS_ROOT: e.dir }, cwd: elsewhere }, 'A7');
  let accept;
  assert.equal(e.wrote(() => { accept = e.run(['accept', one], { cwd: wt }); }), false, 'nothing is recorded');
  assert.equal(accept.code, 1);
  assert.match(accept.err, /^minions: accepting cards is the console's: this call comes from w1, an agent of this board, .*; nothing is recorded$/m);
  refused(e, ['engine', 'on', '--words', 'drive'], { cwd: wt }, 'w1');
  refused(e, ['dispatch', one, '--words', 'w'], { cwd: wt }, 'w1');

  const added = [e.ok(ADD), e.ok(ADD.with(1, 'menu two'), { env: { MINIONS_BY: 'console' } })].map((out) => out.match(/^(\d+) /m)[1]);
  assert.deepEqual(added.map((no) => e.json(['show', no]).by), ['owner', 'owner']);
  assert.deepEqual(spoken(e, 'The menu shows.'), ['console', 'lead']);
}));

test('an agent still files in its own name, and plays the owner on a board it made for a proof', withEnv({}, (e) => {
  const one = setup(e);
  const wt = wtOf(e.ok(['dispatch', one]));
  const writer = writerOf(e);
  const seen = e.ok(['add', 'seen on the way', '--result', 'record', '--plain', 'A reader would lose a page.', '--c', 'fixed'], { cwd: wt }).match(/^(\d+) /m)[1];
  assert.equal(e.json(['show', seen]).by, 'w1');
  const before = e.state().n;
  const own = path.join(e.base, 'proof');
  fs.mkdirSync(own);
  const env = { MINIONS_AGENT: `${writer}-A1`, MINIONS_BY: 'w1', MINIONS_ROOT: e.dir };
  e.ok(['init', 'a proof', '--words', 'go', '--root', own], { cwd: wt, env });
  e.ok([...ADD, '--root', own], { cwd: wt, env });
  assert.match(e.ok(['list', 'cards', '--root', own], { cwd: wt, env }), /menu/);
  assert.equal(e.state().n, before, 'the real board is untouched');
}));

test('the checkout of a lead or a worker in another program\'s session is known once it reads its brief; a person who reads the same brief stays the console', withEnv({}, (e) => {
  const one = setup(e);
  const linked = (name) => {
    const dir = path.join(e.base, name);
    git(e.dir, 'worktree', 'add', '-q', '--detach', dir);
    return dir;
  };
  const agent = linked('session');
  const person = linked('person');
  e.ok(['dispatch', one]);
  e.ok(['brief', 'B1', '--raised'], { cwd: agent });
  e.ok(['brief', 'B1'], { cwd: person });
  refused(e, ADD, { cwd: agent }, 'B1');
  e.ok(ADD, { cwd: person });
  e.ok(['brief', 'B1', '--raised']);
  e.ok(ADD.with(1, 'menu two'));
}));

test('an agent the engine started cannot act as the owner, though it names itself lead as the console is', withEnv({}, async (e) => {
  setup(e);
  const seen = path.join(e.base, 'seen.json');
  const agent = script(e, 'agent.mjs', `import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
const r = spawnSync(process.execPath, [${JSON.stringify(SCRIPT)}, ...${JSON.stringify(ADD)}], { encoding: 'utf8', env: { ...process.env, MINIONS_BY: 'lead' } });
fs.writeFileSync(${JSON.stringify(seen)}, JSON.stringify({ code: r.status, err: r.stderr, agent: process.env.MINIONS_AGENT }));
`);
  e.ok(['set', 'runner.worker.cmd', `${agent} {prompt}`, '--words', 'w']);
  e.ok(['engine', 'on', '--words', 'drive']);
  const end = Date.now() + 60000;
  while (!fs.existsSync(seen) && Date.now() < end) {
    e.round();
    await new Promise((r) => setTimeout(r, 200));
  }
  const got = await jsonWhenWhole(seen, 'the agent did not start');
  assert.ok(got.agent, 'the engine marks the agent it starts');
  assert.equal(got.code, 1, got.err);
  assert.match(got.err, /this call comes from A\d+, an agent of this board/);
  assert.ok(!e.json(['list', 'cards']).cards.some((c) => c.title === 'menu'));
  e.ok(ADD);
}));

test('the worker\'s brief says a proof that needs a board makes its own', withEnv({}, (e) => {
  const one = setup(e);
  e.ok(['dispatch', one]);
  const brief = e.ok(['brief', 'B1']);
  assert.match(brief, /A proof that needs a board makes its own, never this one: --root <temporary folder> on every command\./);
}));

test('the main checkout of a repository whose card was worked in place takes the owner\'s words after its review', withEnv({}, (e) => {
  const product = path.join(e.base, 'product');
  makeRepo(product);
  setup(e);
  e.ok(['repo', 'add', 'product', product]);
  const two = String(e.card('two', '[see] works', ['--tag', 'feature:work', '--area', 'b', '--repo', 'product', '--class', 'critical', '--words', 'w']));
  const there = { cwd: product };
  const root = ['--root', e.dir];
  e.ok(['dispatch', two, '--here', ...root], there);
  commitFile(product, 'two.txt', 'two\n', `${two}: two`);
  e.ok(['report', 'B1', '--done', 'all', ...root], there);
  e.ok(['review', 'B1', ...root], there);
  e.ok([...ADD, ...root], there);
}));

test('the owner\'s pick on a question about his tick ticks the card or the tag, or sends the card back', withEnv({}, (e) => {
  setup(e);
  const ask = (flags) => e.ok(['ask', 'Is this what you wanted?', '--context', 'It is finished.', '--option', 'yes => it is finished', '--option', 'no => it goes back', '--recommend', '1', '--because', 'it does what you asked', ...flags]);
  const flagsFor = (what) => {
    const cmd = e.json(['next']).moves.map((x) => x.cmd).find((x) => x?.includes(` ${what} `));
    assert.ok(cmd, `no move asks about ${what}`);
    return [...[...cmd.matchAll(/--act "([^"]+)"/g)].flatMap((x) => ['--act', x[1]]), ...what.split(' ')];
  };
  const [page, letter] = ['page', 'letter'].map((title) => String(e.matter(title, ['--c', '[owner] it looks right', '--area', 'b', '--words', 'w'])));
  e.ok(['done', page, letter, '--note', 'made', '--words', 'done']);
  const yes = flagsFor(`--blocks ${page}`);
  assert.deepEqual(yes.slice(0, 4), ['--act', `1 tick ${page}`, '--act', `2 return ${page}`]);
  ask(yes);
  ask(flagsFor(`--blocks ${letter}`));
  e.ok(['answer', 'Q1', '--pick', '1', '--words', 'yes']);
  e.ok(['answer', 'Q2', '--pick', '2', '--words', 'no']);
  assert.equal(column(e, page), 'done');
  assert.match(e.ok(['show', page]), /ticked by the owner/);
  assert.equal(e.ok(['show', letter]).match(/^returned by the owner: /gm)?.length, 1);
  assert.equal(column(e, letter), 'ready');
  assert.doesNotMatch(e.ok(['next']), /waits for the owner's tick/);
  const part = String(e.matter('part', ['--c', 'works', '--area', 'b', '--tag', 'rel', '--words', 'w']));
  e.ok(['done', part, '--note', 'made', '--words', 'done']);
  e.ok(['tag', 'rel', '--title', 'Release', '--c', '[owner] it ships', '--words', 'w']);
  ask(flagsFor('--tag rel'));
  e.ok(['answer', 'Q3', '--pick', '1', '--words', 'ship it']);
  assert.equal(e.owner().words.filter((w) => w.words === 'ship it').length, 1);
  assert.ok(e.json(['filed', '--all']).sentences.some((w) => w.words === 'ship it' && /tick/.test(JSON.stringify(w))));
  assert.doesNotMatch(e.ok(['next']), /waits for the owner's tick/);
}));
