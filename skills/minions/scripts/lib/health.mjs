import fs from 'node:fs';
import path from 'node:path';
import { git, revParse, commitInfo, firstParents, worktreeList, dirtyFiles } from './git.mjs';
import { damagedLines } from './store.mjs';
import { staleBatches } from './moves.mjs';
import { reviewStalled } from './engine.mjs';
import { MARKERS_REVIEWED } from './state.mjs';
import { landedItems, unjudgedItems, flagSettled, doubtWaiting, settledText, doubtText } from './flags.mjs';
import { allWaits, failedCall } from './waits.mjs';
import { clockMs } from './clock.mjs';
import { seatsView } from './seats.mjs';
import { filesOf, conflicted } from './turns.mjs';
import { pushHealth } from './pushes.mjs';
import { recordHealth } from './sync.mjs';
import { median, plural, short, realpath, cut, Refusal, processCache } from './util.mjs';
import { siftStats } from './sift.mjs';
import { worksInOwnFolder } from './ownfolder.mjs';
import { CHANGELOG, versionOf } from './changelog.mjs';
import { ruleCost, ruleCostLines, ruleCostText } from './rulecost.mjs';

export function targetTip(ctx, repo = null) {
  const b = ctx.board();
  const dir = ctx.repoDir(repo, { quiet: true });
  if (!dir || !b.branchOf(repo)) return null;
  return revParse(dir, `refs/heads/${b.branchOf(repo)}`);
}

export function targetLag(ctx) {
  const b = ctx.board();
  const dir = ctx.repoDir(null, { quiet: true });
  const target = b.branchOf(null);
  if (!dir || !target || !b.deliversPr()) return null;
  const name = `${b.config.get('deliver.remote')}/${target}`;
  const r = git(dir, ['rev-list', '--count', `refs/heads/${target}..refs/remotes/${name}`], { allowFail: true });
  const n = r.ok ? Number(r.out) : 0;
  return n ? `${target} is ${plural(n, 'commit')} behind ${name}` : null;
}

export function sideWork(ctx, { since = null } = {}) {
  const b = ctx.board();
  const dir = ctx.repoDir(null, { quiet: true });
  const from = since ?? b.init?.commit;
  if (!dir || !from || worksInOwnFolder(ctx)) return { count: 0, commits: [] };
  const tip = targetTip(ctx);
  if (!tip) return { count: 0, commits: [] };
  const brought = batchCommits(b, dir);
  const recRel = recordRel(ctx);
  const folder = boardFolder(ctx);
  const released = releasedVersions(b);
  const commits = [];
  for (const { hash, body, files } of sideLog(dir, from, tip)) {
    // a landing made before the record kept its commits carried the board's mark in its message
    if (brought.has(hash) || /^Minions-Batch:[ \t]*\S/m.test(body)) continue;
    if (recRel != null) {
      const outsideRecord = files.filter((f) => !(f === recRel || f.startsWith(recRel + '/')));
      if (files.length && !outsideRecord.length) continue;
      if (folder && !outsideRecord.some((f) => f.startsWith(folder + '/'))) continue;
    }
    if (released.length && files.includes(CHANGELOG) && addedHeadings(dir, hash).some((v) => released.includes(v))) continue;
    commits.push(hash);
  }
  return { count: commits.length, commits };
}

// The commits on the target since the rule that work stands under a requirement took hold, which no card brought: a commit made by hand or a pull request merged outside.
// A card that stands under a requirement adopts them by landing in place from before them.
export function notIntegrated(ctx) {
  const b = ctx.board();
  const since = b.doorStart?.commit;
  if (!since) return { count: 0, commits: [] };
  return sideWork(ctx, { since });
}

export function notIntegratedLine(ctx, side = notIntegrated(ctx)) {
  if (!side.count) return null;
  const b = ctx.board();
  const dir = ctx.repoDir(null, { quiet: true });
  const oldest = side.commits.at(-1);
  const parent = dir ? git(dir, ['rev-parse', '--verify', '-q', `${oldest}^`], { allowFail: true }).out.trim() : '';
  return `not integrated: ${plural(side.count, 'commit')} on ${b.branchOf(null)} that no card brought, since the rule that work stands under a requirement took hold (${side.commits.slice(0, 8).map((h) => h.slice(0, 7)).join(' ')}${side.count > 8 ? ' …' : ''}); a card that stands under a requirement adopts them: ${ctx.cmd(`land --here <card> --since ${parent ? parent.slice(0, 12) : '<the commit before them>'}`)}`;
}

function batchCommits(b, dir) {
  const out = new Set();
  for (const x of b.batches.values()) {
    if (x.reverted?.commit) out.add(x.reverted.commit);
    const commit = x.landed?.commit;
    if (!commit || b.broughtNothing(x)) continue;
    out.add(commit);
    if (x.landed.from) git(dir, ['rev-list', commit, `^${x.landed.from}`], { allowFail: true }).out.split('\n').filter(Boolean).forEach((h) => out.add(h));
    if (!x.base) continue;
    if (x.here || commit === x.tip) (firstParents(dir, x.base, commit) ?? []).forEach((h) => out.add(h));
    else if (x.tip) pickedInto(dir, x.tip, commit, x.base).forEach((h) => out.add(h));
  }
  return out;
}

