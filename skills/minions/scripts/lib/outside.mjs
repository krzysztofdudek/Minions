import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from './spawns.mjs';
import { git, revParse } from './git.mjs';
import { NEXT } from './store.mjs';
import { parseRef, refSystem } from './refs.mjs';
import { Refusal, UsageError, plural, cut } from './util.mjs';
import { sameLine } from './state.mjs';
import { treeIndex } from './tree.mjs';
import { meets, canBack, measuredBy } from './backing.mjs';
import { isTestFile } from './served.mjs';
import { askGit, unreadText } from './history.mjs';
import { placesReader } from './places.mjs';
import { WORDS } from './sources.mjs';

// What is not in the requirement tree, per branch: what the sources ask that no requirement holds (their lines and the owner's own words not decided yet),
// and what the application does that no requirement holds (the tests of the last whole run no criterion names, the surface items the project prints that no
// requirement's text names, and the files no requirement has among its places). All of it is looked up; the decision model reads none of it.

const NONE = 'nothing is recorded';
export const OUT_KINDS = ['source', 'words', 'test', 'surface', 'code'];
export const OUT_TEXT = {
  source: ['source line not decided', 'source lines not decided'],
  words: ["line of the owner's words not decided", "lines of the owner's words not decided"],
  test: ['test no requirement names', 'tests no requirement names'],
  surface: ['surface item no requirement names', 'surface items no requirement names'],
  code: ['file no requirement claims', 'files no requirement claims'],
};
export const NOT_MEASURED = 'not measured';
const UNCOUNTED = { surface: 'surface', code: 'files no requirement claims' };

const UNDECIDED = new Set(['not decomposed yet', 'proposed']);
const inTree = (c) => c.kind === 'requirement' && !!c.accepted && !c.mark;
const ownName = (name) => name.split(' > ').at(-1);
const lineKey = (ref, text) => `line:${ref}:${sameLine(text)}`;

// an in-force pruning that holds an entry cuts it; a proposed one shows on it until his words put it in force or drop it
function cutsOf(b) {
  const out = new Map();
  for (const p of b.prunings.values()) {
    if (!p.outside?.length || p.lifted || p.dropped) continue;
    for (const k of p.outside) if (!out.has(k) || !p.proposed) out.set(k, p);
  }
  return out;
}

