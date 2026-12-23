#!/usr/bin/env node
// Shows whether a reworked test file still catches what it caught before. It plants faults in a copy of the checkout, in places the file really runs,
// runs the old version of the file (from the base) and the new one under each, and compares them test by test. Run it in the dev container:
//   node "scripts/Plant faults.mjs" <test file> [--base <ref>] [--was <old path>] [--faults <n>] [--lanes <n>] [--seed <n>] [--least-limit <seconds>]
// With --list it plants faults written by hand instead, each alone in a copy, and runs the one test file that has to turn red:
//   node "scripts/Plant faults.mjs" --list <list file> [--lanes <n>] [--least-limit <seconds>]
// The list file is JSON: [{"file": …, "was": <the text as it stands>, "to": <the text to put there>, "test": <test file>}], paths from the root.
// Exit codes: 0 nothing lost; 1 a test that turned red in the old version stays green in the new one, the new version runs fewer assertions, or a
// fault of the list is missed; 2 a wrong call, the two cannot be compared, or a text of the list does not stand exactly once in its file.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const USAGE = 'usage: node "scripts/Plant faults.mjs" <test file> [--base <ref>] [--was <old path>] [--faults <n>] [--lanes <n>] [--seed <n>] [--least-limit <seconds>]\n       node "scripts/Plant faults.mjs" --list <list file> [--lanes <n>] [--least-limit <seconds>]';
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
  const options = { faults: 20, seed: 11, lanes: Math.min(4, os.availableParallelism()), 'least-limit': 20 };
  const rest = [];
  for (let i = 0; i < argv.length; i++) {
    const named = /^--(base|was|faults|lanes|seed|least-limit|list)$/.exec(argv[i]);
    if (!named) {
      if (argv[i].startsWith('--')) throw new Cannot(USAGE);
      rest.push(argv[i]);
      continue;
    }
    const value = argv[++i];
    if (value === undefined) throw new Cannot(USAGE);
    const key = named[1];
    if (key === 'base' || key === 'was' || key === 'list') options[key] = value;
    else {
      if (!/^[1-9]\d*$/.test(value)) throw new Cannot(USAGE);
      options[key] = Number(value);
    }
  }
  if (options.list ? rest.length || argv.some((a) => ['--base', '--was', '--faults', '--seed'].includes(a)) : rest.length !== 1) throw new Cannot(USAGE);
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

// Node writes its own reports when a run ends, so a run cut short would leave none: this one writes each test as it is heard of.
// The file is run by itself, not under node --test, whose parent in Node 22 gives the whole file the time of one test and keeps nothing of it
function writeReporter(scratch) {
  const file = path.join(scratch, 'reporter.mjs');
  fs.writeFileSync(file, `import fs from 'node:fs';
const append = fs.appendFileSync;
const write = (entry) => append(process.env.PLANTED_FAULTS_REPORT, JSON.stringify(entry) + '\\n');
const CANCELLED = new Set(['cancelledByParent', 'testAborted']);
export default async function* report(events) {
  const path = [];
  const seen = new Map();
  const started = new Map();
  const key = (d) => [d.nesting, d.line, d.column, d.name].join(':');
  for await (const { type, data } of events) {
    // the runner says a test is taken off its queue only when it really starts it; test:start comes for every test it reports
    if (type === 'test:dequeue') started.set(key(data), (started.get(key(data)) ?? 0) + 1);
    if (type === 'test:start') {
      path.length = data.nesting;
      const full = [...path, data.name].join(' > ');
      seen.set(full, (seen.get(full) ?? 0) + 1);
      path.push(seen.get(full) > 1 ? data.name + ' #' + seen.get(full) : data.name);
    }
    if (type !== 'test:pass' && type !== 'test:fail') continue;
    const why = data.details?.error?.failureType;
    // a hook of the file itself is reported under the file's own name, without a start
    if (data.nesting === 0 && data.name.endsWith(process.env.PLANTED_FAULTS_FILE)) {
      if (type === 'test:fail') write({ kind: 'file', outcome: 'failed' });
      continue;
    }
    const ran = (started.get(key(data)) ?? 0) > 0;
    if (ran) started.set(key(data), started.get(key(data)) - 1);
    const kind = data.details?.type === 'suite' ? 'suite' : 'test';
    const name = path.slice(0, data.nesting + 1).join(' > ');
    let outcome = type === 'test:pass' ? 'passed' : 'failed';
    if (data.skip !== undefined || data.todo !== undefined) outcome = 'skipped';
    // a suite whose tests failed did not fail itself
    else if (kind === 'suite' && why === 'subtestsFailed') outcome = 'passed';
    // cancelled after it started: it waited for something that never came. Before that, it never ran
    else if (CANCELLED.has(why) && !ran) outcome = 'unrun';
    write({ kind, name, outcome });
    // a hook of a suite that fails keeps its tests from starting: they are red by it, not left out
    if (kind === 'suite' && why === 'hookFailed') write({ kind: 'hook', name });
  }
}
`);
  return pathToFileURL(file).href;
}