const picks = processCache();
function pickedInto(dir, tip, commit, base) {
  const key = `${dir}\0${tip}\0${commit}\0${base}`;
  if (picks.has(key)) return picks.get(key);
  const r = git(dir, ['cherry', tip, commit, base], { allowFail: true });
  if (!r.ok) return [];
  const list = r.out.split('\n').filter((l) => l.startsWith('- ')).map((l) => l.slice(2));
  picks.set(key, list);
  return list;
}

// the versions of the releases the record holds for the target: a commit made by hand may carry the section of one
function releasedVersions(b) {
  return [...b.releases.values()].filter((r) => (r.repo ?? null) === null).map((r) => r.version);
}

const headings = processCache();
// the version headings a commit adds to the changelog, as release writes them: "## <version> (<date>)"
function addedHeadings(dir, hash) {
  const key = `${dir}\0${hash}`;
  if (headings.has(key)) return headings.get(key);
  const r = git(dir, ['diff', '--unified=0', '--no-renames', `${hash}^`, hash, '--', `:/${CHANGELOG}`], { allowFail: true });
  const list = r.ok ? r.out.split('\n').filter((l) => l.startsWith('+## ')).map((l) => versionOf(l.slice(1))) : [];
  headings.set(key, list);
  return list;
}

export function boardFolder(ctx) {
  const pre = git(ctx.root, ['rev-parse', '--show-prefix'], { allowFail: true });
  if (!pre.ok) return null;
  return pre.out.replace(/\/+$/, '') || null;
}

const sideLogs = processCache();
function sideLog(dir, from, tip) {
  const range = `${from}..${tip}`;
  const known = sideLogs.get(dir);
  if (known?.range === range) return known.list;
  const r = git(dir, ['log', '--first-parent', '-m', '--no-renames', '--name-only', '--format=%x01%H%x00%B%x00', range], { allowFail: true });
  if (!r.ok) return [];
  const list = r.out.split('\x01').filter(Boolean).map((entry) => {
    const [hash, body, files = ''] = entry.split('\0');
    return { hash, body, files: files.split('\n').filter(Boolean) };
  });
  sideLogs.set(dir, { range, list });
  return list;
}

const prefixes = processCache();
function recordRel(ctx) {
  if (prefixes.has(ctx.root)) return prefixes.get(ctx.root);
  const pre = git(ctx.root, ['rev-parse', '--show-prefix'], { allowFail: true });
  if (!pre.ok) return null;
  const rel = `${pre.out}.minions`.replace(/^\/+/, '');
  prefixes.set(ctx.root, rel);
  return rel;
}

export function protectionChanges(b) {
  const items = [];
  for (const x of b.batches.values()) {
    if (b.markersWaiting(x) && b.isOpenBatch(x)) items.push({ text: `B${x.no}: conflict markers in ${x.lastBack.detail}, sent back; fine B${x.no} lets them land`, batch: x.id });
    if (x.state !== 'landed' || flagSettled(b, x.id, landedItems(x))) continue;
    for (const p of unjudgedItems(b, x.id, landedItems(x))) items.push({ text: `B${x.no}: ${p}`, batch: x.id });
  }
  for (const p of b.probes.values()) if (p.retired && !flagSettled(b, p.id)) items.push({ text: `P${p.no} retired: ${p.retired.why ?? ''}`.trim(), probe: p.id });
  return items;
}

export function protectionLooked(b) {
  const out = [];
  const add = (ref, items = null) => {
    const s = flagSettled(b, ref, items);
    if (s && !s.fine) out.push({ ref, label: b.label(ref), text: `${b.label(ref)} looked at: ${settledText(b, s)}` });
  };
  for (const x of b.batches.values()) {
    if (x.state === 'landed' && landedItems(x).length) add(x.id, landedItems(x));
    else if (x.markersFine?.review && b.isOpenBatch(x)) out.push({ ref: x.id, label: b.label(x), text: `${b.label(x)} looked at: ${settledText(b, { cleared: { ...x.markersFine, why: b.cleared.get(x.id)?.why ?? '' } })}` });
  }
  for (const p of b.probes.values()) if (p.retired) add(p.id);
  return out;
}

export function letIn(b) {
  const per = {};
  for (const c of b.cards.values()) {
    if (!c.batch || !c.accepted) continue;
    if (c.accepted.rule === 'owner') continue;
    per[c.accepted.rule] = (per[c.accepted.rule] ?? 0) + 1;
  }
  return per;
}

export function landingFail(b, f) {
  if (f.kind !== 'probe') return true;
  const r = f.run ? b.runs.get(f.run) : null;
  return !!r && (r.where === 'target' || r.where === 'landing');
}

