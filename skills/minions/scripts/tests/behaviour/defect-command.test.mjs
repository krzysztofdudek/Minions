import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, codeOf, commitFile, git, wtOf, handedIn } from '../board.mjs';

const RED = 'node -e "process.exit(1)"';
const probes = (e) => e.json(['list', 'probes']).probes;
const titles = (e) => e.json(['list', 'cards']).cards.map((c) => c.title);

function board(e) {
  e.board('a shop', e.passing(script(e, 'ok.mjs', 'process.exit(0)\n')));
  const leaf = e.leaf('the menu', '[run] it opens');
  const card = e.card('the search box jumps', '[run] green');
  fs.writeFileSync(path.join(e.dir, 'red.mjs'), 'process.exit(1);\n');
  fs.writeFileSync(path.join(e.dir, '.minions', 'red.mjs'), 'process.exit(1);\n');
  fs.writeFileSync(path.join(e.base, 'red.mjs'), 'process.exit(1);\n');
  const add = (probe, more = []) => ['add', '--kind', 'defect', '--under', `${leaf}.1`, '--again', '--probe', probe, '--words', 'mend it', ...more];
  return { leaf, card, add };
}

const FOLDER = /in the board's own folder/;
const ROOT = /a place in the folder this board lives in/;
const OUTSIDE = /a file outside the checkout it judges/;
const MAIN = /its command names the main checkout, /;
const RECORDS = /the probe runs ask, a command that records, on the board it belongs to/;

// each way a command can reach past its checkout, with the reason the refusal gives
const reaching = (e) => [
  ['node {probes}/V1/red.mjs', FOLDER],
  ['node {root}/red.mjs', ROOT],
  ['cd {root} && grep -q "a title" README.md', ROOT],
  ['node "$MINIONS_ROOT/red.mjs"', ROOT],
  ['node -e "require(process.env.MINIONS_ROOT + \'/red.mjs\')"', ROOT],
  ['node .minions/red.mjs', FOLDER],
  ['node ./.minions/./red.mjs', FOLDER],
  ['node .minions/x/../red.mjs', FOLDER],
  ['cd .minions && node red.mjs', FOLDER],
  ['cat .minions/x/*.mjs', FOLDER],
  ['grep -q shop .minions/red.mjs', FOLDER],
  ['test "$(cat .minions/red.mjs)" = x', FOLDER],
  ["sh -c 'node .minions/red.mjs'", FOLDER],
  [`node ${e.dir}/.minions/red.mjs`, FOLDER],
  ['node -e "require(\'./.minions/red.mjs\')"', FOLDER],
  ['node -e "require(\\"./.minions/red.mjs\\")"', FOLDER],
  ['node -e "require(process.cwd() + \'/.minions/red.mjs\')"', FOLDER],
  ["node - <<'END'\nrequire('./.minions/red.mjs');\nEND", FOLDER],
  [`node ${e.dir}/red.mjs`, MAIN],
  [`node -e "require('${e.dir}/red.mjs')"`, MAIN],
  [`node ${e.base}/red.mjs`, OUTSIDE],
  ['node ../red.mjs', OUTSIDE],
  [`node -e "require('${e.base}/red.mjs')"`, OUTSIDE],
  [`node -e "require('fs').cpSync(process.env.HOME, '${e.base}/red.mjs')"`, OUTSIDE],
  [`node ${e.base}/gone.mjs`, OUTSIDE],
  ['minions ask "x?"', RECORDS],
  ["sh -c 'minions ask \"x?\"'", RECORDS],
];

test("a command that names a file outside its checkout or in the board's folder, or that records on this board, is refused on filing and on a card, with the way to write it, and nothing is recorded", withEnv({}, (e) => {
  const { card, add } = board(e);
  for (const [cmd, why] of reaching(e)) {
    for (const args of [add(cmd), ['probe', String(card), cmd]]) {
      let r;
      assert.equal(e.wrote(() => { r = e.run(args); }), false, `${cmd} wrote something`);
      assert.equal(r.code, 1, `${cmd}\n${r.all}`);
      assert.match(r.err, why, cmd);
      assert.match(r.err, /nothing is recorded\ndo: (give one command, whole, as text: it names only files of the checkout it runs in, .*a longer check is a program written inside it .*\{dir\} in it becomes the path of the checkout, .*\{root\} names no place|write the command against a board made for the run)/, cmd);
    }
  }
  assert.deepEqual(probes(e), []);
}));

