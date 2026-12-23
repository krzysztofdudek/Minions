import os from 'node:os';
import { deadlineOf, underDeadline } from './git.mjs';
import { ancestryOf, unreadText } from './history.mjs';
import { targetHistory } from './places.mjs';
import { targetOf } from './batches.mjs';
import { spawn } from './spawns.mjs';
import { parseLabel } from './ids.mjs';
import { Refusal, UsageError, plural, cut, short } from './util.mjs';
import { servesOf } from './traces.mjs';
import { nearestRequirements } from './door.mjs';

// Which requirement each line of the target comes from today, and which lines serve a requirement: git says which commit a line comes from, the record
// which landing brought that commit, with which cards, and which requirements they served. It is read only when asked for, and nothing decides by it.

const BEFORE = 'before';
const OUTSIDE = 'outside';
const UNREAD = 'unread';
const RANGE = /^(.+):(\d+)(?:-(\d+))?$/;
// a line that stands in more files than this says nothing about where it was moved from
const COMMON = 8;
const MOVED_SCORE = 20;
const ALIKE = 0.6;
export const LINES_WAIT_MS = 20000;

// what brought each commit of the target: the first landing that holds it, the time before the board, neither, or what a shallow clone cannot tell
function bringersOf(b, repo, parents, shallow) {
  const by = new Map();
  const behind = ancestryOf(parents);
  const claim = (top, what) => {
    const next = [top];
    while (next.length) {
      const sha = next.pop();
      if (!parents.has(sha) || by.has(sha)) continue;
      by.set(sha, what);
      next.push(...parents.get(sha));
    }
  };
  const own = [...b.batches.values()].filter((x) => b.sameRepo(x.repo, repo));
  const based = own.filter((x) => x.base && (shallow || parents.has(x.base))).sort((x, y) => x.n - y.n)[0]?.base;
  const start = [b.sameRepo(repo, null) ? b.init?.commit : null, based].find((x) => parents.has(x));
  if (start) claim(start, BEFORE);
  const none = start ? OUTSIDE : shallow ? UNREAD : BEFORE;
  for (const x of own.filter((y) => parents.has(y.landed?.commit) && !b.broughtNothing(y)).sort((p, q) => p.landed.n - q.landed.n)) {
    const { commit, from } = x.landed;
    const ps = parents.get(commit);
    const merged = ps.length > 1 && x.tip !== commit;
    // a batch whose work was on the target already lands at whatever commit stands there, which can be another's
    const there = !x.here && !from && x.tip && x.tip !== commit && behind(x.tip, merged ? ps[0] : commit);
    const floor = from ?? (there ? x.base : merged ? ps[0] : x.green?.target ?? x.base);
    if (floor) claim(floor, none);
    claim(there ? x.tip : commit, shallow && !parents.has(floor) ? UNREAD : x);
  }
  return { by, unowned: none };
}

// the hunks of a patch with no context lines, as the lines it takes out and puts in; the counts in a hunk's head say where it ends, since a line of it can look like a head
function hunksOf(patch) {
  const removed = [];
  const added = [];
  let file = null;
  let into = null;
  const name = (l) => (l.slice(4) === '/dev/null' ? null : l.slice(6).replace(/\t$/, ''));
  const rows = patch.split('\n');
  for (let i = 0; i < rows.length; i++) {
    const l = rows[i];
    if (l.startsWith('--- ')) file = name(l);
    else if (l.startsWith('+++ ')) into = name(l);
    const m = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(l);
    if (!m) continue;
    let out = Number(m[2] ?? 1);
    let put = Number(m[4] ?? 1);
    const at = Number(m[1]);
    const total = out;
    while ((out || put) && i + 1 < rows.length) {
      const text = rows[++i];
      if (text[0] === '-') removed.push({ file, line: at + total - out--, text: text.slice(1) });
      else if (text[0] === '+') {
        added.push({ file: into, text: text.slice(1) });
        put--;
      }
    }
  }
  return { removed, added };
}

