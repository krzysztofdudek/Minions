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

// what the rule about borders says of every port, contract and side of a repository, changed or not: a file that is gone is in no
// change, so lawcheck check finds nothing at all, or with --full a warning, when a change takes a side or a contract away
function bordersOf(cwd) {
  const tried = lawcheck(cwd, ['try', 'port-has-two-sides', '--json']);
  return json(tried).runs.flatMap(({ file, findings }) => findings.map(({ message }) => `${file}: ${message}`));
}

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
  assert.deepEqual(bordersOf(REPO), [], 'a border of the repository lacks a side or its contract');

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

test('a change that only takes away a side or the contract of a border fails the test of the law, though the check of that change passes', () => {
  const S = 'skills/minions/scripts';
  const [port, real, sim, contract] = [`${S}/lib/record/ports/store.mjs`, `${S}/lib/record/adapters/store/git.mjs`, `${T}/sim/record/store.mjs`, `${T}/contracts/record/store.test.mjs`];
  const programs = ['gh', 'world'].map((name) => `${T}/sim/github/${name}.mjs`);
  const suite = `${T}/contracts/github/github.test.mjs`;
  const gone = [
    [[real], [`${port}: the port record/store has no real side in ${path.posix.dirname(real)}/`]],
    [[sim], [`${port}: the port record/store has no simulated side ${sim}`]],
    [[contract], [`${port}: the port record/store has no contract ${contract}`]],
    [[port], [`${real}: the port record/store does not exist; an adapter's folder is named after its port`, `${contract}: the port record/store has a contract and does not exist`]],
    [[suite], programs.map((file) => `${file}: the program github has a simulated side and no contract in ${T}/contracts/github/`)],
  ];
  // what another test planted is no part of these changes
  git(copy, 'clean', '-fdq');
  assert.deepEqual(bordersOf(copy), []);
  for (const [files, said] of gone) {
    const head = git(copy, 'rev-parse', 'HEAD').trim();
    git(copy, 'rm', '-q', '--', ...files);
    git(copy, 'commit', '-q', '-m', 'a side goes');
    assert.equal(lawcheck(copy, ['check', '--base', 'HEAD^', '--json']).code, 0, 'the check of the change sees no file that is gone');
    assert.deepEqual(bordersOf(copy), said);
    git(copy, 'reset', '-q', '--hard', head);
  }
  for (const file of programs) fs.rmSync(path.join(copy, file));
  assert.ok(bordersOf(copy).includes(`${suite}: the port github/github has a contract and does not exist`), 'the simulated program is gone');
  git(copy, 'checkout', '-q', '--', T);
  const text = fs.readFileSync(path.join(copy, suite), 'utf8');
  for (const side of ['simulated', 'real']) {
    plant(suite, text.replaceAll(new RegExp(`^( *test\\(['\`])the ${side} `, 'gm'), '$1some '));
    assert.deepEqual(bordersOf(copy), [`${suite}: the port github/github has a contract with no test that starts 'the ${side} …'`]);
  }
  plant(suite, text);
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
  e.ok(['init', 'the goal', '--words', 'hub', '--check', \`fast=\${script(e, 'check.mjs', 'process.exit(0)')}\`]);
  commitFile(e.dir, 'events.md', 'the events of the day');
  fs.writeFileSync(path.join(e.dir, 'asked.jsonl'), '{}');
  testClock.shift(1000);
  assert.equal(e.json(['show', '1']).title, 'hub');
  assert.ok(/hub/.test('hub'));
}));
`,
  'programs/planted-clean.test.mjs': `import { test } from 'node:test';
import { spawn } from 'node:child_process';
import { SCRIPT, track } from '../helpers.mjs';
import { hubUntilUrl } from '../engine-kit.mjs';
test('a hub', async () => {
  track(spawn(process.execPath, [SCRIPT, 'hub']));
  await new Promise((r) => setTimeout(r, 5));
  await hubUntilUrl;
});
`,
  'contracts/planted/clean.test.mjs': `import { test } from 'node:test';
import { spawnSync } from 'node:child_process';
import { CLEAN } from '../../../lib/planted/ports/clean.mjs';
import { memory } from '../../sim/planted/clean.mjs';
import { real } from '../../../lib/planted/adapters/clean/git.mjs';
function contract(side, make) {
  test(\`\${side} clean: gives back what it was given at https://example.com\`, () => { make()[CLEAN[0]](); spawnSync('git', ['--version']); });
}
contract('simulated', memory);
contract('real', real);
`,
  '../lib/planted/domain/next.mjs': "export const next = (state, self) => ({ ...state, at: new Date(state.at), next: Math.max(state.next, self.no) + 1 });\n",
  '../lib/planted/ports/clean.mjs': "export const CLEAN = Object.freeze(['read']);\n",
  '../lib/planted/use-cases/act.mjs': "import { next } from '../domain/next.mjs';\nexport const act = ({ clean, id, pause }) => { pause(5); return next(clean.read(), { no: id() }); };\n",
  '../lib/planted/adapters/clean/git.mjs': "import fs from 'node:fs';\nimport { git } from '../../../git.mjs';\nexport const real = () => ({ read: () => git(fs.realpathSync('.'), ['--version']) });\n",
  'sim/planted/clean.mjs': "import { answer } from './answers.mjs';\nexport const memory = () => ({ read: () => answer });\n",
  'sim/planted/answers.mjs': "export const answer = 'yes';\n",
  'planted-kit.mjs': "import { spawn } from 'node:child_process';\nexport const start = () => spawn('node', []);\n",
  // a file not moved yet keeps what it does today, except that it waits for time no more
  'planted-old.test.mjs': `${RUNS_NOTHING}import { spawnSync } from 'node:child_process';
import { fold } from '../lib/state.mjs';
test('old', () => { spawnSync('node', []); fold([]); });
`,
};

const FAULTS = {
  'tests-ask-the-tool': {
    'counts the events': 'export const n = (e) => e.events().length;',
    'files a card past the commands': "export const n = (e) => e.older(['add', 'a card']);",
    'takes the fold': "import { fold } from '../../lib/state.mjs';\nfold([]);",
    'takes the store inside a function': "export const n = async () => (await import('../../lib/store.mjs')).localDir('.');",
    'takes a helper that writes entries': "import { yesterday as back } from '../helpers.mjs';\nback({});",
    'takes a helper that reads the acts': "import { gates } from '../gate-when-kit.mjs';\ngates({});",
    'takes a helper that changes the acts of a board': "import { changeActs } from '../record.mjs';\nchangeActs('.', (act) => act);",
    'names the file of the acts': "import path from 'node:path';\nexport const n = (e) => path.join(e.dir, '.minions', 'local', 'acts.jsonl');",
    'names the file of the acts in one text': "export const n = (dir) => `${dir}/.minions/local/acts.jsonl`;",
    'reads the acts in a small program': 'export const n = `fs.readFileSync(path.join(root, \'.minions\', \'local\', \'acts.jsonl\'))`;',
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
  'tests-stand-alone': {
    'calls a subtest': "test('one', async (t) => { await t.test('two', () => {}); });",
    'calls a test inside a test': "test('one', () => { test('two', () => {}); });",
  },
  'tests-never-wait': {
    'sleeps': "test('one', async () => { await new Promise((r) => setTimeout(r, 50)); });",
    'sleeps with the timers of node': "import { setTimeout as rest } from 'node:timers/promises';\nawait rest(50);",
    'holds the thread': 'Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);',
    'has a check that sleeps': "export const n = 'touch started; sleep 2';",
  },
};

// faults in an area, its port, its contract and its simulated side: what is wrong, the file, its text, and any other rule it breaks
const AREA_FAULTS = {
  'nothing-from-outside': [
    ['the rules read a file', 'lib/planted/domain/reads-a-file.mjs', "import fs from 'node:fs';\nexport const n = fs.readFileSync;"],
    ['the rules read the clock', 'lib/planted/domain/reads-the-clock.mjs', 'export const n = () => new Date();', 'one-clock'],
    ['a use case reads the environment', 'lib/planted/use-cases/reads-the-environment.mjs', 'export const n = () => process.env.HOME;'],
    ['a use case asks a server', 'lib/planted/use-cases/asks-a-server.mjs', "export const n = () => fetch('/');"],
    ['a use case hides what it imports', 'lib/planted/use-cases/hides-an-import.mjs', 'export const n = (name) => import(name);'],
    ['a simulated side starts a program', 'tests/sim/planted/starts-a-program.mjs', "import { spawnSync } from 'node:child_process';\nexport const n = spawnSync;"],
    ['a simulated side reads the machine', 'tests/sim/planted/reads-the-machine.mjs', 'export const n = () => process.env.HOME;'],
    ['a simulated side reads the clock', 'tests/sim/planted/reads-the-clock.mjs', 'export const n = () => Date.now();'],
  ],
  'door-keeps-its-area': [
    ['a door takes a part of another area', 'lib/planted-one/door.mjs', "import '../planted/use-cases/clean.mjs';"],
    ['a door goes through the door of another area', 'lib/planted-two/door.mjs', "import '../planted/door.mjs';"],
    ['a door hides what it imports', 'lib/planted-three/door.mjs', 'export const n = (name) => import(name);'],
  ],
  'timers-in-one-place': [
    ['a new module makes up an id', 'lib/planted-id.mjs', "import { randomUUID } from 'node:crypto';\nexport const n = randomUUID;"],
    ['a new module starts a timer', 'lib/planted-timer.mjs', 'export const n = (f) => setTimeout(f, 5);'],
    ['the real side starts a timer', 'lib/planted/adapters/clean/starts-a-timer.mjs', 'export const n = (f) => setInterval(f, 5);'],
    ['the real side makes up an id', 'lib/planted/adapters/clean/makes-an-id.mjs', "import { randomBase36 } from '../../../util.mjs';\nexport const n = () => randomBase36(8);"],
    ['a use case rolls a die', 'lib/planted/use-cases/rolls-a-die.mjs', 'export const n = () => Math.random();'],
    ['a simulated side starts a timer', 'tests/sim/planted/starts-a-timer.mjs', 'export const n = (f) => setImmediate(f);'],
  ],
  'invented-only': [
    ['a simulated side names an address', 'tests/sim/planted/names-an-address.mjs', "export const n = 'https://records.somebody-real.com/board';"],
    ['a simulated side names a person', 'tests/sim/planted/names-a-person.mjs', "export const n = 'iga@somebody-real.com';"],
    ['a simulated side names a machine', 'tests/sim/planted/names-a-machine.mjs', "export const n = '10.20.30.40';"],
    ['a simulated side names a phone', 'tests/sim/planted/names-a-phone.mjs', "export const n = '+48 600 700 800';"],
  ],
};

test('the Lawcheck law fails a change in which the rules of an area, its use cases or a simulated side reach outside, a timer or an id is made out of its place, or a simulated side names what could be real', () => {
  const expected = new Set();
  const files = [];
  for (const [rule, faults] of Object.entries(AREA_FAULTS)) {
    for (const [, at, text, ...also] of faults) {
      const file = plant(`skills/minions/scripts/${at}`, `${text}\n`);
      files.push(file);
      for (const one of [rule, ...also]) expected.add(`${one} ${file}`);
    }
  }
  const uses = [
    ['lib/planted/domain/uses-the-real-side.mjs', '../adapters/clean/git.mjs'],
    ['lib/planted/use-cases/uses-the-tool.mjs', '../../util.mjs'],
    ['lib/planted/adapters/clean/uses-the-simulated-side.mjs', '../../../../tests/sim/planted/clean.mjs'],
    ['lib/planted-uses-an-area.mjs', './planted/domain/next.mjs'],
  ].map(([at, name]) => plant(`skills/minions/scripts/${at}`, `import '${name}';\n`));
  for (const file of uses) expected.add(`forbidden-use ${file}`);
  for (const [file, text] of Object.entries(CLEAN)) plant(path.posix.join(T, file), text);
  const r = lawcheck(copy, ['check', ...files, ...uses, '--json']);
  assert.equal(r.code, 1, `the planted faults pass:\n${r.out}\n${r.err}`);
  assert.deepEqual([...new Set(errorsOf(r))], [...expected].sort());
});

test('the Lawcheck law names a border that lacks its real side, its simulated side or the suite that runs on both', () => {
  const S = 'skills/minions/scripts';
  // an area of its own, with none of the files the other tests plant
  for (const [file, text] of Object.entries(CLEAN)) if (file.includes('/planted/')) plant(path.posix.join(T, file.replace('planted', 'borders')), text.replaceAll('/planted/', '/borders/'));
  const [port, real, sim, contract] = [`${S}/lib/borders/ports/clean.mjs`, `${S}/lib/borders/adapters/clean/git.mjs`, `${T}/sim/borders/clean.mjs`, `${T}/contracts/borders/clean.test.mjs`];
  const said = (file) => {
    const found = json(lawcheck(copy, ['check', file, '--json'])).findings.filter((f) => f.rule === 'port-has-two-sides');
    assert.ok(found.every((f) => f.severity === 'error' && f.file === file), JSON.stringify(found));
    return found.map((f) => f.message).sort();
  };
  // the law's words about one file while another is gone or reads otherwise
  const without = (file, change, asked) => {
    const at = path.join(copy, file);
    const text = fs.readFileSync(at, 'utf8');
    fs.rmSync(at);
    if (change) fs.writeFileSync(at, change(text));
    try {
      return said(asked);
    } finally {
      fs.writeFileSync(at, text);
    }
  };
  assert.deepEqual([port, real, contract].flatMap(said), []);
  assert.deepEqual(without(real, null, port), [`the port borders/clean has no real side in ${S}/lib/borders/adapters/clean/`]);
  assert.deepEqual(without(sim, null, port), [`the port borders/clean has no simulated side ${sim}`]);
  assert.deepEqual(without(contract, null, port), [`the port borders/clean has no contract ${contract}`]);
  assert.deepEqual(without(port, null, real), ["the port borders/clean does not exist; an adapter's folder is named after its port"]);
  assert.deepEqual(without(port, null, contract), ['the port borders/clean has a contract and does not exist']);
  for (const [side, place] of [['real', `${S}/lib/borders/adapters/clean/`], ['simulated', sim]]) {
    const missing = [`the port borders/clean has a contract that does not run contract('${side}', …) on ${place}`];
    assert.deepEqual(without(contract, (text) => text.replace(new RegExp(`^contract\\('${side}'.*\\n`, 'm'), ''), contract), missing);
    assert.deepEqual(without(contract, (text) => text.replace(side === 'real' ? 'adapters/clean/git.mjs' : 'sim/borders/clean.mjs', 'elsewhere.mjs'), contract), missing);
  }
  assert.deepEqual(without(contract, (text) => text.replace('  test(', '  said('), contract), ['the port borders/clean has a contract with no test in it']);
  assert.equal(said(plant(`${S}/lib/borders/ports/mail.mjs`, "export const MAIL = Object.freeze(['send']);\n")).length, 3, 'a port with nothing behind it');
});

test('a port that waits for its real side still needs the other two, says in its contract that it waits, and breaks the law when the real side stands and the port is still said to wait', () => {
  const S = 'skills/minions/scripts';
  const WAITS = '.lawcheck/lib/waits.mjs';
  const law = fs.readFileSync(path.join(copy, WAITS), 'utf8');
  const [port, sim, contract] = [`${S}/lib/late/ports/post.mjs`, `${T}/sim/late/post.mjs`, `${T}/contracts/late/post.test.mjs`];
  const suite = `import { test } from 'node:test';
import { memory } from '../../sim/late/post.mjs';
const contract = (side, make) => test(side, () => make());
contract('simulated', memory);
`;
  const said = (file) => json(lawcheck(copy, ['check', file, '--json'])).findings.filter((f) => f.rule === 'port-has-two-sides').map((f) => f.message);
  try {
    plant(WAITS, "export const WAITS_FOR_ITS_REAL_SIDE = { 'late/post': 'the post office' };\n");
    plant(port, "export const POST = Object.freeze(['send']);\n");
    assert.deepEqual(said(port).sort(), [`the port late/post has no contract ${contract}`, `the port late/post has no simulated side ${sim}`]);
    plant(sim, 'export const memory = () => ({ send: () => {} });\n');
    plant(contract, suite);
    assert.deepEqual(said(port), []);
    assert.deepEqual(said(contract), ["the port late/post waits for its real side, and its contract does not say so with test.todo('real …')"]);
    plant(contract, `${suite}test.todo('real post: the post office runs the same contract');\n`);
    assert.deepEqual(said(contract), []);
    plant(`${S}/lib/late/adapters/post/office.mjs`, 'export const office = () => ({ send: () => {} });\n');
    assert.deepEqual(said(port), ['the port late/post has its real side and is still named in .lawcheck/lib/waits.mjs; take its name out']);
  } finally {
    plant(WAITS, law);
  }
});

test('the Lawcheck law fails a test in the folder of its kind that reads the files of the record, starts a second process or waits for time, and passes a clean file of each kind', () => {
  const clean = Object.entries(CLEAN).map(([file, text]) => plant(path.posix.join(T, file), text));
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
  put('invented-only', 'contracts/planted', 'names an address', "export const n = 'git@somebody-real.com:board';");
  // neither is the contract of a port
  for (const file of files.slice(-2)) expected.push(`port-has-two-sides ${file}`);
  // an old test and a helper of the root of tests that wait for time are named by the rule too
  const waits = [
    plant(`${T}/planted waits.test.mjs`, `${RUNS_NOTHING}test('old', async () => { await new Promise((r) => setTimeout(r, 50)); });\n`),
    plant(`${T}/planted waits-kit.mjs`, 'export const rest = (ms) => new Promise((r) => setTimeout(r, ms));\n'),
  ];
  for (const file of waits) expected.push(`tests-never-wait ${file}`);
  files.push(...waits);
  const fails = lawcheck(copy, ['check', ...files, '--json']);
  assert.equal(fails.code, 1, `the planted faults pass:\n${fails.out}\n${fails.err}`);
  assert.deepEqual([...new Set(errorsOf(fails))], expected.sort());

  assert.deepEqual(rulesOfLaw(), [...Object.keys(BREACHES), ...Object.keys(FAULTS), ...Object.keys(AREA_FAULTS), 'port-has-two-sides'].sort(), 'a rule of the law has no planted fault here');

  // a file the list WAITING names passes while it still waits
  const listed = `${T}/timeout.test.mjs`;
  assert.equal(lawcheck(copy, ['check', listed, '--json']).code, 0, 'a file the list WAITING names fails while it waits');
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