// Node 22 has no limit for one test: --test-timeout is ignored for a file run by itself, and under node --test it cuts the whole file and
// reports none of its tests. So each test is given its limit where it is declared, and its subtests take it from it
function writeTestLimiter(scratch) {
  const names = Object.keys(process.getBuiltinModule('node:test')).filter((k) => k !== 'default');
  const limited = pathToFileURL(path.join(scratch, 'limited.mjs')).href;
  fs.writeFileSync(path.join(scratch, 'limited.mjs'), `const real = process.getBuiltinModule('node:test');
const timeout = Number(process.env.PLANTED_FAULTS_LIMIT);
const DECLARES = new Set(['test', 'it', 'only']);
const wrapped = new Map();
const limited = (fn) => {
  if (!wrapped.has(fn)) wrapped.set(fn, new Proxy(fn, {
    apply(target, self, args) {
      const body = args.find((a) => typeof a === 'function');
      const name = typeof args[0] === 'string' ? [args[0]] : [];
      const options = args.find((a) => a && typeof a === 'object');
      return Reflect.apply(target, self, [...name, { timeout, ...options }, ...(body ? [body] : [])]);
    },
    get(target, key) { const v = Reflect.get(target, key); return DECLARES.has(key) ? limited(v) : v; },
  }));
  return wrapped.get(fn);
};
${names.map((n) => `export const ${n}_ = ${['test', 'it', 'only'].includes(n) ? `limited(real.${n})` : `real.${n}`};`).join('\n')}
export { ${names.map((n) => `${n}_ as ${n}`).join(', ')} };
export default limited(real);
`);
  const register = path.join(scratch, 'limit.mjs');
  fs.writeFileSync(register, `import { registerHooks } from 'node:module';
registerHooks({ resolve(specifier, context, next) {
  return /^(?:node:)?test$/.test(specifier) ? { url: ${JSON.stringify(limited)}, shortCircuit: true } : next(specifier, context);
} });
`);
  return pathToFileURL(register).href;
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

function entriesOf(entries) {
  for (const { kind, name } of entries) {
    if (kind !== 'hook') continue;
    for (const t of entries) if (t.outcome === 'unrun' && t.name.startsWith(`${name} > `)) t.outcome = 'failed';
  }
  return {
    tests: entries.filter((e) => e.kind === 'test'),
    suites: entries.filter((e) => e.kind === 'suite'),
    fileFailed: entries.some((e) => e.kind === 'file'),
  };
}

const sizeOf = (file) => fs.statSync(file, { throwIfNoEntry: false })?.size ?? 0;

function runTests({ scratch, dir, file, limit, tests = 0, env = {} }) {
  const mark = `${process.pid}-${++runs}`;
  const report = path.join(scratch, `report-${runs}.jsonl`);
  const tmp = path.join(scratch, 'tmp', String(runs));
  fs.mkdirSync(tmp, { recursive: true });
  const environment = { ...process.env, ...env, TMPDIR: tmp, [MARK]: mark, PLANTED_FAULTS_REPORT: report, PLANTED_FAULTS_FILE: path.basename(file) };
  delete environment.NODE_TEST_CONTEXT;
  const reporter = pathToFileURL(path.join(scratch, 'reporter.mjs')).href;
  const started = process.hrtime.bigint();
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [`--test-reporter=${reporter}`, '--test-reporter-destination=stdout', `./${file}`], { cwd: dir, env: environment, stdio: 'ignore', detached: true });
    live.add({ child, mark });
    let killed = false;
    let size = 0;
    let silent = 0;
    // the run is cut after a silence, not after a total: each test that waits for something a fault broke takes its whole limit, and those behind it
    // still have to run. With as many results as the file has tests, only what a broken test left behind keeps the process, so the silence is short
    const timer = setInterval(() => {
      const now = sizeOf(report);
      silent = now > size ? 0 : silent + 1;
      size = now;
      const all = silent >= 5 && tests && size && fs.readFileSync(report, 'utf8').split('\n').length > tests;
      if (all || silent * 1000 >= limit * 2) {
        killed = true;
        killGroup(child.pid);
      }
    }, 1000);
    child.on('error', reject);
    child.on('close', (status) => {
      clearInterval(timer);
      killGroup(child.pid);
      sweep(mark);
      for (const entry of live) if (entry.child === child) live.delete(entry);
      const seconds = Number(process.hrtime.bigint() - started) / 1e9;
      const text = fs.existsSync(report) ? fs.readFileSync(report, 'utf8') : '';
      fs.rmSync(report, { force: true });
      fs.rmSync(tmp, { recursive: true, force: true });
      resolve({ ...entriesOf(text.split('\n').slice(0, -1).map((line) => JSON.parse(line))), status, killed, seconds });
    });
  });
}