test('one command of a list that reaches past its checkout refuses the whole list, and no card of it is filed', withEnv({}, (e) => {
  const { leaf } = board(e);
  const other = e.leaf('the footer', '[run] it stays');
  const entry = (under, probe) => ({ kind: 'defect', under: [`${under}.1`], probe });
  const file = path.join(e.base, 'cards.json');
  fs.writeFileSync(file, JSON.stringify([entry(leaf, RED), entry(other, 'node {probes}/red.mjs')]));
  let r;
  assert.equal(e.wrote(() => { r = e.run(['add', '--file', file]); }), false);
  assert.equal(r.code, 1, r.all);
  assert.match(r.err, FOLDER);
}));

test("a command that only mentions the board's folder in a text it searches for is taken, whole", withEnv({}, (e) => {
  const { card } = board(e);
  commitFile(e.dir, 'README.md', 'the record lies in .minions/red.mjs, once {probes}/red.mjs\n', 'the readme');
  const taken = [
    'node -e "const w = \'{probes}/red.mjs\'; process.exit(require(\'fs\').readFileSync(\'README.md\', \'utf8\').includes(w) ? 1 : 0)"',
    'node -e "const w = [\'.minions/red.mjs\', \'x\']; process.exit(w.some((x) => require(\'fs\').readFileSync(\'README.md\', \'utf8\').includes(x)) ? 1 : 0)"',
    'W=.minions/red.mjs; ! grep -q "$W" README.md',
    'grep -q "nothing of .minions" README.md',
    '! grep -q .minions/red.mjs README.md',
    "! grep -rn -e '{probes}/red.mjs' README.md",
    "! git grep -q '.minions/red.mjs' -- README.md",
    "! sed -n '/.minions/p' README.md | grep -q .minions",
    'node -e "process.exit(require(\'fs\').existsSync(require(\'path\').join(require(\'os\').tmpdir(), \'.minions/red.mjs\')) ? 0 : 1)"',
    'node -e "process.exit(require(\'fs\').readFileSync(\'README.md\', \'utf8\').includes(\'.minions/red.mjs\') ? 1 : 0)"',
  ];
  for (const [i, cmd] of taken.entries()) {
    assert.match(e.ok(['probe', String(card), cmd]), new RegExp(`^P${i + 1} guards card ${card}: red now \\(R\\d+, exit 1\\)$`, 'm'), cmd);
    assert.equal(e.thing(`P${i + 1}`).cmd, cmd);
  }
}));