export function probesAtTip(ctx, tip) {
  const b = ctx.board();
  const standing = b.standingProbes(null);
  let green = 0;
  const red = [];
  const unknown = [];
  for (const p of standing) {
    const last = b.lastRun((r) => r.probe === p.id && r.state === 'done' && r.commit === tip, b.runsOfProbe(p.id));
    if (!last) unknown.push(p);
    else if (last.exit === 0 && !last.tampered) green++;
    else red.push(p);
  }
  return { standing: standing.length, green, red, unknown };
}

const CONFLICT_DAYS = 7;

// files named by landing conflicts over the last days, the most often first
export function conflictFiles(b, nowMs = clockMs()) {
  const from = nowMs - CONFLICT_DAYS * 86400000;
  const count = new Map();
  for (const x of b.batches.values()) {
    for (const f of x.fails) {
      if (f.kind !== 'conflict' || Date.parse(f.at) < from) continue;
      for (const file of filesOf(f)) count.set(file, (count.get(file) ?? 0) + 1);
    }
  }
  return [...count].map(([file, n]) => ({ file, n })).sort((p, q) => q.n - p.n || p.file.localeCompare(q.file));
}

// open batches that a landing conflict sent back twice or more, the most often first
export function conflictLoops(b) {
  return b.openBatches().map((x) => ({ batch: x, ...conflicted(x) })).filter((x) => x.times > 1).sort((p, q) => q.times - p.times || p.batch.n - q.batch.n);
}

const COST_LANDINGS = 10;

// the seconds the standing probes took at each of the last landings
export function probeCost(b) {
  const landed = [...b.batches.values()].filter((x) => x.landed).sort((p, q) => q.landed.n - p.landed.n).slice(0, COST_LANDINGS);
  const per = landed.map((x) => {
    const runs = [...b.runs.values()].filter((r) => r.probe && r.batch === x.id && (r.where === 'target' || r.where === 'landing') && r.secs != null && r.n <= x.landed.n);
    return runs.length ? runs.reduce((s, r) => s + r.secs, 0) : null;
  }).filter((v) => v != null);
  return per.length ? Math.round(median(per)) : null;
}

export function leadCalls(b) {
  const closed = [...b.leads.values()].filter((l) => l.state === 'closed');
  return { closed: closed.length, failed: closed.filter(failedCall) };
}

export function defaultsInForce(b) {
  return b.questionsOpen().filter((q) => q.default && q.to !== 'outside');
}

// T3 names the checkouts it makes t3-<id>-<id>, and a thread leaves its checkout behind when it is done.
const T3_CHECKOUT = /^t3-[0-9a-f]+-[0-9a-f]+$/;

export function t3Checkouts(ctx) {
  const b = ctx.board();
  const dir = ctx.repoDir(null, { quiet: true });
  if (!dir) return [];
  const named = new Set([...b.batches.values(), ...b.reviews.values()].filter((x) => x.worktree).map((x) => realpath(x.worktree)));
  return worktreeList(dir).slice(1).filter((w) => T3_CHECKOUT.test(path.basename(w.path)) && !named.has(w.path) && fs.existsSync(w.path));
}

export function wordsHealth(ctx) {
  const b = ctx.board();
  const acts = b.ownerActsSince(b.since.n);
  const byVia = {};
  for (const e of acts) byVia[e.via ?? '?'] = (byVia[e.via ?? '?'] ?? 0) + 1;
  return { value: acts.length, level: 'plain', detail: Object.entries(byVia).map(([k, v]) => `${k} ${v}`).join(', '), label: "owner's recorded acts", text: `${acts.length} since the start of today`, cmd: `${ctx.m} owner` };
}

// Each finding the record keeps, counted once: a card filed from it, a finding added to a card, a finding closed under a pruning,
// and a blocker of a batch review that got a probe. A standing knock is a proposal that a pruning closed, counted where it was filed.
const namedBy = (x) => (x.beyond ? 'beyond' : x.argues != null ? 'argues' : x.breaks != null ? 'breaks' : null);

export function findingRecords(b) {
  const out = [];
  for (const c of b.cards.values()) {
    const kind = namedBy(c);
    if (kind) out.push({ where: `card ${c.no}`, kind, title: c.title });
    for (const f of c.findings ?? []) {
      const k = namedBy(f);
      if (k) out.push({ where: `card ${c.no}`, kind: k, title: f.title });
    }
  }
  for (const p of b.prunings.values()) {
    for (const k of p.knocks) {
      const kind = namedBy(k);
      if (kind && !k.standing) out.push({ where: `X${p.no}`, kind, title: k.title });
    }
  }
  for (const pr of b.probes.values()) {
    const r = pr.review ? b.reviews.get(pr.review) : null;
    if (r?.kind === 'batch') out.push({ where: `card ${b.cards.get(pr.card)?.no ?? '?'}`, kind: 'breaks', title: `blocker of ${b.label(r)}, probe P${pr.no}` });
  }
  return out;
}

