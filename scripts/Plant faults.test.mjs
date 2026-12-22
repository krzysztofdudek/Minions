import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT = fileURLToPath(new URL('./Plant faults.mjs', import.meta.url));

const PRODUCT = `export class Refusal extends Error {}
export function take(n) {
  if (n < 0) {
    throw new Refusal('below zero');
  }
  return n;
}
export function name(n) {
  if (typeof n !== 'string') {
    throw new Refusal('not a name');
  }
  return n;
}
export function twice(n) {
  return n * 2;
}
`;

const head = (helper) => `import { test } from 'node:test';
import assert from 'node:assert/strict';
import { name, take, twice } from '../lib.mjs';
import { refused } from './${helper}';
`;
const KEPT = "test('a name that is no text is refused', () => {\n  refused(() => name(1), /not a name/);\n  assert.equal(name('a'), 'a');\n});\n";
const OLD = `${head('old helper.mjs')}test('a number below zero is refused', () => {
  refused(() => take(-1), /below zero/);
  assert.equal(take(1), 1);
  assert.equal(twice(2), 4);
});
${KEPT}`;
// the reworked file: one test stays green for another reason (its own refusal of the input, not the product's) and one assertion is gone
const NEW = `${head('new helper.mjs')}test('a number below zero is refused', () => {
  refused(() => { if (-1 < 0) throw new Error('below zero'); take(-1); }, /below zero/);
  assert.equal(take(1), 1);
});
${KEPT}`;
const HELPER = "import assert from 'node:assert/strict';\nexport const refused = (run, why) => assert.throws(run, why);\n";

function repository(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plant-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const write = (file, text) => {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), text);
  };
  const git = (...args) => assert.equal(spawnSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@localhost', ...args]).status, 0, args.join(' '));
  write('lib.mjs', PRODUCT);
  write('tests/old helper.mjs', HELPER);
  write('tests/take.test.mjs', OLD);
  git('init', '-q', '-b', 'main');
  git('add', '-A');
  git('commit', '-q', '-m', 'old');
  return { dir, write };
}

const plant = (dir, ...args) => {
  const env = { ...process.env, TMPDIR: path.join(dir, '..', `${path.basename(dir)}-tmp`) };
  delete env.NODE_TEST_CONTEXT;
  fs.mkdirSync(env.TMPDIR);
  try {
    const run = spawnSync(process.execPath, [SCRIPT, ...args], { cwd: dir, env, encoding: 'utf8' });
    return { ...run, left: fs.readdirSync(env.TMPDIR).filter((f) => f.startsWith('faults-')) };
  } finally {
    fs.rmSync(env.TMPDIR, { recursive: true, force: true });
  }
};

test('a test that stays green for another reason and a lost assertion are named, and the run exits 1', (t) => {
  const { dir, write } = repository(t);
  write('tests/new helper.mjs', HELPER);
  write('tests/behaviour/take.test.mjs', NEW.replaceAll("'../", "'../../").replace("'./new helper.mjs'", "'../new helper.mjs'"));
  fs.rmSync(path.join(dir, 'tests/take.test.mjs'));
  fs.rmSync(path.join(dir, 'tests/old helper.mjs'));
  const run = plant(dir, 'tests/behaviour/take.test.mjs', '--lanes', '2');
  assert.equal(run.status, 1, run.stdout + run.stderr);
  assert.match(run.stdout, /\(was tests\/take\.test\.mjs\)/);
  assert.match(run.stdout, /^lost: "a number below zero is refused" stays green in the new version: lib\.mjs:4, a refusal is dropped$/m);
  assert.doesNotMatch(run.stdout, /lost: "a name that is no text is refused"/);
  assert.match(run.stdout, /^lost: the new version runs 4 assertions, the old one ran 5$/m);
  assert.match(run.stdout, /^old: 2 tests, 5 assertions, \d+\.\d s, \d+ git starts$/m);
  assert.match(run.stdout, /^new: 2 tests, 4 assertions, \d+\.\d s, \d+ git starts$/m);
  assert.deepEqual(run.left, []);
  assert.equal(fs.readFileSync(path.join(dir, 'lib.mjs'), 'utf8'), PRODUCT);
});

test('a file left as it was loses nothing and exits 0', (t) => {
  const { dir } = repository(t);
  const run = plant(dir, 'tests/take.test.mjs', '--lanes', '2');
  assert.equal(run.status, 0, run.stdout + run.stderr);
  assert.match(run.stdout, /nothing the old version caught is missed/);
  assert.doesNotMatch(run.stdout, /^lost/m);
});

