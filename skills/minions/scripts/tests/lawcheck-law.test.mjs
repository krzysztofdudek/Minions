import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { git, tmpDir } from './helpers.mjs';

// Lawcheck needs Node 24: the dev container installs it beside its Node 22, and CI runs this file in a job of its own with Node 24
const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');
const RULES = path.join(REPO, '.lawcheck', 'rules');

function lawcheck(cwd, args) {
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  delete env.NODE_OPTIONS;
  const r = spawnSync('lawcheck', args, { cwd, env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.error) throw new Error(`lawcheck cannot start: ${r.error.message}; install Lawcheck 0.1.0 under Node 24 (the dev container has it)`);
  return { code: r.status, out: r.stdout, err: r.stderr };
}

function json(r) {
  try {
    return JSON.parse(r.out);
  } catch {
    throw new Error(`lawcheck answered ${r.code} with no JSON:\n${r.out}\n${r.err}`);
  }
}

const errorsOf = (r) => json(r).findings.filter((f) => f.severity === 'error').map((f) => `${f.rule ?? f.code} ${f.file}`).sort();

const rulesOfLaw = () => fs.readFileSync(path.join(REPO, '.lawcheck', 'law.yaml'), 'utf8').match(/^rules:\n((?: {2}.*\n|\n)*)/m)[1].split('\n').flatMap((line) => line.match(/^ {2}([\w-]+):/)?.[1] ?? []).sort();

const BREACHES = {
  'english-only': ['skills/minions/scripts/lib/planted-words.mjs', "export const word = 'zażółć';\n"],
  'one-clock': ['skills/minions/scripts/lib/planted-clock.mjs', 'export const at = Date.now();\n'],
  'built-ins-only': ['skills/minions/scripts/lib/planted-import.mjs', "import pad from 'left-pad';\nexport default pad;\n"],
  'known-place': ['notes.txt', 'notes left behind\n'],
};

let copy;

function plant(file, text) {
  fs.mkdirSync(path.dirname(path.join(copy, file)), { recursive: true });
  fs.writeFileSync(path.join(copy, file), text);
  return file;
}

before(() => {
  copy = tmpDir('lawcheck-law-');
  for (const file of git(REPO, 'ls-files', '-z').split('\0').filter(Boolean)) {
    fs.mkdirSync(path.dirname(path.join(copy, file)), { recursive: true });
    fs.copyFileSync(path.join(REPO, file), path.join(copy, file));
  }
  git(copy, 'init', '-q', '-b', 'main');
  git(copy, 'add', '-A');
  git(copy, 'commit', '-q', '-m', 'the repository as it is');
});

after(() => {
  if (copy) fs.rmSync(copy, { recursive: true, force: true });
});

test('the repository passes its Lawcheck law, and a change that breaks one of its four rules fails it', () => {
  // the change a CI job gives in LAWCHECK_BASE, else the last commit with what is not committed yet
  const base = process.env.LAWCHECK_BASE || 'HEAD^';
  const whole = lawcheck(REPO, ['check', '--full', '--base', base, '--json']);
  assert.equal(whole.code, 0, `lawcheck check --full --base ${base} fails on the repository:\n${whole.out}\n${whole.err}`);
  assert.equal(json(whole).result, 'pass');

  const breaches = Object.fromEntries(Object.entries(BREACHES).map(([rule, [file, text]]) => [rule, plant(file, text)]));
  for (const [rule, file] of Object.entries(breaches)) {
    const tried = lawcheck(copy, ['try', rule, file, '--json']);
    assert.equal(tried.code, 1, `lawcheck try ${rule} ${file} does not fail:\n${tried.out}\n${tried.err}`);
    assert.equal(json(tried).summary.findings, 1, `lawcheck try ${rule} ${file}:\n${tried.out}`);
  }
  const change = lawcheck(copy, ['check', '--base', 'HEAD', '--json']);
  assert.equal(change.code, 1, `a change with the planted breaches passes:\n${change.out}\n${change.err}`);
  assert.deepEqual(errorsOf(change), Object.entries(breaches).map(([rule, file]) => `${rule} ${file}`).sort());
});

test('the Lawcheck law fails a change that makes one part of the repository use another it does not use today, and no rule of it calls a model', () => {
  const uses = [
    plant('skills/minions/scripts/lib/planted-use.mjs', "import '../tests/helpers.mjs';\n"),
    plant('scripts/planted-use.mjs', "import '../skills/minions/scripts/tests/helpers.mjs';\n"),
  ];
  const r = lawcheck(copy, ['check', ...uses, '--json']);
  assert.equal(r.code, 1, `the planted uses pass:\n${r.out}\n${r.err}`);
  assert.deepEqual(errorsOf(r), uses.map((file) => `forbidden-use ${file}`).sort());

  const whole = json(lawcheck(REPO, ['check', '--full', '--base', 'HEAD', '--json']));
  assert.equal(whole.reviews.calls_made, 0);
  const files = fs.readdirSync(RULES);
  assert.deepEqual(files.filter((f) => !f.endsWith('.mjs')), [], 'a rule file that is not a script is a rule a model judges');
  assert.deepEqual(rulesOfLaw(), files.map((f) => f.replace(/\.mjs$/, '')).sort());
});

const T = 'skills/minions/scripts/tests';
const RUNS_NOTHING = "import { test } from 'node:test';\n";

// each kind of test file with no fault in it, and with words close to what the rules look for
const CLEAN = {
  'behaviour/planted-clean.test.mjs': `import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, commitFile } from '../board.mjs';
import { testClock } from '../../lib/clock.mjs';
test('a card is filed after a while', withEnv({}, async (e) => {
  e.ok(['init', 'the goal', '--words', 'serve', '--check', \`fast=\${script(e, 'check.mjs', 'process.exit(0)')}\`]);
  commitFile(e.dir, 'events.md', 'the events of the day');
  fs.writeFileSync(path.join(e.dir, 'asked.jsonl'), '{}');
  testClock.shift(1000);
  assert.equal(e.json(['show', '1']).title, 'hub');
}));
`,
  'programs/planted-clean.test.mjs': `import { test } from 'node:test';
import { spawn } from 'node:child_process';
import { SCRIPT, track } from '../helpers.mjs';
import { serveUntilUrl } from '../engine-kit.mjs';
test('a server', async () => {
  track(spawn(process.execPath, [SCRIPT, 'serve']));
  await new Promise((r) => setTimeout(r, 5));
  await serveUntilUrl;
});
`,
  'contracts/planted/clean.test.mjs': `import { test } from 'node:test';
import { spawnSync } from 'node:child_process';
import { memory } from '../../sim/planted/clean.mjs';
test('gives back what it was given', () => { memory(); spawnSync('git', ['--version']); });
`,
  'sim/planted/clean.mjs': "import { answer } from './answers.mjs';\nexport const memory = () => answer;\n",
  'sim/planted/answers.mjs': "export const answer = 'yes';\n",
  'planted-kit.mjs': "import { spawn } from 'node:child_process';\nexport const start = () => spawn('node', []);\n",
  // a file not moved yet keeps what it does today
  'planted-old.test.mjs': `${RUNS_NOTHING}import { spawnSync } from 'node:child_process';
import { fold } from '../lib/state.mjs';
test('old', async () => { spawnSync('node', []); fold([]); await new Promise((r) => setTimeout(r, 5)); });
`,
};

const FAULTS = {
  'tests-ask-the-tool': {
    'counts the events': 'export const n = (e) => e.events().length;',
    'files a card past the commands': "export const n = (e) => e.older(['add', 'a card']);",
    'takes the fold': "import { fold } from '../../lib/state.mjs';\nfold([]);",
    'takes the store inside a function': "export const n = async () => (await import('../../lib/store.mjs')).readEvents('.');",
    'takes a helper that writes entries': "import { yesterday as back } from '../helpers.mjs';\nback({});",
    'takes a helper that reads the event files': "import { gates } from '../gate-when-kit.mjs';\ngates({});",
    'reads the folder of the event files': "import path from 'node:path';\nexport const n = (e) => path.join(e.dir, '.minions', 'events');",
    'names an event file of a commit': "export const n = (w) => `HEAD:.minions/events/${w}.jsonl`;",
    'reads the event files in a small program': 'export const n = `fs.readdirSync(path.join(root, \'.minions\', \'events\'))`;',
  },
  'tests-start-no-program': {
    'starts a program': "import { spawnSync } from 'node:child_process';\nspawnSync('node', []);",
    'starts a program from inside a function': "export const n = () => import('node:child_process');",
    'starts the engine': "export const n = (e) => e.ok(['_engine', '--once']);",
    'starts the hub on another folder': "export const n = (e) => e.ok(['--root', e.dir, 'hub', '--stop']);",
    'reads the lines of a requirement': "export const n = (e) => e.ok(['impact', '4', '--lines']);",
    'runs its commands as processes': "import { withEnv } from '../board.mjs';\ntest('one', withEnv({ processes: true }, () => {}));",
    'takes the kit of the engine': "import { settle } from '../engine-kit.mjs';\nsettle({});",
    'has a check that calls the tool': "import { TOOL } from '../helpers.mjs';\nexport const n = `${TOOL} show 1`;",
    'asks a server': "export const n = () => fetch('http://127.0.0.1:1/');",
  },
  'tests-never-wait': {
    'sleeps': "test('one', async () => { await new Promise((r) => setTimeout(r, 50)); });",
    'sleeps with the timers of node': "import { setTimeout as rest } from 'node:timers/promises';\nawait rest(50);",
    'holds the thread': 'Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);',
    'has a check that sleeps': "export const n = 'touch started; sleep 2';",
  },
};

test('the Lawcheck law fails a test in the folder of its kind that reads the files of the record, starts a second process or waits for time, and passes a clean file of each kind', () => {
  const clean = Object.entries(CLEAN).map(([file, text]) => plant(`${T}/${file}`, text));
  const passes = lawcheck(copy, ['check', ...clean, '--json']);
  assert.equal(passes.code, 0, `the clean files do not pass:\n${passes.out}\n${passes.err}`);
  assert.deepEqual(json(passes).findings, []);

  const expected = [];
  const files = [];
  const put = (rule, folder, what, text) => {
    const file = plant(`${T}/${folder}/planted ${what}.test.mjs`, `${RUNS_NOTHING}${text}\n`);
    files.push(file);
    expected.push(`${rule} ${file}`);
  };
  for (const [rule, faults] of Object.entries(FAULTS)) for (const [what, text] of Object.entries(faults)) put(rule, 'behaviour', what, text);
  put('tests-ask-the-tool', 'programs', 'counts the events', FAULTS['tests-ask-the-tool']['counts the events']);
  put('tests-never-wait', 'contracts/planted', 'sleeps', FAULTS['tests-never-wait'].sleeps);
  const fails = lawcheck(copy, ['check', ...files, '--json']);
  assert.equal(fails.code, 1, `the planted faults pass:\n${fails.out}\n${fails.err}`);
  assert.deepEqual([...new Set(errorsOf(fails))], expected.sort());

  assert.deepEqual(rulesOfLaw(), [...Object.keys(BREACHES), ...Object.keys(FAULTS)].sort(), 'a rule of the law has no planted fault here');
});

test('the Lawcheck law fails a file under tests that no folder of a kind takes, and a simulated side that uses the tool or a test helper', () => {
  const lost = ['other/planted.test.mjs', 'behaviour/planted-kit.mjs', 'programs/planted.md', 'contracts/planted.test.mjs', 'sim/planted.mjs', 'sim/planted/side.test.mjs', 'planted.json'].map((file) => plant(`${T}/${file}`, file.endsWith('.json') ? '{}\n' : '\n'));
  const sides = [
    plant(`${T}/sim/planted/takes-the-tool.mjs`, "import '../../../lib/util.mjs';\n"),
    plant(`${T}/sim/planted/takes-a-helper.mjs`, "import '../../helpers.mjs';\n"),
  ];
  const r = lawcheck(copy, ['check', ...lost, ...sides, '--json']);
  assert.equal(r.code, 1, `the planted files pass:\n${r.out}\n${r.err}`);
  assert.deepEqual(errorsOf(r), [...lost.map((file) => `known-place ${file}`), ...sides.map((file) => `forbidden-use ${file}`)].sort());
});

test('the Lawcheck law fails a moved test that takes its board past the helper of boards as init makes them', () => {
  const faults = {
    'takes withEnv': "import { withEnv } from '../helpers.mjs';\nwithEnv({}, () => {});",
    'takes withEnv under another name': "import { withEnv as world } from '../helpers.mjs';\nworld({}, () => {});",
    'takes Env': "import { Env } from '../helpers.mjs';\nnew Env();",
    'takes withEnv of a kit': "import { withEnv } from '../gate-when-kit.mjs';\nwithEnv({}, () => {});",
    'takes all the helpers': "import * as all from '../helpers.mjs';\nall.script;",
    'takes the helpers inside a function': "export const n = async () => (await import('../helpers.mjs')).withEnv;",
    'hands the helpers on': "export * from '../helpers.mjs';",
  };
  const files = Object.entries(faults).flatMap(([what, text]) => ['behaviour', 'programs'].map((folder) => plant(`${T}/${folder}/planted ${what}.test.mjs`, `${RUNS_NOTHING}${text}\n`)));
  const r = lawcheck(copy, ['check', ...files, '--json']);
  assert.equal(r.code, 1, `the planted faults pass:\n${r.out}\n${r.err}`);
  assert.deepEqual([...new Set(errorsOf(r))], files.map((file) => `tests-ask-the-tool ${file}`).sort());
});