const PATCH = ['-U0', '--no-renames', '--no-color', '--no-ext-diff', '--no-textconv', '--src-prefix=a/', '--dst-prefix=b/'];
const wordsOf = (text) => text.match(/[\p{L}\p{N}_$]+/gu) ?? [];

// for each line a commit put in, the line it took out that it was made from: the same text, or one that shares most of its words; a line with no words of its own only next to such a pair
function pairsOf(items, removed, { exact = false } = {}) {
  const same = new Map();
  const holding = new Map();
  const sizes = removed.map((r, i) => {
    const key = r.text.trim();
    if (!same.has(key)) same.set(key, []);
    same.get(key).push(i);
    const words = new Set(wordsOf(r.text));
    for (const w of words) holding.set(w, [...(holding.get(w) ?? []), i]);
    return words.size;
  });
  const out = new Array(items.length).fill(null);
  const follows = (i, j) => items[i] && items[j] && items[j].file === items[i].file && items[j].at === items[i].at + 1;
  items.forEach((x, i) => {
    const words = new Set(wordsOf(x.text));
    if (!words.size) return;
    const next = i && out[i - 1] != null && follows(i - 1, i) ? out[i - 1] + 1 : null;
    const alike = same.get(x.text.trim());
    if (alike) {
      out[i] = alike.includes(next) ? next : alike[0];
      return;
    }
    if (exact) return;
    const shared = new Map();
    for (const w of words) for (const j of holding.get(w) ?? []) shared.set(j, (shared.get(j) ?? 0) + 1);
    let best = 0;
    for (const [j, n] of shared) {
      const score = (2 * n) / (words.size + sizes[j]);
      if (n < 2 || score < ALIKE || score < best || (score === best && j !== next)) continue;
      best = score;
      out[i] = j;
    }
  });
  const beside = (i, j) => {
    if (out[i] == null && j != null && removed[j]?.text.trim() === items[i].text.trim()) out[i] = j;
  };
  for (let i = 1; i < items.length; i++) if (follows(i - 1, i)) beside(i, out[i - 1] == null ? null : out[i - 1] + 1);
  for (let i = items.length - 2; i >= 0; i--) if (follows(i, i + 1)) beside(i, out[i + 1] == null ? null : out[i + 1] - 1);
  return out;
}

const blameArgs = (rev, file, skip = []) => ['-c', 'blame.ignoreRevsFile=', 'blame', '-M', '-C', '--no-textconv', '--porcelain', ...skip.flatMap((s) => ['--ignore-rev', s]), rev, '--', file];

// the same answer for many files, a few at a time; a file git gave no answer for is left out, and asked again when it is read
async function blameMany(dir, rev, files) {
  const out = new Map();
  const next = [...files];
  const one = (file) => new Promise((resolve) => {
    const child = spawn('git', blameArgs(rev, file), { cwd: dir, stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
    const chunks = [];
    child.stdout.on('data', (c) => chunks.push(c));
    child.on('error', () => resolve());
    child.on('close', (code) => {
      if (code === 0) out.set(file, blamed(Buffer.concat(chunks).toString('utf8')));
      resolve();
    });
  });
  const hand = async () => {
    while (next.length) await one(next.shift());
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(4, os.availableParallelism() - 1)) }, hand));
  return out;
}

function blamed(text) {
  const out = [];
  const names = new Map();
  let cur = null;
  for (const l of text.split('\n')) {
    if (l[0] === '\t') out.push({ ...cur, file: names.get(cur.sha), text: l.slice(1) });
    else if (l.startsWith('filename ')) names.set(cur.sha, l.slice(9));
    else {
      const m = /^([0-9a-f]{40,64}) (\d+) \d+/.exec(l);
      if (m) cur = { sha: m[1], at: Number(m[2]) };
    }
  }
  return out;
}

