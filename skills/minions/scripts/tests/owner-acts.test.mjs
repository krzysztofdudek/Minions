import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, git, jsonWhenWhole, SCRIPT } from './helpers.mjs';

const wtOf = (out) => out.match(/^B\d+ open: .* · (.+)$/m)[1];
const ADD = ['add', 'menu', '--c', '[run] green', '--area', 'ui', '--words', 'The menu shows.'];

function setup(e) {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  e.ok(['add', 'one', '--c', 'works', '--area', 'a', '--words', 'w']);
}

function refused(e, args, opts, who) {
  const before = e.events().length;
  const r = e.run(args, opts);
  assert.equal(r.code, 1, r.all);
  assert.match(r.err, new RegExp(`is the owner's: this call comes from ${who}, an agent of this board, .*; nothing is recorded$`, 'm'));
  assert.match(r.err, /^do: ask him: .* ask "<one question>\?" /m);
  assert.doesNotMatch(r.err, /the owner's exact words/);
  assert.equal(e.events().length, before, 'nothing is recorded');
}

test('an act with the owner\'s words is refused from a worker\'s checkout or environment with nothing recorded, and recorded from the console', withEnv({}, (e) => {
  setup(e);
  const wt = wtOf(e.ok(['dispatch', '1']));
  const sub = path.join(wt, 'deep');
  fs.mkdirSync(sub);
  const elsewhere = path.join(e.base, 'elsewhere');
  fs.mkdirSync(elsewhere);
  refused(e, ADD, { cwd: wt }, 'w1');
  refused(e, ADD, { cwd: sub }, 'w1');
  refused(e, [...ADD, '--by', 'console', '--root', e.dir], { cwd: wt }, 'w1');
  refused(e, ADD, { env: { MINIONS_BY: 'w1' } }, 'w1');
  refused(e, [...ADD, '--by', 'lead'], { env: { MINIONS_BY: 'w1' } }, 'w1');
  const writer = e.events()[0].id.split('.')[0];
  refused(e, ADD, { env: { MINIONS_AGENT: `${writer}-A7`, MINIONS_BY: 'lead', MINIONS_ROOT: e.dir }, cwd: elsewhere }, 'A7');
  refused(e, ['accept', '1'], { cwd: wt }, 'w1');
  refused(e, ['engine', 'on', '--words', 'drive'], { cwd: wt }, 'w1');
  refused(e, ['dispatch', '1', '--words', 'w'], { cwd: wt }, 'w1');

  e.ok(ADD);
  e.ok(ADD.with(1, 'menu two'), { env: { MINIONS_BY: 'console' } });
  const added = e.events().filter((x) => x.do === 'card.add' && x.title.startsWith('menu'));
  assert.deepEqual(added.map((x) => [x.by, x.via, x.words]), [['owner', 'lead', 'The menu shows.'], ['owner', 'console', 'The menu shows.']]);
}));

test('an agent still files in its own name, and plays the owner on a board it made for a proof', withEnv({}, (e) => {
  setup(e);
  const wt = wtOf(e.ok(['dispatch', '1']));
  e.ok(['add', 'seen on the way', '--plain', 'A reader would lose a page.', '--c', 'fixed'], { cwd: wt });
  assert.equal(e.events().at(-1).by, 'w1');
  const before = e.events().length;
  const own = path.join(e.base, 'proof');
  fs.mkdirSync(own);
  const writer = e.events()[0].id.split('.')[0];
  const env = { MINIONS_AGENT: `${writer}-A1`, MINIONS_BY: 'w1', MINIONS_ROOT: e.dir };
  e.ok(['init', 'a proof', '--words', 'go', '--root', own], { cwd: wt, env });
  e.ok([...ADD, '--root', own], { cwd: wt, env });
  assert.match(e.ok(['list', 'cards', '--root', own], { cwd: wt, env }), /menu/);
  assert.equal(e.events().length, before, 'the real board is untouched');
}));

test('the checkout of a lead or a worker in another program\'s session is known once it reads its brief; a person who reads the same brief stays the console', withEnv({}, (e) => {
  setup(e);
  const linked = (name) => {
    const dir = path.join(e.base, name);
    git(e.dir, 'worktree', 'add', '-q', '--detach', dir);
    return dir;
  };
  const agent = linked('session');
  const person = linked('person');
  e.ok(['dispatch', '1']);
  e.ok(['brief', 'B1', '--raised'], { cwd: agent });
  e.ok(['brief', 'B1'], { cwd: person });
  refused(e, ADD, { cwd: agent }, 'B1');
  e.ok(ADD, { cwd: person });
  e.ok(['brief', 'B1', '--raised']);
  e.ok(ADD.with(1, 'menu two'));
}));

test('a lead the engine started cannot act as the owner, though it is named lead as the console is', withEnv({}, async (e) => {
  setup(e);
  const seen = path.join(e.base, 'seen.json');
  const stuck = script(e, 'stuck.mjs', `import { spawnSync } from 'node:child_process';
spawnSync(process.execPath, [${JSON.stringify(SCRIPT)}, 'report', 'B1', '-'], { input: JSON.stringify({ cards: { 1: { state: 'stuck', question: 'Which database?' } } }) });
`);
  const lead = script(e, 'lead.mjs', `import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
const r = spawnSync(process.execPath, [${JSON.stringify(SCRIPT)}, ...${JSON.stringify(ADD)}], { encoding: 'utf8' });
fs.writeFileSync(${JSON.stringify(seen)}, JSON.stringify({ code: r.status, err: r.stderr, by: process.env.MINIONS_BY }));
`);
  e.ok(['set', 'runner.worker.cmd', `${stuck} {prompt}`, '--words', 'w']);
  e.ok(['set', 'runner.lead.cmd', `${lead} {prompt}`, '--words', 'w']);
  e.ok(['engine', 'on', '--words', 'drive']);
  const end = Date.now() + 60000;
  while (!fs.existsSync(seen) && Date.now() < end) {
    e.ok(['_engine', '--once']);
    await new Promise((r) => setTimeout(r, 200));
  }
  const got = await jsonWhenWhole(seen, 'the lead did not start');
  assert.equal(got.by, 'lead');
  assert.equal(got.code, 1, got.err);
  assert.match(got.err, /this call comes from A\d+, an agent of this board/);
  assert.ok(!e.events().some((x) => x.title === 'menu'));
}));

test('the worker\'s brief says a proof that needs a board makes its own', withEnv({}, (e) => {
  setup(e);
  e.ok(['dispatch', '1']);
  const brief = e.ok(['brief', 'B1']);
  assert.match(brief, /A proof that needs a board makes its own, never this one: --root <temporary folder> on every command\./);
}));