function placeOf(b, ids) {
  const { at } = treeIndex(b);
  const counts = new Map();
  for (const id of ids) {
    const x = at.get(id);
    if (!x) continue;
    const k = `${x.top}|${x.sub ?? ''}`;
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  if (!counts.size) return null;
  const [k] = [...counts].sort((p, q) => q[1] - p[1])[0];
  const [top, sub] = k.split('|');
  return { top, sub: sub || null };
}

// the last run of a check that read every test's outcome, of the whole suite, on the target; what a check measures over a scope are items of it, not tests
export function lastWholeRun(b, repo = null) {
  let last = null;
  for (const c of b.config.checks().filter((x) => x.outcomes && !measuredBy(b, x.name, repo).length)) {
    for (const r of b.runsOfCheck(c.name)) {
      if (r.asked || !r.tests?.length || !b.outcomeRun(r, c.name) || !b.sameRepo(r.repo, repo) || !b.onTarget(r)) continue;
      if (!last || r.n > last.n) last = r;
    }
  }
  return last;
}

function namedNames(b, repo) {
  const out = [];
  for (const c of b.cards.values()) {
    if (!c.named || !b.sameRepo(c.repo, repo) || !canBack(b, c)) continue;
    for (const n of Object.values(c.named)) out.push(...(n.tests ?? []));
  }
  return out;
}

function requirementTexts(b) {
  return [...b.cards.values()].filter(inTree).map((c) => ({ id: c.id, text: [c.title, c.plain ?? '', ...c.criteria.map((k) => k.text), typeof c.doc === 'string' ? c.doc : ''].join('\n') }));
}

// a text names an item only as a whole: minions run is not named by minions runner, nor pr.visit by pr.visit.max
function namesItem(text, item) {
  return new RegExp(`(?<![\\w-])${item.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-]|\\.\\w)`).test(text);
}

// the items the project prints as its surface, one per line, from the command its board names; without one the surface is not measured
export function surfaceItems(b, dir) {
  const cmd = b.config.get('surface.cmd');
  if (!cmd) return { measured: false, why: 'no surface command is set (surface.cmd)' };
  if (!dir) return { measured: false, why: 'the repository has no checkout here', cmd };
  const limit = (b.config.get('sift.timeout') ?? 120) * 1000;
  const r = spawnSync(cmd, { cwd: dir, shell: b.config.get('shell') || true, encoding: 'utf8', timeout: limit, windowsHide: true, maxBuffer: 16 * 1024 * 1024 });
  if (r.error || r.status !== 0) return { measured: false, why: `the surface command ended with ${r.error?.code === 'ETIMEDOUT' ? `no answer within ${limit / 1000} s` : r.status ?? r.error?.message ?? 'no exit code'}`, cmd };
  return { measured: true, cmd, items: [...new Set(String(r.stdout).split(/\r?\n/).map((l) => l.trim()).filter(Boolean))] };
}

// The surface command runs in a copy of the version's tag (v<version>, or the version itself), in a folder the function deletes when it ends.
export function surfaceAtTag(b, dir, version) {
  if (!dir) return { measured: false, why: 'the repository has no checkout here' };
  const tag = [`v${version}`, version].find((t) => revParse(dir, `refs/tags/${t}`));
  if (!tag) return { measured: false, why: `no tag v${version} or ${version} marks version ${version} in this repository` };
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'minions-surface-'));
  try {
    const copy = path.join(folder, 'copy');
    fs.mkdirSync(copy);
    // no tar: GNU tar, which Windows often has first on its path, reads a drive letter as a host name; the tag's files go through a temporary index, so the repository's own index stays as it is
    const env = { GIT_INDEX_FILE: path.join(folder, 'index') };
    if (!git(dir, ['read-tree', `refs/tags/${tag}`], { allowFail: true, env }).ok) return { measured: false, why: `git could not read the tag ${tag}`, tag };
    if (!git(dir, ['checkout-index', '--all', `--prefix=${copy.split(path.sep).join('/')}/`], { allowFail: true, env }).ok) return { measured: false, why: `git could not unpack the tag ${tag}`, tag };
    return { ...surfaceItems(b, copy), tag };
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
}

// each test name's files at the revision: the test files that hold its own name; `why` on the map when git could not look for them
function testFiles(dir, rev, names) {
  const out = new Map();
  if (!rev || !names.length) return out;
  const own = [...new Set(names.map(ownName))];
  // every path isTestFile takes holds one of these words, so git need not search the files that cannot count
  const r = askGit(dir, ['grep', '-F', '-o', '-f', '-', rev, '--', ':(icase)*test*', ':(icase)*spec*', ':(icase)*e2e*'], { none: 1, input: `${own.join('\n')}\n` });
  out.why = r.why ?? null;
  for (const line of (r.out ?? '').split('\n')) {
    if (!line) continue;
    const rest = line.startsWith(`${rev}:`) ? line.slice(rev.length + 1) : line;
    const i = rest.indexOf(':');
    if (i < 0) continue;
    const file = rest.slice(0, i);
    if (!isTestFile(file)) continue;
    const name = rest.slice(i + 1);
    if (!out.has(name)) out.set(name, new Set());
    out.get(name).add(file);
  }
  return out;
}