// the lines of one repository on its target, and what the record says of the commits they come from
class LineMap {
  constructor(ctx, repo) {
    this.b = ctx.board();
    this.repo = repo;
    this.unread = null;
    this.branch = targetOf(this.b, repo).name;
    this.history = targetHistory(ctx, repo);
    this.dir = this.history.dir;
    this.tip = this.told(this.history.tip()).sha ?? null;
    this.parents = (this.tip && this.told(this.history.parents()).map) || new Map();
    this.edge = (this.tip && this.told(this.history.edge()).set) || new Set();
    const { by, unowned } = bringersOf(this.b, repo, this.parents, this.edge.size > 0);
    this.by = by;
    this.unowned = unowned;
    this.named = new Map();
    this.back = new Map();
    for (const x of this.b.batches.values()) {
      if (!this.b.sameRepo(x.repo, repo)) continue;
      if (!x.landed?.commit) {
        // work of a batch that never landed, merged past the board, whose card another batch landed
        for (const [sha, ids] of servesOf(x)) {
          const landed = [...ids].filter((id) => this.b.cards.get(id)?.landed);
          if (landed.length && this.parents.has(sha) && !this.named.has(sha)) this.named.set(sha, { batch: x, ids: landed });
        }
        continue;
      }
      if (x.reverted?.commit) this.back.set(x.reverted.commit, x);
      for (const [sha, ids] of servesOf(x)) if (!this.named.has(sha) || by.get(sha) === x) this.named.set(sha, { batch: x, ids: [...ids] });
    }
    this.kept = new Map();
    this.traced = new Map();
    this.ready = new Map();
  }

  // an answer of the reader; the first one that is unread makes the whole map so
  told(r) {
    if (r.why) this.unread ??= r.why;
    return r;
  }

  ask(args, opts) {
    return this.told(this.history.ask(args, opts)).out ?? null;
  }

  blame(rev, file, skip) {
    const out = this.ask(blameArgs(rev, file, skip), { blank: true });
    if (out === null) return null;
    if (!out && this.ask(['cat-file', '-s', `${rev}:${file}`])?.trim() !== '0') this.told({ why: 'git blame printed nothing' });
    return blamed(out);
  }

  // the requirements a card served: those its landing recorded, else those it stands under now
  served(batch, card) {
    if (card.kind === 'requirement') return [card];
    const kept = (batch.landed?.served?.[card.id]?.requirements ?? []).map((x) => this.b.cards.get(x.requirement)).filter(Boolean);
    return kept.length ? kept : nearestRequirements(this.b, card);
  }

  about(sha) {
    if (!this.kept.has(sha)) this.kept.set(sha, this.read(sha));
    return this.kept.get(sha);
  }

  read(sha) {
    const none = (kind, batch = null) => ({ batch, cards: [], reqs: [], rewrite: false, why: kind });
    if (this.back.has(sha)) return none('back', this.back.get(sha));
    const named = this.named.get(sha);
    // git gives every older line of a shallow clone to the commit it was cut at
    const by = this.edge.has(sha) ? UNREAD : named?.batch ?? this.by.get(sha) ?? this.unowned;
    if (typeof by === 'string') return none(by);
    const cards = (named?.ids ?? by.active ?? by.cards).map((id) => this.b.cards.get(id)).filter(Boolean);
    const each = cards.map((c) => this.served(by, c));
    const reqs = [...new Set(each.flat())].sort((x, y) => x.no - y.no);
    // a commit that also serves a card about behaviour, or one that named nothing, may change what the code does
    const rewrite = each.length > 0 && each.every((rs) => rs.length > 0 && rs.every((r) => r.form));
    return { batch: by, cards, reqs, rewrite, why: reqs.length ? null : 'card' };
  }

