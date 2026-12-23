import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from './spawns.mjs';
import { shq, runLabel, runName } from './util.mjs';

const READERS = ['junit', 'tap'];
export const TESTS_MARK = '{tests}';
const READ_TIMEOUT_MS = 120000;

// the exit code of a run the tool stopped at its time limit, as timeout(1) gives it
export const CUT_OFF = 124;
// what a shell exits with when it cannot start a command: found but not runnable, not found, and the second as cmd.exe says it in a batch file
const CANNOT_START = [126, 127, 9009];

// a check whose command could not start, a missing program for one: it said nothing of the work. A probe is no check: it says that it could not look by any exit but 0 and 1
// The one reading of what a command that shows a defect ended with: only exit 1 says the fault is there and only exit 0 that it is not; every other end
// (a signal, a time limit, a command or a shell that did not start, an error it did not catch) looked at nothing.
export const readShown = (run) => (run?.state !== 'done' ? 'blind' : run.exit === 0 ? 'passed' : run.exit === 1 && !run.uncaught ? 'fault' : 'blind');

export const couldNotStart = (run) => !run.probe && run.check !== 'probe' && CANNOT_START.includes(run.exit);

// the one result a check has under its own name, whatever its reader lists: none when it could not start, was cut off, or ran only chosen tests
export function ownOutcome(run) {
  if (!run || run.probe || run.check === 'probe' || run.asked || (run.state ?? 'done') !== 'done' || run.exit == null) return null;
  if (run.exit === CUT_OFF || couldNotStart(run)) return null;
  return run.exit === 0 ? 'passed' : 'failed';
}

// whether the name a criterion or a finding gives is the check itself, not one of the results its reader lists
export const namesCheck = (check, names) => names.includes(check);

// checks.<name>.outcomes: `junit <report file>`, `tap <report file>` or `command <command that prints "<outcome> <name>" per test>`
export function outcomesProblem(raw) {
  const m = String(raw).trim().match(/^(\S+)\s+(\S[\s\S]*)$/);
  if (m && (READERS.includes(m[1]) || m[1] === 'command')) return null;
  return 'is junit <report file>, tap <report file>, or command <a command that prints one line per test: passed, failed or skipped, then its name>';
}

export function readerOf(raw) {
  if (raw == null || outcomesProblem(raw)) return null;
  const [, how, rest] = String(raw).trim().match(/^(\S+)\s+(\S[\s\S]*)$/);
  return how === 'command' ? { how, cmd: rest.trim() } : { how, file: rest.trim() };
}

// each name quoted for the shell the check runs in: cmd.exe on Windows when none is named, where a program reads \" as a quote inside quotes; PowerShell doubles a single quote; any other is a POSIX shell
export function quoteFor(shell, platform = process.platform) {
  const name = shell ? String(shell).split(/[\\/]/).pop().toLowerCase().replace(/\.exe$/, '') : platform === 'win32' ? 'cmd' : 'sh';
  if (name === 'cmd') return (s) => `"${String(s).replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, '$1$1')}"`;
  if (name === 'powershell' || name === 'pwsh') return (s) => `'${String(s).replace(/'/g, "''")}'`;
  return shq;
}

export function fillTests(cmd, names, shell) {
  const q = quoteFor(shell);
  return String(cmd).split(TESTS_MARK).join(names.map(q).join(' '));
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
// Node's JUnit reporter escapes a quotation mark twice, as &amp;quot;: read that pair as the mark before the single escapes, or the name keeps the text &quot;
function unescapeXml(s) {
  return String(s).replace(/&amp;quot;/gi, '"').replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, e) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : all;
    }
    return ENTITIES[e.toLowerCase()] ?? all;
  });
}