export function health(ctx) {
  const b = ctx.board();
  const m = ctx.m;
  const tip = targetTip(ctx);
  const side = sideWork(ctx);
  const li = letIn(b);
  const liTotal = Object.values(li).reduce((s, v) => s + v, 0);
  const prot = protectionChanges(b);
  const looked = protectionLooked(b);
  const defaults = defaultsInForce(b);
  const debt = b.debt(null);
  const pt = probesAtTip(ctx, tip);
  const landings = { red: 0, probe: 0, guard: 0, conflict: 0, reverts: 0 };
  for (const x of b.batches.values()) {
    for (const f of x.fails) if (f.kind in landings && landingFail(b, f)) landings[f.kind]++;
    if (x.reverted) landings.reverts++;
  }
  const stale = [...staleBatches(b), ...b.openReviews().filter((r) => reviewStalled(b, r))];
  const ov = b.debtOver(debt);
  const reqs = [...b.cardsIn('agreed'), ...b.cardsIn('delivered')].map((c) => ({ card: c, ...b.requirementState(c) }));
  const rk = { nothingCut: reqs.filter((x) => !x.cut.length), inWork: reqs.filter((x) => x.cut.length && !x.delivered), delivered: reqs.filter((x) => x.delivered) };
  const broken = damagedLines(ctx.root);
  const t3 = t3Checkouts(ctx);
  const damaged = broken.length ? {
    damaged: { value: broken.length, level: 'bad', detail: broken.slice(0, 10).map((d) => `${d.file} line ${d.line}`).join(', '), label: 'damaged lines', text: `${broken.length}, skipped`, cmd: `${m} doctor` },
  } : {};
  const requirements = reqs.length ? {
    requirements: {
      value: reqs.length, nothingCut: rk.nothingCut.length, inWork: rk.inWork.length, delivered: rk.delivered.length, level: rk.nothingCut.length ? 'warn' : 'plain',
      detail: rk.nothingCut.length ? `nothing cut from ${rk.nothingCut.map((x) => x.card.no).join(' ')}` : '', label: 'requirements',
      text: `${rk.nothingCut.length} agreed with nothing cut from them · ${rk.inWork.length} in work · ${rk.delivered.length} delivered`, cmd: `${m} list cards --column agreed`,
    },
  } : {};
  const lag = targetLag(ctx);
  const waits = allWaits(ctx);
  const longest = waits[0];
  const conflicts = conflictFiles(b);
  const cost = probeCost(b);
  const calls = leadCalls(b);
  const seats = seatsView(ctx.env);
  const seated = seats.cap == null ? {} : {
    seats: {
      value: seats.running, cap: seats.cap, waiting: seats.waiting.map((w) => w.name), here: seats.waiting.some((w) => w.root === ctx.root), level: seats.full ? 'warn' : 'ok',
      label: 'agents at once on this machine', text: `${seats.running} of ${seats.cap}${seats.waiting.length ? ` · waiting for a seat: ${seats.waiting.map((w) => w.name).join(', ')}` : ''}`, detail: '', cmd: `${m} hub agents`,
    },
  };
  const loops = conflictLoops(b);
  const looping = loops.length ? {
    conflict_loops: { value: loops.length, level: 'warn', label: 'batches back for conflicts twice or more', text: loops.map((x) => `B${x.batch.no} ${plural(x.times, 'time')} in ${x.files.join(', ')}`).join(' · '), detail: '', cmd: `${m} health conflict-loops` },
  } : {};
  const push = pushHealth(b, m, ctx.repoDir(null, { quiet: true }));
  const found = findingRecords(b);
  const kinds = { breaks: 0, beyond: 0, argues: 0 };
  for (const f of found) kinds[f.kind]++;
  const inForce = [...b.prunings.values()].filter((p) => b.pruningInForce(p));
  const ruled = ruleCost(b, clockMs());
  const record = recordHealth(ctx);
  const out = {
    side_work: { value: side.count, level: side.count ? 'warn' : 'ok', detail: side.commits.slice(0, 10).map((h) => h.slice(0, 7)).join(' '), label: 'side work', text: plural(side.count, 'commit'), cmd: `${m} health` },
    let_in: { value: liTotal, level: 'plain', detail: Object.entries(li).map(([k, v]) => `${k} ${v}`).join(', '), label: 'cards let in without the owner', text: `${liTotal}${liTotal ? ` (${Object.entries(li).map(([k, v]) => `${k} ${v}`).join(', ')})` : ''}`, cmd: `${m} list cards` },
    protection: { value: prot.length, level: prot.length ? 'bad' : 'ok', detail: prot.map((p) => p.text).join('; '), looked: looked.map((p) => p.text), label: 'protection changes', text: `${prot.length}${looked.length ? ` · ${plural(looked.length, 'more')} looked at` : ''}`, cmd: `${m} health` },
    defaults: { value: defaults.length, level: defaults.length ? 'warn' : 'ok', detail: defaults.map((q) => `Q${q.no} since ${q.at}`).join(', '), label: 'defaults in force', text: `${defaults.length}`, cmd: `${m} owner` },
    debt: { value: debt.cards, lines: debt.lines, limit: { cards: b.config.get('checkpoint.cards'), lines: b.config.get('checkpoint.lines') }, level: ov ? 'bad' : debt.cards ? 'warn' : 'ok', detail: `${plural(debt.batches.length, 'batch', 'batches')}${debt.looks.length ? ` and ${plural(debt.looks.length, 'card')} outside them` : ''}`, label: 'debt', text: `${plural(debt.cards, 'card')}, ${plural(debt.lines, 'line')}`, cmd: `${m} review --debt` },
    probes: { value: pt.standing, green: pt.green, secs: cost, level: pt.red.length ? 'bad' : pt.unknown.length ? 'warn' : 'ok', detail: pt.red.map((p) => `P${p.no} red`).join(', '), label: 'probes', text: `${pt.standing} standing${pt.standing ? `, ${pt.green} green at the tip` : ''}${cost != null ? `, ${cost} s per landing` : ''}`, cmd: `${m} probes` },
    landings: { value: landings.red + landings.probe + landings.guard, conflicts: landings.conflict, reverts: landings.reverts, level: landings.red + landings.probe + landings.guard ? 'warn' : 'ok', detail: `red ${landings.red}, probe ${landings.probe}, guard ${landings.guard}, conflicts ${landings.conflict}, reverts ${landings.reverts}`, label: 'red landings', text: `${landings.red + landings.probe + landings.guard}`, cmd: `${m} list batches` },
    waits: {
      value: waits.length, level: waits.some((w) => w.over) ? 'bad' : waits.length ? 'warn' : 'ok', label: 'longest wait without a holder',
      text: longest ? `${longest.what} since ${longest.since} (${longest.long}) → ${longest.move}` : '0', detail: waits.slice(1).map((w) => w.line).join('; '), cmd: `${m} health waits`,
    },
    conflicts: { value: conflicts.reduce((s, f) => s + f.n, 0), level: 'plain', label: `files in landing conflicts over ${CONFLICT_DAYS} days`, text: conflicts.length ? conflicts.slice(0, 5).map((f) => `${f.file} ${f.n}`).join(', ') : 'none', detail: '', cmd: `${m} health conflicts` },
    lead_calls: { value: calls.failed.length, closed: calls.closed, level: calls.failed.length ? 'warn' : 'ok', label: 'lead calls that recorded nothing', text: `${calls.failed.length} of ${calls.closed}`, detail: calls.failed.slice(-10).map((l) => `L${l.no} ${l.situation}`).join(', '), cmd: `${m} health lead-calls` },
    stalled: { value: stale.length, level: stale.length ? 'warn' : 'ok', detail: stale.map((x) => b.label(x)).join(' '), label: 'stale', text: `${stale.length}`, cmd: `${m} list batches` },
    checkouts: { value: t3.length, level: t3.length ? 'plain' : 'ok', label: 'T3 checkouts with no batch', text: String(t3.length), detail: '', cmd: `${m} health checkouts` },
    words: wordsHealth(ctx),
    ...(record ? { record } : {}),
    ...damaged,
    ...requirements,
    findings: {
      value: found.length, ...kinds, level: 'plain', label: 'findings',
      text: `${kinds.breaks} named what they broke · ${kinds.beyond} beyond what is written · ${kinds.argues} argued with what is written`, detail: '', cmd: `${m} health findings`,
    },
    prunings: {
      value: inForce.length, knocks: inForce.reduce((s, p) => s + p.knocks.length, 0), level: 'plain', label: 'prunings',
      text: inForce.length ? inForce.map((p) => `X${p.no} ${cut(p.what, 60)}, knocked on ${p.knocks.length}`).join('; ') : 'none in force', detail: '', cmd: `${m} list prunings`,
    },
    // A record an earlier version started shows no rule cost, as that version did.
    ...(b.init?.standing === true ? { rule_cost: {
      value: ruled.rose.length, rose: ruled.rose, since: ruled.since, now: ruled.now, before: ruled.before, level: ruled.rose.length ? 'warn' : 'plain', label: 'what the requirement rule costs',
      text: ruleCostText(ruled), detail: ruled.rose.length ? `rose against the week before: ${ruled.rose.join(', ')}` : '', cmd: `${m} health rule-cost`,
    } } : {}),
    ...seated,
    ...looping,
    ...(push ? { push } : {}),
  };
  if (lag) {
    for (const x of [out.side_work, out.probes]) {
      x.lag = lag;
      if (x.level === 'ok') x.level = 'warn';
    }
  }
  return out;
}