  // For each line of a file: the commit it comes from, past the rewrites that only touched or moved it, and the rewrite that touched it last.
  trace(rev, file) {
    const key = `${rev}\0${file}`;
    if (!this.traced.has(key)) this.traced.set(key, this.traceNow(rev, file));
    return this.traced.get(key);
  }

  traceNow(rev, file) {
    const rewrite = (sha) => this.about(sha).rewrite;
    const plain = (rev === this.tip ? this.ready.get(file) : null) ?? this.blame(rev, file);
    if (!plain) return null;
    let now = plain;
    for (const skip = new Set(); ;) {
      const more = [...new Set(now.map((x) => x.sha))].filter((s) => rewrite(s) && !skip.has(s));
      if (!more.length) break;
      more.forEach((s) => skip.add(s));
      now = this.blame(rev, file, [...skip]) ?? now;
    }
    const out = now.map((x, i) => ({ sha: x.sha, rewritten: rewrite(plain[i].sha) ? plain[i].sha : null }));
    const left = new Map();
    now.forEach((x, i) => {
      if (!rewrite(x.sha) && !this.back.has(x.sha)) return;
      if (!left.has(x.sha)) left.set(x.sha, []);
      left.get(x.sha).push({ ...x, i });
    });
    for (const [sha, items] of left) this.before(sha, items, out);
    for (const x of out) if (x.rewritten === x.sha) x.rewritten = null;
    return out;
  }

  // git finds no earlier line for one that a rewrite moved to another file and changed there, nor for one that a revert put back: each is found among the lines the rewrite, or the work taken back, had taken out
  before(sha, items, out) {
    const taken = this.back.get(sha);
    const top = taken ? taken.landed.commit : sha;
    const base = (taken ? taken.landed.from : null) ?? this.parents.get(top)?.[0];
    if (!base) return;
    const diff = this.ask(['diff', ...PATCH, base, top], { blank: true });
    if (!diff) return;
    const { removed } = hunksOf(diff);
    pairsOf(items, removed, { exact: !!taken }).forEach((j, k) => {
      const was = j == null ? null : this.trace(base, removed[j].file)?.[removed[j].line - 1];
      if (!was) return;
      const line = out[items[k].i];
      line.sha = was.sha;
      if (taken) line.rewritten = was.rewritten;
    });
  }

  filesOf(shas) {
    const out = new Set();
    for (let i = 0; i < shas.length; i += 400) {
      const names = this.ask(['log', '--no-walk=unsorted', '-c', '--no-renames', '--format=%x1e', '--name-only', ...shas.slice(i, i + 400), '--']);
      (names ?? '').split('\n').filter((l) => l && l !== '\x1e').forEach((f) => out.add(f));
    }
    return out;
  }

  // The files of the target that can hold a line of these commits: those they changed, those a line they put in stands in now, and those a rewrite of such a file changed with it.
  candidates(shas) {
    const today = new Set(this.told(this.history.tree()).files);
    const files = new Set([...this.filesOf(shas)].filter((f) => today.has(f)));
    const texts = new Set();
    for (let i = 0; i < shas.length; i += 100) {
      const patches = this.ask(['log', '--no-walk=unsorted', '--format=%x1e', '-p', ...PATCH, ...shas.slice(i, i + 100), '--']);
      hunksOf(patches ?? '').added.forEach((x) => wordsOf(x.text).length && texts.add(x.text.trim()));
    }
    const rest = [...today].filter((f) => !files.has(f));
    const holders = new Map();
    for (let i = 0; texts.size && i < rest.length; i += 200) {
      const found = this.ask(['--literal-pathspecs', 'grep', '-I', '-z', '--no-color', '--no-line-number', '-e', '', this.tip, '--', ...rest.slice(i, i + 200)], { none: 1 });
      for (const l of (found ?? '').split('\n')) {
        const at = l.indexOf('\0');
        const text = l.slice(at + 1).trim();
        if (at < 0 || !texts.has(text)) continue;
        if (!holders.has(text)) holders.set(text, new Set());
        holders.get(text).add(l.slice(this.tip.length + 1, at));
      }
    }
    const score = new Map();
    for (const [text, at] of holders) if (at.size <= COMMON) for (const f of at) score.set(f, (score.get(f) ?? 0) + wordsOf(text).join('').length);
    for (const [f, n] of score) if (n >= MOVED_SCORE) files.add(f);
    const rewrites = [...this.parents.keys()].filter((s) => this.about(s).rewrite).map((s) => this.filesOf([s]));
    for (let before = -1; before !== files.size;) {
      before = files.size;
      for (const own of rewrites) if ([...own].some((f) => files.has(f))) for (const f of own) if (today.has(f)) files.add(f);
    }
    return [...files].sort();
  }
}