function ways(m, kind, handle) {
  const q = handle.includes(' ') || handle.includes('"') ? `"${handle.replace(/"/g, '\\"')}"` : handle;
  const cutCmd = `${m} outside cut ${q} --why "…"`;
  if (kind === 'source' || kind === 'words') return { take: `${m} quote <requirement, C<n> or D<n>> ${handle}`, context: `${m} quote context ${handle}`, cut: cutCmd };
  if (kind === 'test') return { take: `${m} probe <requirement> --test "${handle.slice(5).replace(/"/g, '\\"')}" --criterion <n>`, cut: cutCmd };
  return { take: `${m} outside take ${q} --by <requirement>`, cut: cutCmd };
}

// The entries not in the tree for one repository at a revision: the sources' list (board-wide, given with the repository the board's record lives in) and the
// application's list. Each carries the landing that opened it, as the record took it, its branch, and its two ways out.
export function outsideTree(ctx, { repo = null, sources = ctx.board().sameRepo(repo, null) } = {}) {
  const b = ctx.board();
  const m = ctx.m ?? 'minions';
  const d = ctx.repoDir(repo ?? null, { quiet: true });
  const reader = placesReader(ctx);
  const tip = reader.history(repo).tip();
  const at = tip.sha ?? null;
  const cuts = cutsOf(b);
  const holdMap = b.outsideHeld ?? new Map();
  const held = { has: (key) => { const h = holdMap.get(key); const c = h && b.cards.get(h.requirement); return !!c && inTree(c) && canBack(b, c); } };
  const entries = [];
  const put = (kind, key, handle, text, branch, extra = {}) => {
    const p = cuts.get(key);
    if (p && !p.proposed) return;
    entries.push({ kind, key, handle, text, branch, opened: b.outsideOpen.has(key) ? b.outsideOpen.get(key) : undefined, cut: p ? { pruning: p.no, proposed: true } : null, ways: ways(m, kind, handle), ...extra });
  };
  if (sources) {
    for (const ref of [...b.sources.keys()].sort()) {
      const s = b.sourceLines(ref);
      if (!s) continue;
      const kind = refSystem(ref) === WORDS ? 'words' : 'source';
      const quoting = s.lines.flatMap((l) => l.by.filter((x) => x.kind_ === 'card' && x.kind === 'requirement').map((x) => x.id));
      const branch = placeOf(b, quoting);
      for (const l of s.lines) if (UNDECIDED.has(l.state)) put(kind, lineKey(ref, l.text), `${ref}#${l.no}`, l.text, branch, { state: l.state });
    }
  }
  let places = null;
  const placesNow = () => (places ??= at ? reader.byFile(repo ?? null) : new Map());
  const run = lastWholeRun(b, repo);
  const tests = { measured: !!run, run: run ? { no: run.no, commit: run.commit ?? null } : null };
  if (run) {
    const named = namedNames(b, repo);
    const loose = [...new Set(run.tests.map((t) => t.name))].filter((n) => !named.some((x) => meets(n, x)) && !held.has(`test:${n}`));
    const files = testFiles(d, at, loose);
    if (files.why) tests.unread = files.why;
    for (const n of loose.sort()) {
      const ids = [...(files.get(ownName(n)) ?? [])].flatMap((f) => [...(placesNow().get(f) ?? [])]);
      put('test', `test:${n}`, `test:${n}`, n, placeOf(b, ids));
    }
  }
  const surface = surfaceItems(b, d);
  if (surface.measured) {
    const texts = requirementTexts(b);
    for (const item of surface.items) {
      if (held.has(`surface:${item}`) || texts.some((x) => namesItem(x.text, item))) continue;
      put('surface', `surface:${item}`, `surface:${item}`, item, null);
    }
  }
  const tree = at ? reader.history(repo ?? null).tree() : { why: tip.why };
  const claimed = placesNow();
  const code = { measured: !tree.why && !claimed.unread, unread: tree.why ?? claimed.unread ?? null, doubt: claimed.doubt ?? null, files: !!tree.files };
  for (const f of (tree.files ?? []).filter((x) => !isTestFile(x)).sort()) {
    if (claimed.has(f) || held.has(`code:${f}`)) continue;
    const near = f.includes('/') ? f.slice(0, f.lastIndexOf('/') + 1) : null;
    const ids = near ? [...claimed].filter(([g]) => g.startsWith(near)).flatMap(([, s]) => [...s]) : [];
    put('code', `code:${f}`, `code:${f}`, f, placeOf(b, ids));
  }
  return { rev: at, repo: repo ?? null, tests, surface: { measured: surface.measured, why: surface.measured ? null : surface.why, cmd: surface.cmd ?? null }, code, entries, branches: branchesOf(b, entries, { surface: surface.measured, code: code.measured }) };
}