// thirty lines, with the quotes, the braces and the names of tests a shell or a reader of commands could trip over
const PROGRAM = `node --input-type=module - <<'END'
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'defect-'));
const name = "it's";
let code = 2;
try {
  fs.writeFileSync(path.join(dir, 'made.test.mjs'), \`// \${dir} \${name}\\n\`);
  const env = { ...process.env };
  delete env.MINIONS_ROOT;
${Array.from({ length: 16 }, (_, i) => `  if (!fs.readFileSync(path.join(dir, 'made.test.mjs'), 'utf8').includes(\`\${dir} \${name}\`)) throw new Error('line ${i}');`).join('\n')}
  code = fs.existsSync('fixed.txt') ? 0 : 1;
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
process.exit(code);
END`;

test('a program of thirty lines stands whole as text on the defect and on the finding, is handed to the worker whole, and lets the mend land once it passes', { skip: process.platform === 'win32' && 'a here-document is a thing of sh' }, withEnv({}, (e) => {
  assert.ok(PROGRAM.split('\n').length >= 30);
  const { leaf } = board(e);
  const file = path.join(e.base, 'cards.json');
  fs.writeFileSync(file, JSON.stringify([{ kind: 'defect', under: [`${leaf}.1`], class: 'critical', probe: PROGRAM }]));
  const no = Number(e.ok(['add', '--file', file, '--words', 'mend it']).match(/^(\d+) ready/m)[1]);
  assert.equal(e.thing('P1').cmd, PROGRAM);
  const wt = wtOf(e.ok(['dispatch', String(no)]));
  assert.ok(e.ok(['brief', 'B1']).includes(PROGRAM));
  commitFile(wt, 'other.txt', 'x\n', 'not it');
  assert.match(e.ok(['report', 'B1', '-'], { cwd: wt, input: handedIn([no]) }), /^B1 back to you: P1 still fails/m);
  commitFile(wt, 'fixed.txt', 'x\n', 'mend it');
  e.ok(['report', 'B1', '-'], { cwd: wt, input: handedIn([no]) });
  const code = codeOf(e.ok(['review', 'B1']));
  const cmd = PROGRAM.replace('fixed.txt', 'safe.txt');
  const verdict = { findings: [{ title: 'it is open', plain: 'Anyone reads it.', why: 'no lock', blocks: true, about: no, breaks: { requirement: leaf, quote: 'it opens' }, probe: cmd }], covered: 'all' };
  assert.match(e.ok(['verdict', 'V1', '--code', code, '-'], { input: JSON.stringify(verdict) }), /^V1 changes: B1 back to /m);
  assert.equal(e.thing('P2').cmd, cmd);
}));

test('a defect is filed with a command that fails now with exit 1, and refused, with no card filed, when the command passes or fails in another way', withEnv({}, (e) => {
  const { add } = board(e);
  const before = titles(e).length;
  for (const [cmd, why] of [
    ['node -e "process.exit(0)"', /the probe passes already: it shows nothing broken \(R\d+\); no card is filed/],
    ['node -e "process.exit(2)"', /the probe shows nothing \(R\d+\): it exits 2, not 1/],
    ['node -e "throw new Error(1)"', /the probe shows nothing \(R\d+\): it stops on an error it does not catch/],
    ['node --test gone.test.mjs', /its command runs gone\.test\.mjs, which cannot be found/],
  ]) {
    const r = e.run(add(cmd));
    assert.equal(r.code, 1, cmd);
    assert.match(r.err, why, cmd);
    assert.equal(titles(e).length, before, cmd);
    assert.deepEqual(probes(e), [], cmd);
  }
  assert.match(e.ok(add(RED)), /^P1 registered: red now \(R\d+\)$/m);
  assert.equal(titles(e).length, before + 1);
  assert.equal(e.thing('P1').cmd, RED);
}));

test('a passing command given beside a failing test refuses the defect too', withEnv({}, (e) => {
  const { add } = board(e);
  const before = titles(e).length;
  const r = e.run(add('node -e "process.exit(0)"', ['--test', 'the menu opens']));
  assert.equal(r.code, 1, r.all);
  assert.match(r.err, /the probe passes already/);
  assert.equal(titles(e).length, before);
}));

test('a report and a verdict with a command that reaches past the checkout are refused whole, whether the finding blocks or not, and nothing is recorded', withEnv({}, (e) => {
  const { leaf } = board(e);
  const no = e.card('login', '[see] it is safe', ['--class', 'critical']);
  const wt = wtOf(e.ok(['dispatch', String(no)]));
  commitFile(wt, 'login.txt', 'from the batch\n', 'login');
  const found = (probe) => JSON.stringify({ cards: { [no]: { state: 'done', proof: 'login.txt' } }, found: [{ under: `${leaf}.1`, test: 'the menu opens at once', difficulty: 'ordinary', probe }] });
  const cmds = [['node {probes}/red.mjs', FOLDER], [`node ${e.dir}/.minions/red.mjs`, FOLDER], [`node ${e.dir}/red.mjs`, MAIN], [`node ${e.base}/red.mjs`, OUTSIDE], ['minions ask "x?"', RECORDS]];
  const refused = (args, opts, why, what) => {
    let r;
    assert.equal(e.wrote(() => { r = e.run(args, opts); }), false, `${what} wrote something`);
    assert.equal(r.code, 1, `${what}\n${r.all}`);
    assert.match(r.err, why, what);
    assert.match(r.err, /nothing is recorded/, what);
  };
  for (const [cmd, why] of cmds) refused(['report', 'B1', '-'], { cwd: wt, input: found(cmd) }, why, cmd);
  assert.match(e.ok(['report', 'B1', '-'], { cwd: wt, input: found(RED) }), /^P1 registered: red now/m);
  const code = codeOf(e.ok(['review', 'B1']));
  for (const blocks of [true, false]) {
    for (const [cmd, why] of cmds) {
      const verdict = { findings: [{ title: 'it is open', plain: 'Anyone reads it.', why: 'no lock', blocks, about: no, breaks: { card: no, quote: 'it is safe' }, done: ['[see] it is locked'], probe: cmd }], covered: 'all' };
      refused(['verdict', 'V1', '--code', code, '-'], { input: JSON.stringify(verdict) }, why, `${cmd}, blocks ${blocks}`);
    }
  }
}));

test('a text in a program that only looks like a path or a place of the board is taken, and the program runs as it was written', { skip: process.platform === 'win32' && 'a drive letter starts a path there' }, withEnv({}, (e) => {
  const { card } = board(e);
  for (const [i, cmd] of [
    'node -e "process.exit(\'C:\\\\Users b:\\\\n\'.length ? 1 : 0)"',
    'node -e "const f = ({root}) => root; process.exit(f({ root: 1 }))"',
    'node -e "const f = ({ dir }) => dir; process.exit(f({ dir: 1 }))"',
    'node -e "// as /etc/passwd says\nprocess.exit(1)"',
  ].entries()) {
    assert.match(e.ok(['probe', String(card), cmd]), new RegExp(`^P${i + 1} guards card ${card}: red now`, 'm'), cmd);
  }
}));

test('a redirection is no program, wherever it stands in a command', { skip: process.platform === 'win32' && 'the words of sh' }, withEnv({}, (e) => {
  const { card } = board(e);
  for (const [i, cmd] of [
    '( node -e 0 ) >/dev/null 2>&1; exit 1',
    'if (node -e 0) >/dev/null; then exit 1; fi',
    '(cd . && git status -s) >/dev/null 2>&1; exit 1',
    'D=$(mktemp -d) 2>/dev/null; rmdir "$D"; exit 1',
    '>/dev/null node red.mjs',
    '> /dev/null 2>&1 node red.mjs',
    '</dev/null node red.mjs',
    'echo "process.exit(1)" > made.mjs; node made.mjs; r=$?; rm made.mjs; exit $r',
  ].entries()) {
    assert.match(e.ok(['probe', String(card), cmd]), new RegExp(`^P${i + 1} guards card ${card}: red now`, 'm'), cmd);
  }
  const r = e.run(['probe', String(card), '>/dev/null node gone.mjs']);
  assert.match(r.err, /its command runs gone\.mjs, which cannot be found/);
}));

test('a command names a file of its checkout from its top, as {dir}/<file>, and may start a tool that is on the path', withEnv({}, (e) => {
  const { card } = board(e);
  for (const [i, cmd] of ['node red.mjs', 'node {dir}/red.mjs', 'node "{dir}/red.mjs"', `${process.execPath} -e "process.exit(1)"`, 'node red.mjs >/dev/null 2>&1 </dev/null'].entries()) {
    assert.match(e.ok(['probe', String(card), cmd]), new RegExp(`^P${i + 1} guards card ${card}: red now`, 'm'), cmd);
  }
}));

test("a relative path that holds the name of the board's root inside a longer path does not name the main checkout", async () => {
  const { reachProblem } = await import('../../lib/faultshown.mjs');
  assert.equal(reachProblem('/app', 'cat src/app/check.txt', '/work/app-copy'), null);
  assert.equal(reachProblem('/app', 'cat /apple/check.txt', '/work/app-copy'), null);
  assert.match(reachProblem('/app', 'cat /app/check.txt', '/work/app-copy').text, MAIN);
});

test('a new board has no folder for scripts', withEnv({}, (e) => {
  e.board('a shop');
  assert.equal(fs.existsSync(path.join(e.dir, '.minions', 'probes')), false);
  assert.equal(git(e.dir, 'status', '--porcelain'), '');
}));