export function stats(ctx) {
  const b = ctx.board();
  const cols = {};
  const kinds = {};
  for (const c of b.cards.values()) {
    const col = b.column(c);
    cols[col] = (cols[col] ?? 0) + 1;
    kinds[c.kind] = (kinds[c.kind] ?? 0) + 1;
  }
  const bs = [...b.batches.values()];
  const t = (x) => Date.parse(x);
  const batches = {
    count: bs.length,
    cardsPerBatch: median(bs.map((x) => x.cards.length)),
    openToReport: median(bs.filter((x) => x.reports.length).map((x) => (t(x.reports[0].at) - t(x.at)) / 1000)),
    reportToLand: median(bs.filter((x) => x.landed && x.reports.length).map((x) => (t(x.landed.at) - t(x.reports[x.reports.length - 1].at)) / 1000)),
    cameBack: bs.reduce((s, x) => s + x.backs, 0),
  };
  const runs = {};
  for (const r of b.runs.values()) {
    const k = r.probe ? 'probe' : r.check ?? '?';
    const s = (runs[k] ??= { green: 0, red: 0, flaky: 0, secs: [] });
    if (r.state !== 'done') continue;
    if (r.exit === 0 && !r.tampered) s.green++;
    else s.red++;
    if (r.flaky) s.flaky++;
    if (r.secs != null) s.secs.push(r.secs);
  }
  for (const s of Object.values(runs)) {
    s.medianSecs = median(s.secs);
    delete s.secs;
  }
  const landings = { auto: 0, manual: 0, red: 0, probe: 0, guard: 0, conflict: 0, reverted: 0 };
  for (const x of bs) {
    if (x.landed) landings[x.landed.auto ? 'auto' : 'manual']++;
    for (const f of x.fails) if (f.kind in landings && landingFail(b, f)) landings[f.kind]++;
    if (x.reverted) landings.reverted++;
  }
  const probes = { registered: b.probes.size, redThenGreen: 0, standing: b.standingProbes().length };
  for (const p of b.probes.values()) if ([...b.runs.values()].some((r) => r.probe === p.id && r.exit === 0)) probes.redThenGreen++;
  const reviews = {};
  for (const r of b.reviews.values()) {
    const s = (reviews[r.kind] ??= { count: 0, findings: 0, confirmed: 0, rounds: [] });
    s.count++;
    s.rounds.push(r.round);
    if (r.verdict) {
      s.findings += r.verdict.findings.length;
      s.confirmed += r.verdict.findings.filter((f) => f.confirmed).length;
    }
  }
  for (const s of Object.values(reviews)) {
    s.maxRound = Math.max(0, ...s.rounds);
    delete s.rounds;
  }
  const escaped = [...b.cards.values()].filter((c) => c.caused_by.length).length;
  const qs = [...b.questions.values()];
  const questions = { answered: qs.filter((q) => q.answer && q.answer.by !== 'engine' && !q.answer.rewritten).length, onDefault: qs.filter((q) => !q.answer && q.default).length, open: qs.filter((q) => !q.answer).length };
  const agents = {};
  for (const a of b.agents.values()) {
    const k = `${a.role} ${a.model ?? '?'}`;
    const s = (agents[k] ??= { count: 0, secs: 0, tokens: null, cost: null });
    s.count++;
    s.secs += a.secs ?? 0;
    if (a.usage) {
      s.tokens = (s.tokens ?? 0) + (a.usage.input ?? 0) + (a.usage.output ?? 0);
      s.cost = (s.cost ?? 0) + (a.usage.cost ?? 0);
    }
  }
  for (const s of Object.values(agents)) if (s.cost != null) s.cost = Math.round(s.cost * 10000) / 10000;
  const writes = {};
  for (const e of b.events) {
    const role = e.by === 'owner' ? 'owner' : e.by === 'engine' ? 'engine' : e.by === 'lead' ? 'lead' : /^w/.test(e.by) ? 'worker' : /^r/.test(e.by) ? 'reviewer' : e.by;
    writes[role] = (writes[role] ?? 0) + 1;
  }
  const done = cols.done ?? 0;
  const sift = siftStats(b);
  return { cards: { columns: cols, kinds }, batches, runs, landings, probes, reviews, escaped, questions, agents, writes, writesPerDoneCard: done ? Math.round((b.events.length / done) * 10) / 10 : null, ...(sift ? { sift } : {}) };
}