const tally = (entries, ...outcomes) => {
  const counts = new Map();
  for (const t of entries) if (outcomes.includes(t.outcome)) counts.set(t.name, (counts.get(t.name) ?? 0) + 1);
  return counts;
};

// A test is red when it ran and failed, in its body, its setup or its clean-up, and green when it ran or skipped itself and did not fail. Neither: it did
// not run, so there is nothing to compare. A suite and the file can also fail by themselves, with every test green
function readUnderFault(version, result) {
  const failed = tally(result.tests, 'failed');
  const quiet = tally(result.tests, 'passed', 'skipped');
  const red = new Set(version.names.filter((n) => failed.has(n)));
  const green = new Set(version.names.filter((n) => !failed.has(n) && (quiet.get(n) ?? 0) >= version.passes.get(n)));
  const suites = new Map(result.suites.filter((t) => t.outcome !== 'unrun').map((t) => [t.name, t.outcome === 'failed' ? 'red' : 'green']));
  const heard = version.names.every((n) => red.has(n) || green.has(n));
  const ended = !result.killed;
  let file = 'unknown';
  // 'covered': a test or a suite already tells that this run is red
  if (red.size || [...suites.values()].includes('red')) file = 'covered';
  else if (result.fileFailed || (ended && heard && result.status !== 0)) file = 'red';
  else if (ended && result.status === 0) file = 'green';
  return { red, green, suites, heard, file };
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
    const bad = [...result.tests, ...result.suites].filter((t) => t.outcome === 'failed' || t.outcome === 'unrun').map((t) => `"${t.name}"`);
    if (result.killed || result.status !== 0 || result.fileFailed || !result.tests.length || bad.length) {
      throw new Cannot(`the ${side.name} version of ${side.file} is not green without any fault${bad.length ? `: ${bad.join(', ')}` : ''}: nothing can be compared`);
    }
  }
  const passes = tally(plain.tests, 'passed');
  for (const t of plain.tests) if (t.outcome !== 'passed') passes.delete(t.name);
  return {
    names: [...passes.keys()],
    passes,
    results: plain.tests.length,
    suites: [...new Set(plain.suites.filter((t) => t.outcome === 'passed').map((t) => t.name))],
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

function faultsIn(file, text, on) {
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

function chooseFaults(faults, count, seed) {
  let state = seed;
  const random = () => (state = (state * 48271) % 2147483647) / 2147483647;
  const shuffled = (list) => list.map((f) => [random(), f]).sort((a, b) => a[0] - b[0]).map(([, f]) => f);
  const sorted = [...faults].sort((a, b) => a.file.localeCompare(b.file) || a.at - b.at);
  return [...shuffled(sorted.filter((f) => f.refusal)), ...shuffled(sorted.filter((f) => !f.refusal))].slice(0, count);
}

async function underFault(scratch, fault, side, { limit, tests }, limiter) {
  const target = path.join(side.dir, fault.file);
  const text = fs.readFileSync(target, 'utf8');
  fs.writeFileSync(target, text.slice(0, fault.at) + fault.to + text.slice(fault.at + fault.was.length));
  try {
    const env = { NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ''} --import=${limiter}`.trim(), PLANTED_FAULTS_LIMIT: String(limit) };
    return await runTests({ scratch, dir: side.dir, file: side.file, limit, tests, env });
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
  writeReporter(scratch);
  const limiter = writeTestLimiter(scratch);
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

  const runOf = (b) => ({ limit: Math.max(options['least-limit'] * 1000, Math.round(b.seconds * 5000)), tests: b.results });
  const results = new Array(faults.length);
  let next = 0;
  await Promise.all(lanes.map(async ([a, b]) => {
    while (next < faults.length) {
      const i = next++;
      results[i] = { old: await underFault(scratch, faults[i], a, runOf(before), limiter), new: await underFault(scratch, faults[i], b, runOf(after), limiter) };
    }
  }));

  const every = [...new Set([...before.names, ...after.names])];
  const caughtByOld = new Set();
  const caughtByNew = new Set();
  const lost = [];
  const aside = [];
  const uncompared = [];
  let caught = 0;
  faults.forEach((fault, i) => {
    const { old: o, new: n } = results[i];
    const was = readUnderFault(before, o);
    const now = readUnderFault(after, n);
    if (o.killed && n.killed && !was.heard && !now.heard) aside.push(fault);
    for (const name of now.red) caughtByNew.add(name);
    for (const name of was.red) caughtByOld.add(name);
    if (was.file === 'red' || was.file === 'covered') caught += 1;
    const quiet = now.heard && !now.red.size && now.file !== 'covered';
    if (o.killed && !n.killed && !was.heard && quiet) lost.push(`lost: no test of the new version turns red, and the old version never ended: ${spot(fault)}`);
    const nothing = [];
    const judge = (label, known, gone, kept) => {
      if (!known) nothing.push(label);
      else if (gone) lost.push(`lost: ${label} ${kept ? 'stays green' : 'is gone'} in the new version: ${spot(fault)}`);
    };
    for (const name of before.names) {
      const kept = after.passes.has(name);
      const known = (was.red.has(name) || was.green.has(name)) && (kept ? now.red.has(name) || now.green.has(name) : now.heard);
      judge(`"${name}"`, known, was.red.has(name) && !now.red.has(name), kept);
    }
    for (const name of before.suites) {
      const kept = after.suites.includes(name);
      const known = was.suites.has(name) && (kept ? now.suites.has(name) : now.heard);
      judge(`the suite "${name}" itself`, known, was.suites.get(name) === 'red' && (kept ? now.suites.get(name) === 'green' : quiet), kept);
    }
    // the file itself: a hook outside every test, or an error after the last one
    if (was.heard && (was.file === 'unknown' || (was.file === 'red' && now.file === 'unknown'))) nothing.push('the end of the file');
    else if (was.file === 'red' && now.file === 'green') lost.push(`lost: the end of the file stays green in the new version: ${spot(fault)}`);
    if (nothing.length) uncompared.push({ fault, nothing });
  });
  const fewer = after.assertions < before.assertions;

  const out = [`${file}${old === file ? '' : ` (was ${old})`} against ${base.slice(0, 8)}: ${faults.length} faults planted, ${caught} caught by the old version`];
  for (const [name, b] of [['old', before], ['new', after]]) {
    out.push(`${name}: ${b.names.length} tests, ${b.assertions} assertions, ${b.seconds.toFixed(1)} s, ${b.gitStarts} git starts`);
  }
  out.push(...lost);
  if (fewer) out.push(`lost: the new version runs ${after.assertions} assertions, the old one ran ${before.assertions}`);
  for (const fault of aside) out.push(`neither version ended: ${spot(fault)}`);
  for (const { fault, nothing } of uncompared) {
    const tests = nothing.filter((n) => n.startsWith('"'));
    const rest = nothing.filter((n) => !n.startsWith('"'));
    const all = tests.length === before.names.length && tests.length > 1;
    const which = [...(all ? [`all ${tests.length} tests`] : tests), ...rest].join(', ');
    out.push(`compared nothing under ${spot(fault)}: ${which}`);
  }
  for (const name of every) {
    const inNew = after.names.includes(name);
    if (inNew ? !caughtByNew.has(name) : !caughtByOld.has(name)) out.push(`no fault turned red: "${name}"${inNew ? '' : ' (only in the old version)'}`);
  }
  if (!lost.length && !fewer) out.push(`nothing the old version caught is missed${uncompared.length ? ` in what was compared: ${uncompared.length} of ${faults.length} faults left some tests uncompared` : ''}`);
  console.log(out.join('\n'));
  return lost.length || fewer ? 1 : 0;
}

export function readList(text) {
  let list;
  try {
    list = JSON.parse(text);
  } catch {
    throw new Cannot('the list of faults is not JSON');
  }
  const whole = (f) => f && ['file', 'was', 'to', 'test'].every((key) => typeof f[key] === 'string') && f.was !== '' && f.was !== f.to;
  if (!Array.isArray(list) || !list.length || !list.every(whole)) throw new Cannot('the list of faults holds no list of {"file", "was", "to", "test"}, each a text and "was" another one than "to"');
  return list.map(({ file, was, to, test }) => ({ file, was, to, test }));
}

async function plantList(options, scratch) {
  const top = spawnSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' });
  if (top.status !== 0) throw new Cannot('this is not a checkout of a git repository');
  const root = fs.realpathSync(top.stdout.trim());
  if (!fs.existsSync(options.list)) throw new Cannot(`there is no file ${options.list}`);
  const list = readList(fs.readFileSync(options.list, 'utf8'));
  const files = new Set(listed(git(root, ['ls-files', '-z', '--cached', '--others', '--exclude-standard'])));
  for (const name of list.flatMap((f) => [f.file, f.test])) if (!files.has(name) || !fs.existsSync(path.join(root, name))) throw new Cannot(`the checkout has no file ${name}`);
  writeReporter(scratch);
  const limiter = writeTestLimiter(scratch);
  const lanes = Array.from({ length: Math.min(options.lanes, list.length) }, (_, i) => {
    const dir = path.join(scratch, `list-${i}`);
    makeCopy(root, dir);
    commitCopy(dir);
    return dir;
  });
  const redIn = (result) => [...result.tests, ...result.suites].filter((t) => t.outcome === 'failed').map((t) => `"${t.name}"`);
  const limits = new Map();
  for (const test of new Set(list.map((f) => f.test))) {
    const result = await runTests({ scratch, dir: lanes[0], file: test, limit: 600_000 });
    if (result.killed || result.status !== 0 || result.fileFailed || !result.tests.length || redIn(result).length) {
      throw new Cannot(`${test} is not green without any fault${redIn(result).length ? `: ${redIn(result).join(', ')}` : ''}: no fault can be tried with it`);
    }
    limits.set(test, { limit: Math.max(options['least-limit'] * 1000, Math.round(result.seconds * 5000)), tests: result.tests.length + result.suites.length });
  }
  const results = new Array(list.length);
  let next = 0;
  await Promise.all(lanes.map(async (dir) => {
    while (next < list.length) {
      const i = next++;
      const fault = list[i];
      const text = fs.readFileSync(path.join(dir, fault.file), 'utf8');
      const stands = text.split(fault.was).length - 1;
      const at = text.indexOf(fault.was);
      if (stands !== 1) {
        results[i] = { stands };
        continue;
      }
      const line = text.slice(0, at).split('\n').length;
      const result = await underFault(scratch, { file: fault.file, at, was: fault.was, to: fault.to }, { dir, file: fault.test }, limits.get(fault.test), limiter);
      results[i] = { line, red: redIn(result), caught: result.killed || result.status !== 0 || result.fileFailed || redIn(result).length > 0 };
    }
  }));
  const out = list.map((fault, i) => {
    const { stands, line, red, caught } = results[i];
    const which = `fault ${i + 1}, ${fault.file}`;
    if (stands !== undefined) return `not planted: ${which}: its text stands ${stands} times in the file, not exactly once`;
    if (!caught) return `missed: ${which}:${line}: ${fault.test} stays green`;
    return `caught: ${which}:${line}: ${red.length ? red.join(', ') : `${fault.test} is red, no test of it is named`}`;
  });
  const count = (test) => results.filter(test).length;
  const missed = count((r) => r.caught === false);
  const unplanted = count((r) => r.stands !== undefined);
  out.push(`${list.length} faults of the list: ${count((r) => r.caught)} caught, ${missed} missed, ${unplanted} not planted`);
  console.log(out.join('\n'));
  if (missed) return 1;
  return unplanted ? 2 : 0;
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
    return await (options.list ? plantList : compare)(options, scratch);
  } catch (error) {
    console.error(error instanceof Cannot ? error.message : error.stack);
    return 2;
  } finally {
    clear();
  }
}

const self = fileURLToPath(import.meta.url);
if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(self)) process.exitCode = await main(process.argv.slice(2));