const reqJson = (r) => ({ requirement: r.no, title: r.title, ...(r.form ? { form: true } : {}), ...(r.mark ? { mark: r.mark } : {}) });

function whyText(map, sha) {
  const a = map.about(sha);
  if (a.why === BEFORE) return 'written before the board';
  if (a.why === OUTSIDE) return `brought by commit ${short(sha)}, which came with no landing of the board`;
  if (a.why === UNREAD) return `the clone is shallow, so git cannot tell what brought it`;
  if (a.why === 'back') return `put back by commit ${short(sha)}, which took B${a.batch.no} back`;
  if (a.why === 'card') return `brought by ${cardsText(a.cards.map((c) => c.no))} (B${a.batch.no}), which named no requirement`;
  return null;
}

const cardsText = (nos) => `card${nos.length === 1 ? '' : 's'} ${nos.join(' ')}`;

function ofFile(ctx, file, repo, from, to) {
  const map = new LineMap(ctx, repo);
  if (!map.dir) ctx.repoDir(repo);
  const where = `${map.branch} at ${short(map.tip ?? '')}`;
  const held = map.tip ? map.told(map.history.tree()).files : null;
  const lines = held?.includes(file) ? map.trace(map.tip, file) : null;
  const what = { kind: 'file', file, ...(from != null ? { from, to: to ?? from } : {}) };
  if (map.unread) return { what, target: map.branch, at: map.tip, unread: map.unread, lines: null, segments: [] };
  if (!lines) throw new Refusal(`there is no file ${file} on ${where}: the lines are those of the target today; nothing is recorded`, ctx.cmd('impact <requirement | file> --lines'));
  const last = to ?? from ?? lines.length;
  if (from != null && (from < 1 || last < from || last > lines.length)) throw new Refusal(`${file} has ${plural(lines.length, 'line')} on ${where}, and no lines ${from}-${last}; nothing is recorded`, ctx.cmd(`impact file:${file} --lines`));
  const segments = [];
  for (let n = from ?? 1; n <= last; n++) {
    const { sha, rewritten } = lines[n - 1];
    const a = map.about(sha);
    const seg = {
      from: n, to: n,
      requirements: a.reqs.map(reqJson),
      rewritten: rewritten ? map.about(rewritten).reqs.map(reqJson) : [],
      reason: a.why,
      why: whyText(map, sha),
      batch: a.batch ? `B${a.batch.no}` : null, landing: a.batch?.landed?.commit ?? null, cards: a.cards.map((c) => c.no), commit: sha,
    };
    const prev = segments.at(-1);
    if (prev && JSON.stringify({ ...prev, from: 0, to: 0 }) === JSON.stringify({ ...seg, from: 0, to: 0 })) prev.to = n;
    else segments.push(seg);
  }
  if (map.unread) return { what, target: map.branch, at: map.tip, unread: map.unread, lines: null, segments: [] };
  return { what, target: map.branch, at: map.tip, lines: lines.length, segments };
}

function rangesOf(nos) {
  const out = [];
  for (const n of nos) {
    if (out.length && out.at(-1)[1] === n - 1) out.at(-1)[1] = n;
    else out.push([n, n]);
  }
  return out;
}