function removedLines(dir, commit, file, max = 40) {
  const info = commitInfo(dir, commit);
  if (!info?.parents?.length) return [];
  const r = git(dir, ['diff', '--unified=0', info.parents[0], commit, '--', file], { allowFail: true });
  if (!r.ok) return [];
  return r.out.split('\n').filter((l) => l.startsWith('-') && !l.startsWith('---')).map((l) => l.slice(1)).slice(0, max);
}

function judged(b, ref, items = null) {
  const s = b.fine.has(ref) ? null : flagSettled(b, ref, items);
  const d = s ? null : doubtWaiting(b, ref);
  return {
    cleared: s?.cleared ? { by: s.cleared.by, review: b.label(s.cleared.review), why: s.cleared.why, at: s.cleared.at, text: settledText(b, s) } : null,
    answered: s?.answered ? { question: b.label(s.answered.question), answer: s.answered.question.answer.text, review: b.label(s.answered.review), text: settledText(b, s) } : null,
    doubt: d ? { by: d.review.reviewer, review: b.label(d.review), line: d.doubt, question: d.question ? b.label(d.question) : null, lead: `L${d.lead.no}`, text: doubtText(b, d) } : null,
  };
}

function protectionItems(ctx) {
  const b = ctx.board();
  const out = [];
  for (const x of b.batches.values()) {
    if (b.markersWaiting(x) && b.isOpenBatch(x)) {
      const files = [{ text: `conflict markers in ${x.lastBack.detail}`, path: (x.lastBack.files ?? []).join(', ') || null, markers: true, lines: [] }];
      out.push({ label: `B${x.no}`, kind: 'batch', fine: false, ...judged(b, x.id), commit: null, at: x.lastBack.at, worker: x.worker, cards: b.cardsOf(x.active).map((c) => ({ no: c.no, title: c.title })), files });
      continue;
    }
    if (b.isOpenBatch(x) && x.markersFine?.review && x.lastBack?.kind === 'markers') {
      const files = [{ text: `conflict markers in ${x.lastBack.detail}`, path: (x.lastBack.files ?? []).join(', ') || null, markers: true, lines: [] }];
      out.push({ label: `B${x.no}`, kind: 'batch', fine: false, ...judged(b, x.id), commit: null, at: x.lastBack.at, worker: x.worker, cards: b.cardsOf(x.active).map((c) => ({ no: c.no, title: c.title })), files });
      continue;
    }
    const protect = landedItems(x);
    if (!protect.length) continue;
    const dir = ctx.repoDir(x.repo ?? null, { quiet: true });
    const files = protect.map((p) => {
      const del = p.match(/^deleted test lines: (.+) \(-(\d+) \+(\d+)\)$/);
      if (del) return { text: p, path: del[1], removed: Number(del[2]), added: Number(del[3]), lines: dir && x.landed.commit ? removedLines(dir, x.landed.commit, del[1]) : [] };
      const skip = p.match(/^added skip: ([^:]+): (.*)$/);
      if (skip) return { text: p, path: skip[1], skip: skip[2], lines: [] };
      if (p.startsWith(MARKERS_REVIEWED)) return { text: p, path: p.slice(MARKERS_REVIEWED.length), markers: true, lines: [] };
      return { text: p, path: null, lines: [] };
    });
    out.push({
      label: `B${x.no}`, kind: 'batch', fine: b.fine.has(x.id), ...judged(b, x.id, landedItems(x)), commit: short(x.landed.commit), at: x.landed.at, worker: x.worker,
      cards: b.cardsOf(x.active).map((c) => ({ no: c.no, title: c.title })), files,
    });
  }
  for (const p of b.probes.values()) {
    if (!p.retired) continue;
    out.push({ label: `P${p.no}`, kind: 'probe', fine: b.fine.has(p.id), ...judged(b, p.id), at: p.retired.at ?? null, why: p.retired.why ?? null, cmd: p.cmd, cards: b.guardedCards(p).map((c) => ({ no: c.no, title: c.title })), files: [] });
  }
  return out;
}