// a count of what could not all be read is no count: it stays `not measured` while its entries are listed
function blankCounts(measured) {
  return { source: 0, words: 0, test: 0, surface: measured.surface ? 0 : NOT_MEASURED, code: measured.code ? 0 : NOT_MEASURED };
}

function countIn(counts, e) {
  if (counts[e.kind] !== NOT_MEASURED) counts[e.kind]++;
}

// the counts and entries of each branch of the tree: a top branch and the branch under it each count an entry placed there; one placed nowhere counts outside the tree
function branchesOf(b, entries, measured) {
  const rows = new Map();
  const row = (id, level) => {
    const k = id ?? 'none';
    if (!rows.has(k)) {
      const c = id ? b.cards.get(id) : null;
      rows.set(k, { key: k, branch: c ? { no: c.no, title: c.title, level } : null, counts: blankCounts(measured), entries: [] });
    }
    return rows.get(k);
  };
  for (const e of entries) {
    const at = e.branch ? [row(e.branch.top, 'top'), ...(e.branch.sub ? [row(e.branch.sub, 'sub')] : [])] : [row(null, null)];
    for (const r of at) {
      countIn(r.counts, e);
      r.entries.push(e.handle);
    }
  }
  return [...rows.values()].sort((x, y) => (x.branch ? 0 : 1) - (y.branch ? 0 : 1) || (x.branch && y.branch ? Number(x.branch.no) - Number(y.branch.no) : 0));
}

const measuredOf = (o) => ({ surface: o.surface.measured, code: o.code.measured });

export function countsAt(o, key) {
  const row = o.branches.find((r) => (r.branch ? String(r.branch.no) : 'none') === String(key));
  return row ? row.counts : blankCounts(measuredOf(o));
}

export function countsText(counts) {
  return OUT_KINDS.map((k) => (counts[k] === NOT_MEASURED ? `${UNCOUNTED[k]} ${NOT_MEASURED}` : plural(counts[k], ...OUT_TEXT[k]))).join(' · ');
}

export function totals(o) {
  const out = blankCounts(measuredOf(o));
  for (const e of o.entries) countIn(out, e);
  return out;
}

// why the files no requirement claims are not counted, or which work may hold some of them
export function codeUnreadLine(o) {
  if (o.code.measured) return o.code.doubt && o.entries.some((e) => e.kind === 'code') ? `code: a requirement may hold some of the files listed: ${o.code.doubt}` : null;
  const listed = o.entries.some((e) => e.kind === 'code') ? '; a file listed here may be held by a requirement' : '';
  const branch = o.entries.some((e) => e.kind === 'test') ? '; a test may stand in no branch because of it' : '';
  return o.code.files ? `code: ${NOT_MEASURED}, places of requirements are ${unreadText(o.code.unread)}${listed}${branch}` : `code: ${NOT_MEASURED}, the files of the target are unread: ${o.code.unread}${branch}`;
}

// whether the board has anything to integrate: a requirement in its tree or a source it keeps
export function hasTree(b) {
  return b.sources.size > 0 || [...b.cards.values()].some(inTree);
}

export function entryOpenedText(b, x) {
  if (x === undefined) return b.outsideTaken ? 'opened since the lists were last taken' : null;
  if (!x) return 'open before the lists were first taken';
  const batch = x.batch ? b.batches.get(x.batch) : null;
  return `opened by ${batch ? `the landing of B${batch.no}` : 'a landing'}${x.commit ? ` at ${x.commit.slice(0, 7)}` : ''}`;
}