function planOf(ctx, r, only) {
  const b = ctx.board();
  const under = (q) => q.id === r.id || b.lineage(q).has(r.id);
  const landed = [...b.batches.values()].filter((x) => x.landed?.commit && !x.reverted && (x.active ?? x.cards).some((id) => b.cards.get(id) && b.lineage(b.cards.get(id)).has(r.id) || (x.landed.served?.[id]?.requirements ?? []).some((q) => b.cards.get(q.requirement) && under(b.cards.get(q.requirement)))));
  const repos = only ? [only] : [...new Set(landed.map((x) => x.repo ?? b.product))];
  const targets = [];
  const maps = [];
  for (const repo of repos) {
    const map = new LineMap(ctx, repo);
    const other = b.otherRepo(repo);
    targets.push({ ...(other ? { repo: other } : {}), target: map.branch, at: map.tip });
    for (const x of landed) if (b.sameRepo(x.repo, repo) && map.tip) map.told({ why: map.history.below(x) });
    const serves = (sha) => map.about(sha).reqs.some(under);
    const shas = [...map.parents.keys()].filter(serves);
    maps.push({ repo: other, map, serves, may: shas.length ? map.candidates(shas) : [] });
  }
  return { card: r, what: { kind: 'requirement', no: r.no, title: r.title }, targets, landed: landed.length, maps };
}

function linesOfPlan(plan) {
  const files = [];
  const alone = (map, sha) => {
    const reqs = map.about(sha).reqs;
    return reqs.length > 0 && reqs.every((q) => q.id === plan.card.id);
  };
  for (const { repo, map, serves, may } of plan.maps) {
    for (const file of may) {
      const own = [];
      const rewritten = [];
      const left = [];
      (map.trace(map.tip, file) ?? []).forEach((l, i) => {
        if (serves(l.sha)) {
          own.push(i + 1);
          if (alone(map, l.sha)) left.push(i + 1);
        } else if (l.rewritten && serves(l.rewritten)) rewritten.push(i + 1);
      });
      if (own.length || rewritten.length) files.push({ ...(repo ? { repo } : {}), file, count: own.length, lines: rangesOf(own), rewritten: rangesOf(rewritten), left: rangesOf(left) });
    }
  }
  return files;
}

const unreadOf = (plan) => plan.maps.find(({ map }) => map.unread)?.map.unread ?? null;

async function ofRequirement(ctx, r, only) {
  const plan = planOf(ctx, r, only);
  for (const { map, may } of plan.maps) if (may.length) map.ready = await blameMany(map.dir, map.tip, may);
  const files = linesOfPlan(plan).map(({ left, ...f }) => f);
  const unread = unreadOf(plan);
  return { what: plan.what, targets: plan.targets, landed: plan.landed, files, ...(unread ? { unread } : {}) };
}

function readNow(ctx, r, dl, only = null) {
  const before = dl.missed;
  let x = null;
  try {
    x = underDeadline(dl, () => {
      const plan = planOf(ctx, r, only);
      const files = linesOfPlan(plan);
      return { plan, files, unread: unreadOf(plan) };
    });
  } catch (e) {
    if (!(e instanceof Refusal)) throw e;
    dl.missed += 1;
  }
  return dl.missed === before ? x : null;
}

const CUT_FILES = 3;
const whereOf = ({ targets }) => targets.map((t) => `${t.repo ? `${t.repo} ` : ''}${t.target}${t.at ? ` at ${short(t.at)}` : ''}`).join(', ');
const fileRow = (f, ranges) => `  ${f.repo ? `${f.repo}: ` : ''}${f.file}: ${rangesText(ranges, 6)}`;
const countOf = (ranges) => ranges.reduce((n, [x, y]) => n + y - x + 1, 0);