export function healthDetail(ctx, key) {
  const b = ctx.board();
  const h = health(ctx);
  if (!h[key]) throw new Refusal(`there is no indicator ${key}`, ctx.cmd('health'));
  const cardRef = (c) => ({ no: c.no, title: c.title });
  let items = [];
  if (key === 'damaged') {
    items = damagedLines(ctx.root);
  } else if (key === 'side_work') {
    const dir = ctx.repoDir(null, { quiet: true });
    items = sideWork(ctx).commits.map((hash) => {
      const info = dir ? commitInfo(dir, hash) : null;
      return { commit: hash.slice(0, 7), subject: (info?.body ?? '').split('\n')[0], at: info ? new Date(info.time * 1000).toISOString().replace(/\.\d+Z$/, 'Z') : null };
    });
  } else if (key === 'let_in') {
    items = [...b.cards.values()].filter((c) => c.batch && c.accepted && c.accepted.rule !== 'owner').map((c) => {
      const d = c.accepted.rule === 'decision' ? b.decisions.get(c.accepted.decision) : null;
      return { ...cardRef(c), rule: c.accepted.rule, decision: d ? `D${d.no}` : null, words: d?.words ?? null, via: d?.via ?? null, from: c.from ? b.label(c.from) : null };
    });
  } else if (key === 'protection') {
    items = protectionItems(ctx);
  } else if (key === 'defaults') {
    items = defaultsInForce(b).map((q) => ({ label: `Q${q.no}`, text: q.text, default: q.default, since: q.at, to: q.to, holds: b.heldCards(q).map((c) => c.no) }));
  } else if (key === 'debt') {
    const d = b.debt(null);
    items = d.batches.map((x) => ({ label: `B${x.no}`, lines: x.landed.lines ?? 0, at: x.landed.at, commit: short(x.landed.commit), cards: b.cardsOf(x.active).map(cardRef) }));
    items.push(...d.looks.map((c) => ({ label: String(c.no), look: true, text: 'waits for a look, outside the batches in the debt', at: (c.landed ?? c.done).at, cards: [cardRef(c)] })));
  } else if (key === 'probes') {
    const tip = targetTip(ctx);
    items = b.standingProbes(null).map((p) => {
      const last = b.lastRun((r) => r.probe === p.id && r.state === 'done' && r.commit === tip, b.runsOfProbe(p.id));
      return { label: `P${p.no}`, cmd: p.cmd, cards: b.guardedCards(p).map(cardRef), state: !last ? 'unknown' : last.exit === 0 && !last.tampered ? 'green' : 'red', run: last ? `R${last.no}` : null, at: last?.at ?? null };
    });
  } else if (key === 'landings') {
    for (const x of b.batches.values()) {
      for (const f of x.fails) {
        if (!['red', 'probe', 'guard', 'conflict'].includes(f.kind) || !landingFail(b, f)) continue;
        const r = f.run ? b.runs.get(f.run) : null;
        items.push({ label: `B${x.no}`, kind: f.kind, detail: f.detail, run: r ? `R${r.no}` : null, at: f.at, n: f.n, landed: !!(x.landed && x.landed.n > f.n), cards: b.cardsOf(x.cards).map(cardRef) });
      }
      if (x.reverted) items.push({ label: `B${x.no}`, kind: 'revert', detail: x.reverted.why, run: null, at: x.reverted.at, n: x.reverted.n, landed: false, cards: b.cardsOf(x.cards).map(cardRef) });
    }
    items.sort((p, q) => q.n - p.n);
    items.forEach((x) => delete x.n);
  } else if (key === 'stalled') {
    items = staleBatches(b).map((x) => ({ label: `B${x.no}`, worker: x.worker, since: x.lastEventAt, cards: b.cardsOf(x.active).map(cardRef) }));
    for (const r of b.openReviews().filter((x) => reviewStalled(b, x))) {
      items.push({ label: b.label(r), reviewer: r.reviewer, since: r.at, cards: b.reviewCards(r).map(cardRef) });
    }
  } else if (key === 'waits') {
    items = allWaits(ctx).map((w) => ({ label: b.label(w.ref), kind: w.kind, text: `${w.line}, since ${w.since}${w.over ? ', past wait.limit' : ''} → ${w.move}`, since: w.since, secs: Math.round(w.ms / 1000), over: w.over, move: w.move, cards: b.cardsOf(w.cards).map(cardRef) }));
  } else if (key === 'conflicts') {
    items = conflictFiles(b).map((f) => ({ label: f.file, text: plural(f.n, 'conflict'), n: f.n }));
  } else if (key === 'conflict_loops') {
    items = conflictLoops(b).map((x) => ({ label: `B${x.batch.no}`, text: `${plural(x.times, 'conflict')} in ${x.files.join(', ')}`, n: x.times, cards: b.cardsOf(x.batch.active).map(cardRef) }));
  } else if (key === 'lead_calls') {
    items = leadCalls(b).failed.map((l) => ({ label: `L${l.no}`, situation: l.situation, text: `${l.situation}${l.ref ? ` on ${b.label(l.ref)}` : ''}: ${l.note ?? ''}`, at: l.closedAt }));
  } else if (key === 'seats') {
    items = seatsView(ctx.env).waiting.map((w) => ({ label: w.name, root: w.root, since: w.since, here: w.root === ctx.root }));
  } else if (key === 'checkouts') {
    items = t3Checkouts(ctx).map((w) => {
      const files = dirtyFiles(w.path, [ctx.rec]).length;
      // the checkout's own branch holds its HEAD, so every other ref is named and that branch is left out
      const refs = git(w.path, ['for-each-ref', '--format=^%(refname)'], { allowFail: true });
      const others = refs.ok ? refs.out.split('\n').filter((x) => x && x !== (w.branch ? `^refs/heads/${w.branch}` : null)) : [];
      const r = refs.ok ? git(w.path, ['rev-list', '--count', '--stdin'], { input: ['HEAD', ...others].join('\n') + '\n', allowFail: true }) : { ok: false };
      const commits = r.ok ? Number(r.out) : 0;
      const held = [files && plural(files, 'changed file'), commits && plural(commits, 'commit')].filter(Boolean).join(' and ');
      return { label: w.path, branch: w.branch ?? null, changedFiles: files, commits, text: `${w.branch ? `branch ${w.branch}` : 'no branch'} · ${held ? `holds changes that exist nowhere else: ${held}` : 'holds no changes that exist nowhere else'}` };
    });
  } else if (key === 'findings') {
    items = findingRecords(b).map((f) => ({ label: f.where, text: `${f.kind}: ${cut(f.title, 100)}`, kind: f.kind, title: f.title }));
  } else if (key === 'prunings') {
    items = [...b.prunings.values()].filter((p) => b.pruningInForce(p)).map((p) => ({ label: `X${p.no}`, text: `${cut(p.what, 80)}, knocked on ${p.knocks.length}`, knocks: p.knocks.length }));
  } else if (key === 'rule_cost') {
    items = ruleCostLines(ruleCost(b, clockMs())).map((text) => ({ text }));
  } else if (key === 'words') {
    items = b.ownerSentences(b.since.n).sort((p, q) => q.n - p.n).map((g) => ({ words: g.words, what: g.what.join(', '), covered: [...g.covered], via: g.via, at: g.at, text: `"${cut(g.words ?? '', 80)}": ${g.what.join(', ')}${g.covered.size ? ` on ${[...g.covered].join(' ')}` : ''}` }));
  }
  const { cmd, ...indicator } = h[key];
  return { key, indicator, items };
}
