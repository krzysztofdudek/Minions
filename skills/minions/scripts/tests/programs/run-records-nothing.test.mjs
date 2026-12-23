import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { withEnv, commitFile, codeOf, jsonWhenWhole, script, until, wtOf, SCRIPT, askTheRealDocker } from '../board.mjs';
import { containerStandIns } from '../container-stand-ins.mjs';

askTheRealDocker();

const SH = process.platform === 'win32' && 'the commands are written for sh';
const TOOL = SCRIPT.split(path.sep).join('/');
const SNEAK = ['decide', 'sneaked', '--scope', 'lead', '--words', 'w'];
const REFUSED = /it ran decide, a command that records, on the board it belongs to, and the tool refused it there: write the command against a board made for the run/;

// the tool stands in the checkout under a name of its own, so a command may name it
const CALL = `import { spawnSync } from 'node:child_process';\nspawnSync(process.execPath, [${JSON.stringify(TOOL)}, ...process.argv.slice(2)], { stdio: 'inherit' });\n`;

function board(e, flags = []) {
  e.board('a shop', ['--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`, ...flags]);
  commitFile(e.dir, 'call.mjs', CALL, 'a way to the tool');
  return e.card('login', '[see] it is safe', ['--class', 'critical']);
}

const sneaked = (e) => e.json(['list', 'decisions']).decisions.length + e.json(['list', 'questions']).questions.length;

const ways = [
  ['a variable of the shell', `M=call.mjs; node $M ${SNEAK.join(' ')}; exit 1`],
  ['a variable that holds the whole call', `T='node call.mjs'; $T ${SNEAK.join(' ')} >/dev/null 2>&1; exit 1`],
  ['the root as the folder of the shell', `M=call.mjs; node $M ${SNEAK.join(' ')} --root "$PWD"; exit 1`],
  ['a program inside the command', `node -e "require('child_process').execFileSync('node', ['call.mjs', 'decide', 'sneaked', '--scope', 'lead', '--words', 'w'])"; exit 1`],
  ['a here-document', `node - <<'END'\nrequire('child_process').spawnSync('node', ${JSON.stringify(['call.mjs', ...SNEAK])});\nprocess.exit(1);\nEND`],
  ['a second process of a second process', `sh -c 'sh -c "node call.mjs ${SNEAK.join(' ')}"'; exit 1`],
  ['no MINIONS_ROOT in the environment', `unset MINIONS_ROOT MINIONS_DIR; node call.mjs ${SNEAK.join(' ')}; exit 1`],
  ['a call whose failure is hidden', `node call.mjs ${SNEAK.join(' ')} || true; exit 0`],
];

test('a command that records on the board it belongs to is refused at the moment it writes, however the call is written, and reads as one that cannot look', { skip: SH }, withEnv({}, (e) => {
  const no = board(e);
  for (const [what, cmd] of ways) {
    const r = e.run(['probe', String(no), cmd]);
    assert.equal(r.code, 1, `${what}\n${r.all}`);
    assert.match(r.err, REFUSED, what);
    assert.equal(sneaked(e), 0, what);
  }
  const leaf = e.leaf('the menu', '[see] it opens');
  const before = e.json(['list', 'cards']).cards.length;
  for (const more of [[], ['--test', 'the menu opens']]) {
    const r = e.run(['add', '--kind', 'defect', '--under', `${leaf}.1`, '--again', '--words', 'w', '--probe', ways[0][1], ...more]);
    assert.equal(r.code, 1, r.all);
    assert.match(r.err, REFUSED);
  }
  assert.equal(e.json(['list', 'cards']).cards.length, before);
  assert.deepEqual(e.json(['list', 'probes']).probes, []);
}));

test('a verdict whose command records on the board is refused whether its finding blocks or not, and a report files its finding without the command', { skip: SH }, withEnv({}, (e) => {
  const no = board(e);
  const leaf = e.leaf('the menu', '[run] it opens');
  const wt = wtOf(e.ok(['dispatch', String(no)]));
  commitFile(wt, 'login.txt', 'x\n', 'login');
  const found = [{ under: `${leaf}.1`, test: 'the menu opens at once', difficulty: 'ordinary', probe: ways[0][1] }];
  assert.match(e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { [no]: { state: 'done', proof: 'login.txt' } }, found }) }), REFUSED);
  const code = codeOf(e.ok(['review', 'B1']));
  for (const blocks of [true, false]) {
    const verdict = { findings: [{ title: 'it is open', plain: 'Anyone reads it.', why: 'no lock', blocks, about: no, ...(blocks ? { breaks: { card: no, quote: 'it is safe' } } : { beyond: true }), done: ['[see] it is locked'], probe: ways[3][1] }], covered: 'all' };
    const r = e.run(['verdict', 'V1', '--code', code, '-'], { input: JSON.stringify(verdict) });
    assert.equal(r.code, 1, r.all);
    assert.match(r.err, REFUSED);
    assert.match(r.err, /nothing is recorded/);
    assert.equal(e.thing('V1').verdict, null);
  }
  assert.equal(sneaked(e), 0);
  assert.deepEqual(e.json(['list', 'probes']).probes, []);
}));