export function briefCodeLines(ctx, r, dl) {
  const head = `requirement ${r.no} · ${cut(r.title, 80)}`;
  const cmd = ctx.cmd(`impact ${r.no} --lines`);
  const x = readNow(ctx, r, dl);
  if (!x) return [`${head}: the map gave no answer here: ${cmd}`];
  if (!x.plan.landed) return [`${head}: no line comes from it: no card under it has landed`];
  if (x.unread) return [`${head}: its lines are ${unreadText(x.unread)}: ${cmd}`];
  const own = x.files.filter((f) => f.count);
  if (!own.length) return [`${head}: no line on ${whereOf(x.plan)} comes from it: none of what its cards brought is there today`];
  const rest = own.length - CUT_FILES;
  return [
    `${head}: serves it on ${whereOf(x.plan)}: ${plural(own.reduce((n, f) => n + f.count, 0), 'line')} in ${plural(own.length, 'file')}`,
    ...own.slice(0, CUT_FILES).map((f) => fileRow(f, f.lines)),
    ...(rest > 0 ? [`  … ${plural(rest, 'more file')}: ${cmd}`] : []),
  ];
}

export function leftCodeLines(ctx, r) {
  const cmd = ctx.cmd(`impact ${r.no} --lines`);
  const x = readNow(ctx, r, deadlineOf(LINES_WAIT_MS));
  if (!x) return [`the code it left: the map gave no answer here: ${cmd}`];
  if (x.unread) return [`the code it left: ${unreadText(x.unread)}: ${cmd}`];
  const left = x.files.filter((f) => f.left.length);
  if (!left.length) return ['no line is left by it: none of the code that served only it is on the target today'];
  const rest = left.length - CUT_FILES;
  return [
    `the code that served only it, as a proposal to look through; the board removes nothing: ${plural(left.reduce((n, f) => n + countOf(f.left), 0), 'line')} in ${plural(left.length, 'file')} on ${whereOf(x.plan)}`,
    ...left.slice(0, CUT_FILES).map((f) => fileRow(f, f.left)),
    ...(rest > 0 ? [`  … ${plural(rest, 'more file')}: ${cmd}`] : []),
  ];
}

const ASK = 'impact <requirement | file | file:<line>> --lines';

