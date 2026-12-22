#!/usr/bin/env node
// Shows whether a reworked test file still catches what it caught before. It plants faults in a copy of the checkout, in places the file really runs,
// runs the old version of the file (from the base) and the new one under each, and compares them test by test. Run it in the dev container:
//   node "scripts/Plant faults.mjs" <test file> [--base <ref>] [--was <old path>] [--faults <n>] [--lanes <n>] [--seed <n>]
// Exit codes: 0 nothing lost; 1 a test that turned red in the old version stays green in the new one, or the new version runs fewer assertions;
// 2 a wrong call, or the two cannot be compared.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseJunit } from '../skills/minions/scripts/lib/outcomes.mjs';

const USAGE = 'usage: node "scripts/Plant faults.mjs" <test file> [--base <ref>] [--was <old path>] [--faults <n>] [--lanes <n>] [--seed <n>]';
const MARK = 'PLANTED_FAULTS_RUN';

const OPERATORS = [
  { re: /throw new \w*(?:Refusal|Error)\(/g, to: (m) => m.replace('throw', 'void'), what: 'a refusal is dropped', refusal: true },
  { re: / === /g, to: () => ' !== ', what: '=== turned into !==' },
  { re: / !== /g, to: () => ' === ', what: '!== turned into ===' },
  { re: / && /g, to: () => ' || ', what: '&& turned into ||' },
  { re: / \|\| /g, to: () => ' && ', what: '|| turned into &&' },
  { re: /\bif \(!/g, to: () => 'if (', what: 'a not is lost' },
  { re: /\breturn true\b/g, to: () => 'return false', what: 'true turned into false' },
  { re: /\breturn false\b/g, to: () => 'return true', what: 'false turned into true' },
];

class Cannot extends Error {}

const isTestSide = (file) => file.split('/').includes('tests') || /\.test\.[cm]?js$/.test(file);

function parseArgs(argv) {
  const options = { faults: 20, seed: 11, lanes: Math.min(4, os.availableParallelism()) };
  const rest = [];
  for (let i = 0; i < argv.length; i++) {
    const named = /^--(base|was|faults|lanes|seed)$/.exec(argv[i]);
    if (!named) {
      if (argv[i].startsWith('--')) throw new Cannot(USAGE);
      rest.push(argv[i]);
      continue;
    }
    const value = argv[++i];
    if (value === undefined) throw new Cannot(USAGE);
    const key = named[1];
    if (key === 'base' || key === 'was') options[key] = value;
    else {
      if (!/^[1-9]\d*$/.test(value)) throw new Cannot(USAGE);
      options[key] = Number(value);
    }
  }
  if (rest.length !== 1) throw new Cannot(USAGE);
  return { ...options, file: rest[0] };
}

function git(root, args, { allow = false } = {}) {
  const run = spawnSync('git', ['-C', root, ...args], { encoding: 'buffer', maxBuffer: 1 << 28 });
  if (run.status !== 0) {
    if (allow) return null;
    throw new Cannot(`git ${args.join(' ')} failed: ${String(run.stderr || run.error?.message).trim()}`);
  }
  return run.stdout;
}

const listed = (buffer) => String(buffer).split('\0').filter(Boolean);

function findBase(root, asked) {
  if (asked) return String(git(root, ['rev-parse', '--verify', `${asked}^{commit}`])).trim();
  for (const branch of ['main', 'origin/main']) {
    const at = git(root, ['merge-base', 'HEAD', branch], { allow: true });
    if (at) return String(at).trim();
  }
  throw new Cannot('no branch main to take the old version from: name it with --base <ref>');
}

function findOld(root, base, file, was) {
  const inBase = listed(git(root, ['ls-tree', '-r', '-z', '--name-only', base]));
  const has = new Set(inBase);
  if (was) {
    if (!has.has(was)) throw new Cannot(`the base has no file ${was}`);
    return { old: was, inBase };
  }
  if (has.has(file)) return { old: file, inBase };
  const changes = listed(git(root, ['diff', '-M', '--name-status', '-z', base]));
  for (let i = 0; i < changes.length; i++) {
    if (!/^[RC]/.test(changes[i])) i += 1;
    else if (changes[i + 2] === file) return { old: changes[i + 1], inBase };
    else i += 2;
  }
  const same = inBase.filter((f) => path.posix.basename(f) === path.posix.basename(file));
  if (same.length === 1) return { old: same[0], inBase };
  throw new Cannot(`cannot tell which file of the base ${file} was: name it with --was <old path>`);
}

// the copy holds the files of the checkout as they stand, uncommitted ones included, under a git repository of its own, so nothing a run does reaches the checkout
function makeCopy(root, to) {
  for (const file of listed(git(root, ['ls-files', '-z', '--cached', '--others', '--exclude-standard']))) {
    const from = path.join(root, file);
    const stat = fs.lstatSync(from, { throwIfNoEntry: false });
    if (!stat) continue;
    const target = path.join(to, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    if (stat.isSymbolicLink()) fs.symlinkSync(fs.readlinkSync(from), target);
    else if (stat.isFile()) fs.copyFileSync(from, target);
  }
}

function commitCopy(dir) {
  git(dir, ['init', '-q', '-b', 'main']);
  git(dir, ['add', '-A']);
  git(dir, ['-c', 'user.name=copy', '-c', 'user.email=copy@localhost', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', 'commit', '-q', '--allow-empty', '-m', 'copy']);
}

function overlayOld(root, base, inBase, old, dir) {
  for (const file of inBase.filter((f) => f === old || isTestSide(f))) {
    const target = path.join(dir, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.rmSync(target, { force: true });
    fs.writeFileSync(target, git(root, ['cat-file', 'blob', `${base}:${file}`]));
  }
}

function writeAssertionCounter(scratch) {
  const counting = path.join(scratch, 'counting.mjs');
  const register = path.join(scratch, 'register.mjs');
  const names = Object.keys(process.getBuiltinModule('node:assert')).filter((k) => /^[a-zA-Z]+$/.test(k) && k !== 'default');
  fs.writeFileSync(counting, `import fs from 'node:fs';
const real = process.getBuiltinModule('node:assert');
let ran = 0;
const wrapped = new Map();
const counted = (fn) => {
  if (!wrapped.has(fn)) wrapped.set(fn, new Proxy(fn, {
    apply(target, self, args) { ran += 1; return Reflect.apply(target, self, args); },
    get(target, key) { const v = Reflect.get(target, key); return typeof v === 'function' && !/^[A-Z]/.test(String(key)) ? counted(v) : v; },
  }));
  return wrapped.get(fn);
};
process.on('exit', () => { if (ran && process.env.PLANTED_FAULTS_ASSERTIONS) fs.appendFileSync(process.env.PLANTED_FAULTS_ASSERTIONS, ran + '\\n'); });
export const loose = counted(real);
export const strict = counted(real.strict);
`);
  const moduleOf = (which) => {
    const file = path.join(scratch, `assert-${which}.mjs`);
    const lines = names.map((n) => `export const ${n}_ = which.${n};`).join('\n');
    fs.writeFileSync(file, `import { ${which} as which } from './counting.mjs';\nexport default which;\n${lines}\nexport { ${names.map((n) => `${n}_ as ${n}`).join(', ')} };\n`);
    return pathToFileURL(file).href;
  };
  const urls = { loose: moduleOf('loose'), strict: moduleOf('strict') };
  fs.writeFileSync(register, `import { registerHooks } from 'node:module';
const urls = ${JSON.stringify(urls)};
registerHooks({ resolve(specifier, context, next) {
  const m = /^(?:node:)?assert(\\/strict)?$/.exec(specifier);
  return m ? { url: m[1] ? urls.strict : urls.loose, shortCircuit: true } : next(specifier, context);
} });
`);
  return pathToFileURL(register).href;
}

function writeGitCounter(scratch) {
  const real = (process.env.PATH ?? '').split(path.delimiter).map((d) => path.join(d, 'git')).find((f) => fs.existsSync(f));
  const dir = path.join(scratch, 'bin');
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'git'), `#!/bin/sh\n[ -z "$PLANTED_FAULTS_GIT" ] || echo start >> "$PLANTED_FAULTS_GIT"\nexec '${real.replace(/'/g, "'\\''")}' "$@"\n`, { mode: 0o755 });
  return dir;
}

// the tests of a tool start processes that outlive them in groups of their own; each inherits the mark of its run, and Linux shows it
function sweep(mark) {
  let pids;
  try {
    pids = fs.readdirSync('/proc').filter((p) => /^\d+$/.test(p) && Number(p) !== process.pid);
  } catch {
    return;
  }
  for (const pid of pids) {
    try {
      if (fs.readFileSync(`/proc/${pid}/environ`, 'utf8').split('\0').includes(`${MARK}=${mark}`)) process.kill(Number(pid), 'SIGKILL');
    } catch {
      // gone, or another user's
    }
  }
}

const live = new Set();

function killGroup(pid) {
  try {
    process.kill(-pid, 'SIGKILL');
  } catch {
    // the group is gone
  }
}

let runs = 0;

function runTests({ scratch, dir, file, limit, env = {} }) {
  const mark = `${process.pid}-${++runs}`;
  const report = path.join(scratch, `report-${runs}.xml`);
  const tmp = path.join(scratch, 'tmp', String(runs));
  fs.mkdirSync(tmp, { recursive: true });
  const environment = { ...process.env, ...env, TMPDIR: tmp, [MARK]: mark };
  delete environment.NODE_TEST_CONTEXT;
  const started = process.hrtime.bigint();
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--test', `--test-timeout=${limit}`, '--test-reporter=junit', `--test-reporter-destination=${report}`, `./${file}`], { cwd: dir, env: environment, stdio: 'ignore', detached: true });
    live.add({ child, mark });
    let killed = false;
    const timer = setTimeout(() => {
      killed = true;
      killGroup(child.pid);
    }, limit * 2);
    child.on('error', reject);
    child.on('close', () => {
      clearTimeout(timer);
      killGroup(child.pid);
      sweep(mark);
      for (const entry of live) if (entry.child === child) live.delete(entry);
      const seconds = Number(process.hrtime.bigint() - started) / 1e9;
      const text = fs.existsSync(report) ? fs.readFileSync(report, 'utf8') : '';
      fs.rmSync(report, { force: true });
      fs.rmSync(tmp, { recursive: true, force: true });
      resolve({ tests: parseJunit(text).map((t) => ({ ...t, name: t.name.replace(/^test > /, '') })), killed, seconds });
    });
  });
}

const testNames = (result) => [...new Set(result.tests.map((t) => t.name))];

// a test turned red when it did not pass: it failed, or the run broke before it could be listed
function turnedRed(names, result) {
  const passed = new Set(result.tests.filter((t) => t.outcome === 'passed').map((t) => t.name));
  const failed = new Set(result.tests.filter((t) => t.outcome !== 'passed').map((t) => t.name));
  return new Set(names.filter((n) => !passed.has(n) || failed.has(n)));
}

async function baseline(scratch, gitDir, register, side) {
  const gitLog = path.join(scratch, `${side.name}-git`);
  const assertions = path.join(scratch, `${side.name}-assertions`);
  const plain = await runTests({
    scratch, dir: side.dir, file: side.file, limit: 600_000,
    env: { PATH: `${gitDir}${path.delimiter}${process.env.PATH}`, PLANTED_FAULTS_GIT: gitLog },
  });
  const counted = await runTests({
    scratch, dir: side.dir, file: side.file, limit: 600_000,
    env: { NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ''} --import=${register}`.trim(), PLANTED_FAULTS_ASSERTIONS: assertions },
  });
  const lines = (f) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8').split('\n').filter(Boolean) : []);
  for (const result of [plain, counted]) {
    const bad = result.tests.filter((t) => t.outcome === 'failed').map((t) => `"${t.name}"`);
    if (result.killed || !result.tests.length || bad.length) {
      throw new Cannot(`the ${side.name} version of ${side.file} is not green without any fault${bad.length ? `: ${bad.join(', ')}` : ''}: nothing can be compared`);
    }
  }
  return {
    names: testNames(plain).filter((n) => plain.tests.every((t) => t.name !== n || t.outcome === 'passed')),
    seconds: plain.seconds,
    gitStarts: lines(gitLog).length,
    assertions: lines(assertions).reduce((sum, n) => sum + Number(n), 0),
  };
}

async function ranPlaces(scratch, side) {
  const coverage = path.join(scratch, 'coverage');
  await runTests({ scratch, dir: side.dir, file: side.file, limit: 600_000, env: { NODE_V8_COVERAGE: coverage } });
  const ran = new Map();
  for (const name of fs.existsSync(coverage) ? fs.readdirSync(coverage) : []) {
    let data;
    try {
      data = JSON.parse(fs.readFileSync(path.join(coverage, name), 'utf8'));
    } catch {
      continue;
    }
    for (const script of data.result) {
      if (!script.url.startsWith('file:')) continue;
      const file = path.relative(side.dir, fileURLToPath(script.url)).split(path.sep).join('/');
      if (file.startsWith('..') || isTestSide(file) || file.split('/').includes('node_modules') || !/\.[cm]?js$/.test(file)) continue;
      const source = path.join(side.dir, file);
      if (!fs.existsSync(source)) continue;
      const on = new Uint8Array(fs.readFileSync(source, 'utf8').length);
      const ranges = script.functions.flatMap((f) => f.ranges).sort((a, b) => (b.endOffset - b.startOffset) - (a.endOffset - a.startOffset));
      for (const range of ranges) on.fill(range.count > 0 ? 1 : 0, range.startOffset, range.endOffset);
      const was = ran.get(file);
      if (was) for (let i = 0; i < on.length; i++) was[i] |= on[i];
      else ran.set(file, on);
    }
  }
  return ran;
}

export function faultsIn(file, text, on) {
  const faults = [];
  for (const { re, to, what, refusal } of OPERATORS) {
    for (const m of text.matchAll(re)) {
      if (!on[m.index]) continue;
      const start = text.lastIndexOf('\n', m.index) + 1;
      if (/^\s*(\/\/|\/?\*)/.test(text.slice(start, m.index + 1))) continue;
      faults.push({ file, at: m.index, was: m[0], to: to(m[0]), what, refusal: Boolean(refusal), line: text.slice(0, m.index).split('\n').length });
    }
  }
  return faults;
}

export function chooseFaults(faults, count, seed) {
  let state = seed;
  const random = () => (state = (state * 48271) % 2147483647) / 2147483647;
  const shuffled = (list) => list.map((f) => [random(), f]).sort((a, b) => a[0] - b[0]).map(([, f]) => f);
  const sorted = [...faults].sort((a, b) => a.file.localeCompare(b.file) || a.at - b.at);
  return [...shuffled(sorted.filter((f) => f.refusal)), ...shuffled(sorted.filter((f) => !f.refusal))].slice(0, count);
}

async function underFault(scratch, fault, side, limit) {
  const target = path.join(side.dir, fault.file);
  const text = fs.readFileSync(target, 'utf8');
  fs.writeFileSync(target, text.slice(0, fault.at) + fault.to + text.slice(fault.at + fault.was.length));
  try {
    return await runTests({ scratch, dir: side.dir, file: side.file, limit });
  } finally {
    fs.writeFileSync(target, text);
  }
}

const spot = (f) => `${f.file}:${f.line}, ${f.what}`;

async function compare(options, scratch) {
  const top = spawnSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' });
  if (top.status !== 0) throw new Cannot('this is not a checkout of a git repository');
  const root = fs.realpathSync(top.stdout.trim());
  const given = path.resolve(options.file);
  if (!fs.existsSync(given)) throw new Cannot(`there is no file ${options.file}`);
  const file = path.relative(root, fs.realpathSync(given)).split(path.sep).join('/');
  const base = findBase(root, options.base);
  const { old, inBase } = findOld(root, base, file, options.was);

  const gitDir = writeGitCounter(scratch);
  const register = writeAssertionCounter(scratch);
  const lanes = Array.from({ length: options.lanes }, (_, i) => {
    const sides = [{ name: 'old', file: old, dir: path.join(scratch, `${i}o`) }, { name: 'new', file, dir: path.join(scratch, `${i}n`) }];
    for (const side of sides) {
      makeCopy(root, side.dir);
      if (side.name === 'old') overlayOld(root, base, inBase, old, side.dir);
      commitCopy(side.dir);
    }
    return sides;
  });

  const [oldSide, newSide] = lanes[0];
  const before = await baseline(scratch, gitDir, register, oldSide);
  const after = await baseline(scratch, gitDir, register, newSide);
  const ran = await ranPlaces(scratch, oldSide);
  const spots = [...ran].flatMap(([name, on]) => faultsIn(name, fs.readFileSync(path.join(oldSide.dir, name), 'utf8'), on))
    .filter((f) => {
      const other = path.join(newSide.dir, f.file);
      return fs.existsSync(other) && fs.readFileSync(other, 'utf8') === fs.readFileSync(path.join(oldSide.dir, f.file), 'utf8');
    });
  const faults = chooseFaults(spots, options.faults, options.seed);
  if (!faults.length) throw new Cannot(`no place to plant a fault: ${old} runs no code of the repository that a fault fits`);

  const limitOf = (b) => Math.max(20_000, Math.round(b.seconds * 5000));
  const results = new Array(faults.length);
  let next = 0;
  await Promise.all(lanes.map(async ([a, b]) => {
    while (next < faults.length) {
      const i = next++;
      results[i] = { old: await underFault(scratch, faults[i], a, limitOf(before)), new: await underFault(scratch, faults[i], b, limitOf(after)) };
    }
  }));

  const every = [...new Set([...before.names, ...after.names])];
  const caughtByOld = new Set();
  const caughtByNew = new Set();
  const lost = [];
  const aside = [];
  let caught = 0;
  faults.forEach((fault, i) => {
    const { old: o, new: n } = results[i];
    if (o.killed && n.killed) {
      aside.push(fault);
      return;
    }
    const redOld = turnedRed(before.names, o);
    const redNew = turnedRed(after.names, n);
    for (const name of redNew) caughtByNew.add(name);
    if (o.killed) {
      if (!redNew.size) lost.push(`lost: no test of the new version turns red, and the old version never ended: ${spot(fault)}`);
      return;
    }
    if (redOld.size) caught += 1;
    for (const name of redOld) {
      caughtByOld.add(name);
      if (redNew.has(name)) continue;
      // a run of the new version that never ended did not stay green
      if (n.killed) continue;
      lost.push(`lost: "${name}" ${after.names.includes(name) ? 'stays green' : 'is gone'} in the new version: ${spot(fault)}`);
    }
  });
  const fewer = after.assertions < before.assertions;

  const out = [`${file}${old === file ? '' : ` (was ${old})`} against ${base.slice(0, 8)}: ${faults.length} faults planted, ${caught} caught by the old version`];
  for (const [name, b] of [['old', before], ['new', after]]) {
    out.push(`${name}: ${b.names.length} tests, ${b.assertions} assertions, ${b.seconds.toFixed(1)} s, ${b.gitStarts} git starts`);
  }
  out.push(...lost);
  if (fewer) out.push(`lost: the new version runs ${after.assertions} assertions, the old one ran ${before.assertions}`);
  for (const fault of aside) out.push(`set aside, neither version ended: ${spot(fault)}`);
  for (const name of every) {
    const inNew = after.names.includes(name);
    if (inNew ? !caughtByNew.has(name) : !caughtByOld.has(name)) out.push(`no fault turned red: "${name}"${inNew ? '' : ' (only in the old version)'}`);
  }
  if (!lost.length && !fewer) out.push('nothing the old version caught is missed');
  console.log(out.join('\n'));
  return lost.length || fewer ? 1 : 0;
}

async function main(argv) {
  let scratch;
  const clear = () => {
    for (const { child, mark } of live) {
      killGroup(child.pid);
      sweep(mark);
    }
    if (scratch) fs.rmSync(scratch, { recursive: true, force: true });
  };
  const stop = () => {
    clear();
    process.exit(2);
  };
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, stop);
  try {
    const options = parseArgs(argv);
    scratch = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'faults-')));
    return await compare(options, scratch);
  } catch (error) {
    console.error(error instanceof Cannot ? error.message : error.stack);
    return 2;
  } finally {
    clear();
  }
}

const self = fileURLToPath(import.meta.url);
if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(self)) process.exitCode = await main(process.argv.slice(2));