export function entryJson(b, e) {
  const batch = e.opened?.batch ? b.batches.get(e.opened.batch) : null;
  return { kind: e.kind, entry: e.handle, text: e.text, branch: e.branch ? { top: b.cards.get(e.branch.top)?.no ?? null, sub: e.branch.sub ? b.cards.get(e.branch.sub)?.no ?? null : null } : null, opened: e.opened ? { batch: batch ? `B${batch.no}` : null, commit: e.opened.commit ?? null, at: e.opened.at ?? null } : e.opened === null ? 'before the lists were first taken' : b.outsideTaken ? 'since the lists were last taken' : null, cut: e.cut ? { pruning: `X${e.cut.pruning}`, proposed: true } : null, ways: e.ways };
}

const branchName = (r) => (r.branch ? `${r.branch.level === 'sub' ? 'branch' : 'top branch'} ${r.branch.no} (${cut(r.branch.title, 60)})` : 'outside the tree');

// The lists, per branch: the counts of each, then the entries of the branch named, or of each branch, each with the landing that opened it, on a record where landings took the lists, and its two ways out.
export function cmdOutside(ctx) {
  const [first, ...rest] = ctx.args.pos;
  if (first === 'cut') return cutEntries(ctx, rest);
  if (first === 'take') return takeEntries(ctx, rest);
  const b = ctx.board();
  const repo = ctx.args.get('repo') ?? ctx.board().product;
  const o = outsideTree(ctx, { repo });
  let rows = o.branches;
  if (first) {
    const c = ctx.resolve(first, ['card']);
    rows = rows.filter((r) => r.branch && String(r.branch.no) === String(c.no));
  }
  const byHandle = new Map(o.entries.map((e) => [e.handle, e]));
  if (ctx.json) return { rev: o.rev, tests: o.tests, surface: o.surface, ...(o.code.measured && !o.code.doubt ? {} : { code: o.code }), totals: totals(o), branches: rows.map((r) => ({ branch: r.branch, counts: r.counts, entries: r.entries.map((h) => entryJson(b, byHandle.get(h))) })) };
  ctx.out(`not in the tree${o.rev ? ` at ${o.rev.slice(0, 7)}` : ''}: ${countsText(totals(o))}`);
  if (!o.tests.measured) ctx.out(`tests: ${NOT_MEASURED}, no whole run of a check that reads each test's outcome on the target`);
  if (o.tests.unread) ctx.out(`tests: git could not find their files, so none is placed in a branch: ${o.tests.unread}`);
  if (!o.surface.measured) ctx.out(`surface: ${NOT_MEASURED}, ${o.surface.why}`);
  if (codeUnreadLine(o)) ctx.out(codeUnreadLine(o));
  for (const r of rows) {
    ctx.out(`${branchName(r)}: ${countsText(r.counts)}`);
    for (const h of r.entries.slice(0, first ? Infinity : 8)) {
      const e = byHandle.get(h);
      ctx.out(`  ${e.kind} ${e.handle}${e.kind === 'source' || e.kind === 'words' ? ` "${cut(e.text, 60)}"` : ''}${entryOpenedText(b, e.opened) ? ` · ${entryOpenedText(b, e.opened)}` : ''}${e.cut ? ` · cut proposed in X${e.cut.pruning}` : ''}`);
    }
    if (!first && r.entries.length > 8) ctx.out(`  and ${r.entries.length - 8} more: ${ctx.m} outside ${r.branch ? r.branch.no : ''}`.trimEnd());
  }
  ctx.out(`each entry has two ways out: into the tree (a source line quoted by a requirement, a change or a rule, or marked context: ${ctx.m} quote …; a test named on a criterion: ${ctx.m} probe <requirement> --test "<name>" --criterion <n>; a surface item or a file held by a requirement the owner agreed: ${ctx.m} outside take <entry> --by <requirement>), or cut with its reason, which is the owner's: ${ctx.m} outside cut <entry>… --why "…"`);
}