test('a test that no fault turned red is named', (t) => {
  const { dir, write } = repository(t);
  write('tests/take.test.mjs', `${OLD}test('a number is doubled', () => {\n  assert.equal(twice(3), 6);\n});\n`);
  const run = plant(dir, 'tests/take.test.mjs', '--lanes', '2');
  assert.equal(run.status, 0, run.stdout + run.stderr);
  assert.match(run.stdout, /^no fault turned red: "a number is doubled"$/m);
  assert.doesNotMatch(run.stdout, /no fault turned red: "a number below zero is refused"/);
});

test('fewer assertions alone exit 1', (t) => {
  const { dir, write } = repository(t);
  write('tests/take.test.mjs', OLD.replace("  assert.equal(twice(2), 4);\n", ''));
  const run = plant(dir, 'tests/take.test.mjs', '--lanes', '2');
  assert.equal(run.status, 1, run.stdout + run.stderr);
  assert.match(run.stdout, /^lost: the new version runs 4 assertions, the old one ran 5$/m);
  assert.doesNotMatch(run.stdout, /stays green/);
});

test('a file that is red without any fault and a call without a file are not compared', (t) => {
  const { dir, write } = repository(t);
  write('tests/take.test.mjs', OLD.replace('4);', '5);'));
  const red = plant(dir, 'tests/take.test.mjs', '--lanes', '1');
  assert.equal(red.status, 2, red.stdout + red.stderr);
  assert.match(red.stderr, /is not green without any fault: "a number below zero is refused"/);
  assert.equal(plant(dir).status, 2);
});

const READY = "export function ready(n) {\n  if (n === 1) return 'yes';\n  return 'no';\n}\n";
const READY_HEAD = "import { test } from 'node:test';\nimport assert from 'node:assert/strict';\nimport { ready } from '../lib.mjs';\n";
const SAYS_YES = "test('says yes', () => { assert.equal(ready(1), 'yes'); });\n";
const EMPTY = "test('empty', () => {});\n";

function ready(t, was, now = was) {
  const { dir, write } = repository(t);
  write('lib.mjs', READY);
  write('tests/ready.test.mjs', `${READY_HEAD}${was}`);
  assert.equal(spawnSync('git', ['-C', dir, 'add', '-A']).status, 0);
  assert.equal(spawnSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@localhost', 'commit', '-q', '-m', 'ready']).status, 0);
  write('tests/ready.test.mjs', `${READY_HEAD}${now}`);
  return plant(dir, 'tests/ready.test.mjs', '--lanes', '2');
}

test('a test that did not run because the file did not load or ended early is not turned red by the fault', (t) => {
  for (const first of ["if (ready(1) !== 'yes') throw new Error('no board');\n", "test('first', () => { if (ready(1) !== 'yes') process.exit(1); });\n"]) {
    const run = ready(t, `${first}${SAYS_YES}${EMPTY}`);
    assert.equal(run.status, 0, run.stdout + run.stderr);
    assert.match(run.stdout, /^no fault turned red: "empty"$/m);
    assert.match(run.stdout, /^compared nothing under lib\.mjs:2, === turned into !==: all \d tests$/m);
    assert.match(run.stdout, /^nothing the old version caught is missed in what was compared: 1 of 1 faults left some tests uncompared$/m);
  }
});

test('the tests behind one that waits for what a fault broke still run and are compared', (t) => {
  const waits = "test('waits', async () => { while (ready(1) !== 'yes') await new Promise((r) => setTimeout(r, 50)); });\n";
  const run = ready(t, `${waits}${SAYS_YES}${EMPTY}`, `${waits}test('says yes', () => { ready(1); assert.ok(true); });\n${EMPTY}`);
  assert.equal(run.status, 1, run.stdout + run.stderr);
  assert.match(run.stdout, /^lost: "says yes" stays green in the new version: lib\.mjs:2, === turned into !==$/m);
  assert.match(run.stdout, /^no fault turned red: "empty"$/m);
  assert.doesNotMatch(run.stdout, /compared nothing/);
});

test('a run that is cut keeps what ran before and compares nothing for the rest', (t) => {
  const loops = "test('loops', async () => { await new Promise((r) => setTimeout(r, 500)); while (ready(1) !== 'yes'); });\n";
  const run = ready(t, `${SAYS_YES}${loops}${EMPTY}`);
  assert.equal(run.status, 0, run.stdout + run.stderr);
  assert.match(run.stdout, /faults planted, 1 caught by the old version$/m);
  assert.match(run.stdout, /^compared nothing under lib\.mjs:2, === turned into !==: "loops", "empty"$/m);
  assert.match(run.stdout, /^no fault turned red: "loops"\nno fault turned red: "empty"$/m);
});