// what is asked: a requirement by its number, or a file of the target, whole or some lines of it
export function linesOf(ctx, raw, { repo = null } = {}) {
  const text = String(raw ?? '').trim();
  if (!text) throw new UsageError('the lines are shown for a requirement or a file', `${ctx.m} ${ASK}`);
  const path = text.replace(/^file:/, '');
  const p = path === text ? parseLabel(text) : null;
  if (p?.kind === 'card' && (!p.alias || ctx.board().find('card', p.no))) {
    const c = ctx.resolve(text, ['card']);
    if (c.kind !== 'requirement') throw new UsageError(`card ${c.no} is no requirement: the lines are shown for a requirement or a file`, ctx.cmd(`impact ${c.no}`));
    return ofRequirement(ctx, c, repo);
  }
  if (p || /^commit:/.test(text)) throw new UsageError(`${text} is no requirement and no file: the lines are shown for those two`, `${ctx.m} ${ASK}`);
  const m = RANGE.exec(path);
  return ofFile(ctx, (m ? m[1] : path).replace(/^\.\//, ''), repo, m ? Number(m[2]) : null, m ? Number(m[3] ?? m[2]) : null);
}

export const namesLines = (raw) => !/^commit:/.test(String(raw ?? '')) && RANGE.test(String(raw ?? '').trim());

const rangeText = ([x, y]) => (x === y ? `${x}` : `${x}-${y}`);
const rangesText = (rs, n = 12) => (rs.length > n ? `${rs.slice(0, n).map(rangeText).join(' ')} and ${rs.length - n} more places` : rs.map(rangeText).join(' '));
const reqText = (r) => `requirement ${r.requirement} (${cut(r.title, 60)}${r.mark ? `, ${r.mark}` : ''}${r.form ? ', about the form of the code' : ''})`;

const whoText = (xs, n = 12) => (xs.length > n ? `${xs.slice(0, n).join(' ')} and ${xs.length - n} more` : xs.join(' '));

// in the summary of a file, the lines with no requirement stand in one row for each reason, with the cards or commits they came with
function noneOf(s) {
  if (s.reason === 'card') return ['no requirement, brought by a card that named none', s, s.cards.map((c) => `card ${c}`)];
  if (s.reason === OUTSIDE) return ['no requirement, brought by a commit that came with no landing of the board', s, [short(s.commit)]];
  if (s.reason === UNREAD) return [`unread, ${s.why}`, s];
  return [`no requirement, ${s.why}`, s];
}

export function linesLines(x) {
  if (x.what.kind === 'requirement') {
    const out = [`requirement ${x.what.no} · ${cut(x.what.title, 80)}`];
    const where = whereOf(x);
    const own = x.files.filter((f) => f.count);
    const row = (f, rs) => `  ${f.repo ? `${f.repo}: ` : ''}${f.file}: ${rangesText(rs)}`;
    if (x.unread) out.push(`its lines: ${unreadText(x.unread)}`);
    if (own.length) out.push(`${x.unread ? 'git could read: ' : ''}serves it on ${where}: ${plural(own.reduce((n, f) => n + f.count, 0), 'line')} in ${plural(own.length, 'file')}`, ...own.map((f) => row(f, f.lines)));
    else if (!x.unread) out.push(x.landed ? `no line on ${where} comes from it: none of what its cards brought is there today` : 'no line comes from it: no card under it has landed');
    const touched = x.files.filter((f) => f.rewritten.length);
    if (touched.length) out.push('rewritten for it, and serving other requirements:', ...touched.map((f) => row(f, f.rewritten)));
    return out;
  }
  const { file, from } = x.what;
  if (x.unread) return [`file ${file} on ${x.target}: its lines are ${unreadText(x.unread)}`];
  const out = [`file ${file} on ${x.target} at ${short(x.at)}: ${plural(x.lines, 'line')}`];
  if (from != null) {
    for (const s of x.segments) {
      const brought = s.batch && s.requirements.length ? ` · brought by ${cardsText(s.cards)} (${s.batch}${s.landing ? ` at ${short(s.landing)}` : ', which never landed'}), commit ${short(s.commit)}` : '';
      const after = s.rewritten.length ? ` · rewritten since for ${s.rewritten.map(reqText).join(', ')}` : '';
      out.push(`${s.from === s.to ? 'line' : 'lines'} ${rangeText([s.from, s.to])}: ${s.requirements.length ? s.requirements.map(reqText).join(', ') : `${s.reason === UNREAD ? 'unread' : 'no requirement'}: ${s.why}`}${brought}${after}`);
    }
    return out;
  }
  const rows = new Map();
  const put = (order, name, s, who = []) => {
    const r = rows.get(name) ?? { order, count: 0, ranges: [], who: new Set() };
    who.forEach((w) => r.who.add(w));
    r.count += s.to - s.from + 1;
    if (r.ranges.at(-1)?.[1] === s.from - 1) r.ranges.at(-1)[1] = s.to;
    else r.ranges.push([s.from, s.to]);
    rows.set(name, r);
  };
  for (const s of x.segments) {
    for (const r of s.requirements) put(0, reqText(r), s);
    if (!s.requirements.length) put(1, ...noneOf(s));
    for (const r of s.rewritten) put(2, `rewritten since for ${reqText(r)}`, s);
  }
  for (const [name, r] of [...rows].sort((p, q) => p[1].order - q[1].order || q[1].count - p[1].count)) out.push(`${name}${r.who.size ? ` (${whoText([...r.who])})` : ''}: ${plural(r.count, 'line')}: ${rangesText(r.ranges)}`);
  return out;
}