function entriesNamed(ctx, raws, o) {
  const out = [];
  for (const raw of raws) {
    const e = o.entries.find((x) => x.handle === raw);
    if (!e) throw new Refusal(`${raw} is no entry of the lists of what is not in the tree: name it as ${ctx.m} outside shows it, such as test:<name>, code:<file>, surface:<item> or <system>:<key>#<line>; ${NONE}`, ctx.cmd('outside'));
    if (!out.includes(e)) out.push(e);
  }
  return out;
}

// A surface item or a file is held by a requirement the owner agreed.
function takeEntries(ctx, raws) {
  if (!raws.length) throw new UsageError('outside take needs the entries a requirement holds', `${ctx.m} outside take <entry>… --by <requirement>`);
  const b = ctx.board();
  const o = outsideTree(ctx, { repo: ctx.args.get('repo') ?? ctx.board().product });
  const list = entriesNamed(ctx, raws, o);
  for (const e of list) {
    if (e.kind === 'test') throw new Refusal(`${e.handle} is a test: it goes into the tree named on a criterion, ${e.ways.take}; ${NONE}`, e.ways.take);
    if (e.kind === 'source' || e.kind === 'words') throw new Refusal(`${e.handle} is a line of a source: it goes into the tree quoted by a requirement, a change or a rule, or marked context, ${e.ways.take}; ${NONE}`, e.ways.take);
  }
  const by = ctx.args.get('by');
  if (!by) throw new UsageError('outside take needs the requirement that holds the entries: --by <requirement>', ctx.retry('--by <requirement>'));
  const r = ctx.resolve(by, ['card']);
  if (r.kind !== 'requirement' || !inTree(r) || !canBack(b, r)) throw new Refusal(`card ${r.no} is no agreed requirement in force: an entry is held by a requirement the owner agreed (the session proposes one with ${ctx.m} add "<title>" --kind requirement …, and his words agree it: ${ctx.m} accept <requirement> --words "…"); ${NONE}`, ctx.cmd(`show ${r.no}`));
  ctx.append([{ do: 'outside.take', requirement: r.id, keys: list.map((e) => e.key), repo: o.repo ?? undefined }]);
  ctx.out(`requirement ${r.no} (${cut(r.title, 60)}) holds ${list.map((e) => e.handle).join(', ')}: ${list.length > 1 ? 'they are' : 'it is'} in the tree`);
}