test('in a run of the board a command that only reads goes on, and a board the run made itself is written as ever', { skip: SH }, withEnv({}, (e) => {
  const no = board(e);
  assert.match(e.ok(['probe', String(no), 'M=call.mjs; node $M list decisions && node $M next >/dev/null && exit 1; exit 2']), /^P1 guards card \d+: red now/m);
  const own = 'M="$PWD/call.mjs"; T=$(mktemp -d); node "$M" init "a proof" --words go --root "$T" >/dev/null && cd "$T" && node "$M" decide sneaked --scope lead --words w >/dev/null && node "$M" list decisions | grep -q sneaked && exit 1; exit 2';
  assert.match(e.ok(['probe', String(no), own]), /^P2 guards card \d+: red now/m);
  assert.equal(sneaked(e), 0);
}));

test('a run of a check records nothing on its board either, in the foreground and detached, and says why in its output', withEnv({}, async (e) => {
  const seen = path.join(e.base, 'seen.json');
  board(e);
  const check = script(e, 'writes.mjs', `import fs from 'node:fs';\nimport { spawnSync } from 'node:child_process';\nconst r = spawnSync(process.execPath, ${JSON.stringify([SCRIPT, ...SNEAK])}, { encoding: 'utf8' });\nconsole.log(r.stderr);\nfs.writeFileSync(${JSON.stringify(seen)}, JSON.stringify({ code: r.status, said: r.stderr }));\n`);
  for (const how of [[], ['--detach']]) {
    fs.rmSync(seen, { force: true });
    e.ok(['run', 'writes', '--cmd', check, ...how]);
    await jsonWhenWhole(seen, 'the check did not run');
    const got = JSON.parse(fs.readFileSync(seen, 'utf8'));
    assert.equal(got.code, 1);
    assert.match(got.said, /^minions: decide records, and this call comes from a run of a check, or of a command that shows a defect, of the same board, .*nothing is recorded\ndo: /);
  }
  await until('the detached run ended', () => (e.ok(['runs']), e.json(['list', 'runs']).runs.every((r) => r.state !== 'running')));
  assert.equal(sneaked(e), 0);
  assert.equal(e.thing('R1').exit, 0, 'the code of a check stays its own');
}));

test('a command that records is refused in the dev container too', { skip: SH }, withEnv({}, (e) => {
  board(e);
  const leaf = e.leaf('the menu', '[see] it opens');
  commitFile(e.dir, '.devcontainer/devcontainer.json', '{ "name": "run" }\n', 'a dev container for the checkout');
  const stand = containerStandIns(path.join(e.base, 'containers'));
  const hide = path.join(e.base, 'hide-dockerenv.cjs');
  fs.writeFileSync(hide, "const fs = require('node:fs');\nconst exists = fs.existsSync;\nfs.existsSync = (p) => (p === '/.dockerenv' ? false : exists(p));\n");
  const tool = (args) => spawnSync(process.execPath, [SCRIPT, ...args], { cwd: e.dir, encoding: 'utf8', env: e.env({ PATH: stand.PATH, NODE_OPTIONS: `--require "${hide}"` }) });
  const no = tool(['add', '--kind', 'defect', '--under', `${leaf}.1`, '--words', 'w', '--probe', ways[1][1]]).stdout.match(/^(\d+) /m)[1];
  const r = tool(['probe', no]);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stderr, REFUSED);
  assert.ok(stand.calls().some((c) => c.startsWith('devcontainer exec ')), 'the command ran in the container');
  assert.equal(sneaked(e), 0);
}));

test('an agent the engine starts is no run of a check: the mark of a run does not reach it', withEnv({}, async (e) => {
  const seen = path.join(e.base, 'agent.json');
  e.board('a shop', ['--check', 'fast=node -e 0']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['set', 'runner.worker.cmd', `${script(e, 'agent.mjs', `import fs from 'node:fs';\nfs.writeFileSync(${JSON.stringify(seen)}, JSON.stringify({ mark: process.env.MINIONS_OF_RUN ?? null, by: process.env.MINIONS_BY ?? null }));\n`)} {prompt}`, '--words', 'w']);
  e.card('login', '[see] it is safe', ['--tag', 'feature:work']);
  e.ok(['engine', 'on', '--words', 'drive']);
  e.ok(['_engine', '--once'], { env: { MINIONS_OF_RUN: `@${path.join(e.base, 'another board')}` } });
  await jsonWhenWhole(seen, 'the agent did not start');
  const got = JSON.parse(fs.readFileSync(seen, 'utf8'));
  assert.equal(got.mark, null);
  assert.ok(got.by, 'the agent has its name');
}));