function attrs(tag) {
  const out = {};
  for (const m of tag.matchAll(/([A-Za-z_:][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) out[m[1].toLowerCase()] = unescapeXml(m[2] ?? m[3]);
  return out;
}

const SKIP_WORDS = /^(skipped|skip|notrun|not_run|not run|disabled|ignored|pending|todo)$/i;
const FAIL_WORDS = /^(failed|fail|failure|error|errored|broken)$/i;

// JUnit XML as its dialects write it: Ant and Maven Surefire, pytest, Jest, Go, Node's and others. A <testcase> with <failure> or <error> failed, one with
// <skipped> was skipped; Surefire's <flakyFailure> and <rerunFailure> without a <failure> passed on a rerun; some dialects say it in a status or result attribute instead
export function parseJunit(text) {
  const xml = String(text).replace(/<!--[\s\S]*?-->/g, '').replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, '');
  const tests = [];
  // a > sign may stand inside a quoted attribute value: Node's reporter writes it unescaped in a test's name
  const re = /<testcase\b((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>/g;
  let m;
  while ((m = re.exec(xml))) {
    const a = attrs(m[1]);
    let body = '';
    if (!m[2]) {
      const end = xml.indexOf('</testcase>', re.lastIndex);
      body = end < 0 ? xml.slice(re.lastIndex) : xml.slice(re.lastIndex, end);
      if (end >= 0) re.lastIndex = end;
    }
    const said = a.status ?? a.result ?? a.outcome ?? '';
    let outcome = 'passed';
    if (/<(failure|error)\b/.test(body) || FAIL_WORDS.test(said)) outcome = 'failed';
    else if (/<skipped\b/.test(body) || SKIP_WORDS.test(said)) outcome = 'skipped';
    const name = a.name ?? '';
    const cls = a.classname ?? a.class ?? '';
    const full = cls && cls !== name ? (name ? `${cls} > ${name}` : cls) : name;
    if (full) tests.push({ name: full, outcome });
  }
  return tests;
}

// TAP 13 and 14, Node's TAP reporter included: a subtest is indented under its parent and comes before the parent's own line, so a line right after a deeper one
// closes a parent, which is not a test of its own; its name goes before the names of its tests. # SKIP is skipped, and # TODO is too: TAP counts it neither passed nor failed
export function parseTap(text) {
  const points = [];
  let yaml = null;
  for (const raw of String(text).split(/\r?\n/)) {
    const indent = raw.match(/^\s*/)[0].replace(/\t/g, '    ').length;
    const line = raw.trim();
    if (yaml !== null) {
      if (line === '...' && indent <= yaml) yaml = null;
      continue;
    }
    if (line === '---') {
      yaml = indent;
      continue;
    }
    const m = line.match(/^(not ok|ok)\b\s*(\d+)?\s*(?:-\s*)?(.*)$/);
    if (!m) continue;
    let desc = m[3];
    let directive = '';
    const d = desc.match(/^(.*?)\s*(?<!\\)#\s*(skip|todo)\b.*$/i);
    if (d) {
      desc = d[1];
      directive = d[2].toLowerCase();
    }
    desc = desc.replace(/\\#/g, '#').trim();
    const outcome = directive ? 'skipped' : m[1] === 'ok' ? 'passed' : 'failed';
    points.push({ indent, name: desc || `test ${m[2] ?? points.length + 1}`, outcome });
  }
  const entries = [];
  points.forEach((p, i) => {
    const parent = i > 0 && points[i - 1].indent > p.indent;
    if (!parent) {
      entries.push({ ...p, leaf: true });
      return;
    }
    for (let j = entries.length - 1; j >= 0 && entries[j].indent > p.indent; j--) entries[j].name = `${p.name} > ${entries[j].name}`;
    entries.push({ ...p, leaf: false });
  });
  return entries.filter((x) => x.leaf).map(({ name, outcome }) => ({ name, outcome }));
}

// the project's own reader prints a line per test: its outcome (passed, failed or skipped), a space, its name; any other line is not read
export function parseLines(text) {
  const tests = [];
  for (const line of String(text).split(/\r?\n/)) {
    const m = line.trim().match(/^(passed|failed|skipped)\s+(\S.*)$/i);
    if (m) tests.push({ name: m[2].trim(), outcome: m[1].toLowerCase() });
  }
  return tests;
}

const READER_NAMES = { junit: 'JUnit', tap: 'TAP' };

const WORDS = /"([^"]*)"|'([^']*)'|([^\s"';|&()<>=]+)/g;
const SCRIPT_BYTES = 1024 * 1024;

// a command names a report in its own words, or in a file of the folder that it runs
function commandNames(cmd, report, cwd) {
  return [...String(cmd).matchAll(WORDS)].some((m) => {
    const word = m[1] ?? m[2] ?? m[3];
    if (word.includes(report)) return true;
    try {
      const file = path.resolve(cwd, word);
      const st = fs.statSync(file);
      return st.isFile() && st.size <= SCRIPT_BYTES && fs.readFileSync(file, 'utf8').includes(report);
    } catch {
      return false;
    }
  });
}

// a whole run owes no report that only the run of chosen tests writes
const onlyChosenWrites = (reader, cwd) => !!reader.beside && commandNames(reader.beside.chosen, reader.file, cwd) && !commandNames(reader.beside.whole, reader.file, cwd);

function removeReport(file) {
  try {
    fs.rmSync(file, { force: true });
  } catch {
    // the outcomes are read already: a report that cannot be removed stays where it is
  }
}

// read after the check's command ended, in the folder it ran in, before that folder is removed: a report file older than the run is not this run's
export function readOutcomes(reader, { cwd, started, env, shell }) {
  if (!reader) return {};
  if (reader.note) return { testsNote: reader.note };
  let tests;
  if (reader.how === 'command') {
    const r = spawnSync(reader.cmd, { cwd, env, shell: shell || true, encoding: 'utf8', timeout: READ_TIMEOUT_MS, windowsHide: true, maxBuffer: 256 * 1024 * 1024 });
    if (r.error) return { testsNote: `no test outcomes: the command that reads them could not run: ${r.error.message}` };
    if (r.status !== 0) {
      const said = String(r.stderr || '').trim().split('\n').at(-1);
      return { testsNote: `no test outcomes: the command that reads them exited ${r.status ?? r.signal}${said ? `: ${said.slice(0, 200)}` : ''}` };
    }
    tests = parseLines(r.stdout);
    if (!tests.length) return { testsNote: 'no test outcomes: the command that reads them printed no line of a test (passed, failed or skipped, then its name)' };
    return { tests };
  }
  const file = path.resolve(cwd, reader.file);
  const kind = READER_NAMES[reader.how];
  let st;
  try {
    st = fs.statSync(file);
  } catch {
    if (onlyChosenWrites(reader, cwd)) return {};
    return { testsNote: `no test outcomes: the ${kind} report ${reader.file} is not there after the run` };
  }
  // file times are kept to the second or two on some systems, so a report written in the run's first moment still counts as this run's
  if (started && st.mtimeMs < started - 2000) return onlyChosenWrites(reader, cwd) ? {} : { testsNote: `no test outcomes: the ${kind} report ${reader.file} was not written by this run` };
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (e) {
    return { testsNote: `no test outcomes: the ${kind} report ${reader.file} could not be read: ${e.message}` };
  } finally {
    removeReport(file);
  }
  tests = reader.how === 'junit' ? parseJunit(text) : parseTap(text);
  if (!tests.length) return { testsNote: `no test outcomes: the ${kind} report ${reader.file} holds no test` };
  return { tests };
}

function testCounts(tests) {
  const n = { passed: 0, failed: 0, skipped: 0 };
  for (const t of tests) n[t.outcome] = (n[t.outcome] ?? 0) + 1;
  return n;
}

// the lines a run's outcomes are shown with: the counts, then each failed test
// a run under a name of its own (--cmd) is no run of a check, so it shows none
const shownOwn = (r) => (r.configured ? ownOutcome(r) : null);

export function testLines(r) {
  const own = shownOwn(r);
  return [...(own ? [`result ${r.check}: ${own}`] : []), ...listedLines(r)];
}

function listedLines(r) {
  if (r.tests?.length) {
    const n = testCounts(r.tests);
    const failed = r.tests.filter((t) => t.outcome === 'failed').map((t) => `  failed: ${t.name}`);
    return [`tests: ${n.passed} passed · ${n.failed} failed · ${n.skipped} skipped`, ...failed];
  }
  return r.tests_note ? [r.tests_note] : [];
}

export function testsJson(r) {
  const own = shownOwn(r);
  return { asked: r.asked ?? undefined, own: own ? { name: r.check, outcome: own } : undefined, tests: r.tests ?? undefined, counts: r.tests?.length ? testCounts(r.tests) : undefined, tests_note: r.tests_note ?? undefined };
}

// A criterion names its tests as the project names them; a report may put a test's suite or class before its name ("board > pin"), so a name meets a recorded
// test of that name or one whose name ends with it after " > ". A name that meets several takes the worst of them.
export function namedOutcomes(run, names, byName = byNameOf(run)) {
  return names.map((name) => ({ name, outcome: (name === run?.check ? ownOutcome(run) : byName.get(name)) ?? 'missing' }));
}

export function allPassed(run, names, byName = byNameOf(run)) {
  return names.every((name) => (name === run.check ? ownOutcome(run) : byName.get(name)) === 'passed');
}

function byNameOf(run) {
  const tests = run?.tests ?? [];
  let byName = outcomesOf.get(tests);
  if (!byName) outcomesOf.set(tests, byName = outcomesByName(tests));
  return byName;
}

// a board asks thousands of names of the same few runs, so a run's list is gone through once
const outcomesOf = new WeakMap();
// only: the names that will be asked for, when nobody asks for another
export function outcomesByName(tests, only = null) {
  const out = new Map();
  for (const { name, outcome } of tests) {
    const one = outcome === 'failed' || outcome === 'passed' ? outcome : 'skipped';
    if (!name.includes(' > ') && !out.has(name)) {
      if (!only || only.has(name)) out.set(name, one);
      continue;
    }
    for (let at = 0; at >= 0;) {
      const part = name.slice(at);
      const was = out.get(part);
      if ((!only || only.has(part)) && was !== 'failed' && was !== one) out.set(part, was === undefined || one === 'failed' ? one : 'skipped');
      const next = name.indexOf(' > ', Math.max(0, at - 2));
      at = next < 0 ? -1 : next + 3;
    }
  }
  return out;
}

// a run of chosen tests speaks only for the tests it was asked for; a whole run speaks for every test, and for the check itself; one whose results were not read speaks for no test
export function coversNames(run, names) {
  return names.every((n) => (n === run.check ? ownOutcome(run) != null : !!run.tests?.length && (!run.asked || run.asked.includes(n))));
}

// a run takes a proof away when it lists one of the tests as failed or does not list it; a skipped one only leaves it unproven
const breaksNamed = (outcomes) => (outcomes ?? []).some((x) => x.outcome === 'failed' || x.outcome === 'missing');

// What a criterion names in a run: its tests by name, or, for one measured over a whole scope, every result of its check, one for each item of the scope.
// A run of chosen tests says nothing of the items it was not asked for, so only a whole run speaks for a scope.
export const speaksFor = (run, named) => (named.every ? !run.asked && !!run.tests?.length : coversNames(run, named.tests));
export const outcomesFor = (run, named, byName) => (named.every ? everyOutcome(run) : namedOutcomes(run, named.tests, byName));

// an item listed twice takes the worse of its results, and one whose name ends with another's is still an item of its own
function everyOutcome(run) {
  const out = new Map();
  for (const { name, outcome } of run?.tests ?? []) {
    const was = out.get(name);
    if (was === undefined || WORST.indexOf(outcome) > WORST.indexOf(was)) out.set(name, outcome);
  }
  return [...out].map(([name, outcome]) => ({ name, outcome }));
}
const WORST = ['passed', 'skipped', 'failed'];

// an item skipped is an item the run does not show to pass, so in a scope it takes the proof away as a failed one does
export const breaksProof = (outcomes, named) => (named.every ? namedVerdict(outcomes) !== 'green' : breaksNamed(outcomes));

// how many items of its scope a measured criterion holds for, in the run that settles it
export function itemsMet(x) {
  if (!x?.every) return null;
  const all = x.outcomes ?? [];
  return { met: all.filter((y) => y.outcome === 'passed').length, all: all.length, check: x.check };
}

export const itemsText = (n) => (n.all ? `${n.met} of ${n.all} items meet it` : `no whole run of ${n.check} has listed its items yet`);

export function namedVerdict(outcomes) {
  if (!outcomes) return 'unrun';
  if (!outcomes.length) return 'unproven';
  if (outcomes.some((x) => x.outcome === 'failed')) return 'red';
  return outcomes.every((x) => x.outcome === 'passed') ? 'green' : 'unproven';
}

// the criteria of a requirement in force that are not met: each with the tests a run on the target listed as failed or did not list, and that run
export function notMetJson(list) {
  if (!list?.length) return null;
  return list.map((x) => ({ criterion: x.index + 1, check: x.check, run: runLabel(x.run), commit: x.run.commit ?? null, tests: x.outcomes.map((o) => ({ name: o.name, outcome: o.outcome })) }));
}

export function notMetText(list) {
  return `${list.map((x) => `[run] ${x.criterion}: ${some(x.tests.map((t) => `"${t.name}" ${t.outcome === 'missing' ? 'gone' : t.outcome}`))} in ${x.run}${x.commit ? ` at ${x.commit.slice(0, 7)}` : ''}`).join('; ')}`;
}

const SHOWN = 10;
const some = (list) => (list.length > SHOWN ? `${list.slice(0, SHOWN).join(', ')} and ${list.length - SHOWN} more` : list.join(', '));

function everyText(x) {
  if (!x.run) return `measured by ${x.check} over every item of its scope: no whole run of ${x.check} has listed them yet`;
  const n = itemsMet(x);
  const open = x.outcomes.filter((y) => y.outcome !== 'passed').map((y) => `"${y.name}" ${y.outcome}`);
  return `measured by ${x.check} over every item of its scope: ${itemsText(n)} in ${runName(x.run)}${open.length ? `; not yet ${some(open)}` : ''}`;
}

// how the named tests of one criterion stand in the run that settles them: which passed, which failed, which that run does not list or skipped
export function namedText(x) {
  if (x.every) return everyText(x);
  if (x.tests.length === 1 && namesCheck(x.check, x.tests)) {
    const own = x.run ? x.outcomes[0].outcome : null;
    return own && own !== 'missing' ? `the result of check ${x.check} itself: ${own} in ${runName(x.run)}` : `the result of check ${x.check} itself: no whole run of it has given one yet`;
  }
  const names = x.tests.map((t) => `"${t}"`).join(', ');
  if (!x.run) return `its tests ${names} of ${x.check}: no run of ${x.check} has listed them yet`;
  const by = (o) => x.outcomes.filter((y) => y.outcome === o).map((y) => `"${y.name}"`);
  const v = namedVerdict(x.outcomes);
  if (v === 'green') return `its tests ${names} of ${x.check} passed in ${runName(x.run)}`;
  const parts = [];
  if (by('failed').length) parts.push(`${by('failed').join(', ')} failed`);
  if (by('missing').length) parts.push(`${by('missing').join(', ')} not listed`);
  if (by('skipped').length) parts.push(`${by('skipped').join(', ')} skipped`);
  return `its tests ${names} of ${x.check}: ${parts.join(', ')} in ${runName(x.run)}`;
}