// Cutting an entry is the owner's: his words cut it at once; without them the entries of one branch go into one proposed pruning of that branch, which he
// answers as one item.
function cutEntries(ctx, raws) {
  if (!raws.length) throw new UsageError('outside cut needs the entries it cuts', `${ctx.m} outside cut <entry>… --why "…" [--on <requirement>] [--words "…"]`);
  const why = String(ctx.args.get('why') ?? '').trim();
  if (!why) throw new Refusal(`a cut keeps its reason, so that whoever meets the entry later knows why nobody orders it: give --why; ${NONE}`, ctx.retry('--why "…"', { drop: ['why'] }));
  const b = ctx.board();
  const o = outsideTree(ctx, { repo: ctx.args.get('repo') ?? ctx.board().product });
  const list = entriesNamed(ctx, raws, o);
  const already = list.filter((e) => e.cut);
  if (already.length) throw new Refusal(`${already.map((e) => `${e.handle} (in X${e.cut.pruning})`).join(', ')} ${already.length > 1 ? 'wait' : 'waits'} for the owner's words in a proposed cut already; ${NONE}`, ctx.cmd(`show X${already[0].cut.pruning}`));
  const onArg = ctx.args.get('on');
  const onOf = (e) => {
    if (onArg) return ctx.resolve(onArg, ['card']).id;
    if (e.branch) return e.branch.sub ?? e.branch.top;
    throw new Refusal(`${e.handle} stands in no branch of the tree: say which branch its cut hangs on, --on <requirement>; ${NONE}`, ctx.retry('--on <requirement>'));
  };
  const groups = new Map();
  for (const e of list) {
    const on = onOf(e);
    if (!groups.has(on)) groups.set(on, []);
    groups.get(on).push(e);
  }
  const events = [];
  for (const [on, es] of groups) {
    const keys = es.map((e) => e.key);
    const what = whatText(es);
    const waiting = !ctx.isOwner ? [...b.prunings.values()].find((p) => p.outside?.length && p.proposed && !p.dropped && !p.lifted && p.on === on) : null;
    if (waiting) events.push({ do: 'prune.outside', pruning: waiting.id, keys, what: whatText([...waiting.outside.map((k) => ({ kind: kindOfKey(k) })), ...es]), cut: { what, why } });
    else events.push({ do: 'prune', no: NEXT, on, what, why, outside: keys, ...(ctx.isOwner ? {} : { proposed: true }) });
    for (const e of es.filter((x) => x.kind === 'source' || x.kind === 'words')) events.push({ quoteOf: e });
  }
  const real = [];
  let last = null;
  for (const ev of events) {
    if (!ev.quoteOf) {
      [last] = ctx.append([ev]);
      real.push(last);
      continue;
    }
    const e = ev.quoteOf;
    const at = e.handle.lastIndexOf('#');
    const { ref } = parseRef(e.handle.slice(0, at));
    const copy = ctx.board().sources.get(ref).copies.at(-1);
    const pid = last.do === 'prune' ? last.id : last.pruning;
    const p = ctx.board().prunings.get(pid);
    const kept = (p.quotes ?? []).filter((q) => q.ref === ref).flatMap((q) => q.lines);
    const lines = [...new Set([...kept, Number(e.handle.slice(at + 1))])].sort((x, y) => x - y);
    ctx.append([{ do: 'quote', on: pid, ref, day: copy.day, copy: copy.n, lines, text: lines.map((n) => copy.lines[n - 1]) }]);
  }
  const nb = ctx.board();
  for (const ev of real) {
    const p = nb.prunings.get(ev.do === 'prune' ? ev.id : ev.pruning);
    const cut = ev.do === 'prune.outside' ? ev.cut : { what: p.what, why: p.why };
    const joined = ev.do === 'prune.outside' ? `; X${p.no} now holds ${p.what}` : '';
    if (p.proposed) ctx.out(`X${p.no} proposed: ${cut.what} are cut from ${branchLabel(nb, p.on)} · why: ${cut.why}${joined}; nothing is cut until the owner's words put it in force (${ctx.cmd(`prune X${p.no} --words "…"`)}), one item for the branch`);
    else ctx.out(`X${p.no} in force: ${p.what} are cut from ${branchLabel(nb, p.on)} · why: ${p.why}`);
  }
}

const kindOfKey = (k) => (k.startsWith('line:') ? (k.slice(5).split(':')[0] === WORDS ? 'words' : 'source') : k.slice(0, k.indexOf(':')));

function whatText(es) {
  const counts = new Map();
  for (const e of es) counts.set(e.kind, (counts.get(e.kind) ?? 0) + 1);
  const words = { source: ['line of a source', 'lines of a source'], words: ['line of the owner\'s own words', 'lines of the owner\'s own words'], test: ['test', 'tests'], surface: ['thing the product shows', 'things the product shows'], code: ['file', 'files'] };
  return `${[...counts].map(([k, n]) => plural(n, ...words[k])).join(', ')} that no promise of the product holds`;
}

function branchLabel(b, on) {
  const c = b.cards.get(on);
  return c ? `requirement ${c.no} (${cut(c.title, 60)})` : 'a branch no longer on the board';
}
