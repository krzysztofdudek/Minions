import fs from 'node:fs';
import path from 'node:path';
import { NEXT } from './store.mjs';
import { git, revParse } from './git.mjs';
import { runCommand, probesDir } from './runs.mjs';
import { probeFiles, recordedFiles, missingProbeFiles, probeMissingText, tamperedFile, namesMainCheckout, fileOutside, probeCwd, showsFault, unrunText, PROBE_TIMEOUT, recordingOnBoard, recordingText, RECORDING_WAY } from './probes.mjs';
import { worktreePath, removeWorktree } from './batches.mjs';
import { parseLabel } from './ids.mjs';
import { twinsOf, guardCards } from './state.mjs';
import { Refusal, ensureDir, short, cut } from './util.mjs';

export function twinFolder(batch) {
  return `B${batch.first}`;
}

export function replaceable(b, batch) {
  return b.standingProbes(batch.repo ?? null).filter((p) => !batch.cards.includes(p.card));
}

export function ownProbes(b, batch) {
  return b.cardsOf(batch.active).flatMap((c) => b.liveProbes(c));
}

// a probe of the batch's own cards that names a standing probe its twins replace reads that probe while it stands: it can pass only once the landing has retired it, so it runs on the landed tip and not before
export function afterLanding(root, b, batch) {
  const twins = twinsOf(batch);
  const labels = twins.map((t) => b.probes.get(t.probe)).filter((p) => p && !p.retired).map((p) => `P${p.no}`);
  if (!labels.length) return [];
  const replaced = new Set(twins.map((t) => t.probe));
  const out = [];
  for (const card of b.cardsOf(batch.active)) {
    for (const p of b.liveProbes(card)) {
      if (replaced.has(p.id) || out.some((x) => x.probe.id === p.id)) continue;
      const text = probeText(root, p);
      const names = labels.filter((l) => new RegExp(`(?<![\\w])${l}(?![\\w])`).test(text));
      if (names.length) out.push({ card, probe: p, names });
    }
  }
  return out;
}

function probeText(root, p) {
  const texts = [String(p.cmd)];
  for (const f of probeFiles(root, p.cmd)) {
    try {
      texts.push(fs.readFileSync(path.join(probesDir(root), ...f.path.split('/')), 'utf8'));
    } catch {}
  }
  return texts.join('\n');
}

export function twinEntries(ctx, batch, twins, cards, wt, refuse) {
  if (twins == null) return [];
  if (!Array.isArray(twins)) refuse('probe_twins is a list of entries');
  const b = ctx.board();
  const seen = new Set();
  return twins.map((x, i) => {
    const at = `probe twin entry ${i + 1}`;
    if (!x || typeof x !== 'object' || Array.isArray(x)) refuse(`${at} is not an object`);
    for (const key of ['replaces', 'cmd', 'at', 'why']) {
      if (typeof x[key] !== 'string' || !x[key].trim()) refuse(`${at}: ${key} is one string`);
    }
    const label = parseLabel(x.replaces);
    const p = label?.kind === 'probe' ? b.find('probe', label.no) : null;
    if (!p) refuse(`${at}: replaces names a probe that exists, as P<n>, got ${JSON.stringify(x.replaces)}`);
    const card = b.cards.get(p.card);
    const own = ownProbes(b, batch).includes(p);
    if (own && cards[p.card]?.state !== 'done') refuse(`${at}: P${p.no} guards card ${card.no}, which this report does not hand in as done: its probe is replaced only with its work`);
    if (!own && !replaceable(b, batch).includes(p)) refuse(`${at}: P${p.no} is not a standing probe of this repository${p.retired ? ' (it is retired)' : ''}: only a probe of a done card, or of a card of this batch, is replaced`);
    if (seen.has(p.id)) refuse(`${at}: P${p.no} is replaced twice`);
    seen.add(p.id);
    const files = x.files ?? [];
    if (!Array.isArray(files) || !files.every((f) => typeof f === 'string' && f.trim())) refuse(`${at}: files is a list of paths`);
    const sources = files.map((f) => path.resolve(wt, f.trim()));
    for (const f of sources) {
      let ok = false;
      try {
        ok = fs.statSync(f).isFile();
      } catch {}
      if (!ok) refuse(`${at}: ${f} is not a file`);
    }
    if (x.cmd.includes('{root}')) refuse(`${at}: its command names the board's folder through {root}, where its file is not recorded and can change unseen: name it as {probes}/${twinFolder(batch)}/<its file name>`);
    if (namesMainCheckout(ctx.root, x.cmd)) refuse(`${at}: its command names the board's folder by its full path, ${ctx.root}, where its file is not recorded and can change unseen: name it as {probes}/${twinFolder(batch)}/<its file name>`);
    const outside = fileOutside(ctx.root, x.cmd, [wt]);
    if (outside) refuse(`${at}: its command names ${outside} by its full path, outside the board's folder, where nothing records it: it can change unseen, and once its folder is emptied the twin fails at every run: give it under "files" and name it as {probes}/${twinFolder(batch)}/${path.basename(outside)}`);
    const writes = recordingOnBoard(ctx.root, x.cmd, wt);
    if (writes) refuse(`${at}: ${recordingText(ctx.root, writes)}; ${RECORDING_WAY}`);
    const names = sources.map((f) => path.basename(f));
    if (new Set(names).size !== names.length) refuse(`${at}: two of its files share the name ${names.find((n, k) => names.indexOf(n) !== k)}`);
    const repoDir = ctx.repoDir(batch.repo ?? null, { quiet: true });
    const commit = repoDir ? revParse(repoDir, x.at.trim()) : null;
    if (!commit) refuse(`${at}: ${x.at.trim()} is no commit${repoDir ? ` in ${repoDir}` : ''}`);
    return { probe: p, cmd: x.cmd.trim(), sources, at: commit, why: x.why.trim(), own: own ? p.card : undefined, repoDir };
  });
}

function twinRun(ctx, batch, twin, cwd, { where, expect }) {
  return runCommand(ctx, { check: 'probe', cmd: twin.cmd, repo: batch.repo ?? null, where, batch: batch.id, cwd: probeCwd(ctx, twin.cmd, cwd), timeout: PROBE_TIMEOUT, expect });
}

function unprovenRepair(b, batch) {
  const tags = b.config.get('twins.unproven') ?? [];
  if (!tags.length) return false;
  return batch.cards.some((id) => {
    const c = b.cards.get(id);
    return !!c && c.tags.some((t) => [t, ...b.tagAncestors(t)].some((x) => tags.includes(x)));
  });
}

function redHere(ctx, batch, t, b) {
  const at = `the twin of P${t.probe.no}`;
  const twt = worktreePath(ctx, t.repoDir, `${b.loop}-twin-B${batch.no}-P${t.probe.no}`);
  if (fs.existsSync(twt)) throw new Refusal(`${twt} exists already`, `do: remove ${twt}, then ${ctx.retry()}`);
  fs.mkdirSync(path.dirname(twt), { recursive: true });
  git(t.repoDir, ['worktree', 'add', '-q', '--detach', twt, t.at]);
  let red;
  try {
    red = twinRun(ctx, batch, t, twt, { where: 'other', expect: 'fail' });
  } finally {
    removeWorktree(ctx, t.repoDir, twt, null);
  }
  if (red.exit === 0) throw new Refusal(`${at} passes at ${short(t.at)} too (R${red.no}): it shows nothing there; nothing is recorded`, `do: give under "at" a commit before the fix P${t.probe.no} guards, where the twin fails, then ${ctx.retry()}`);
  if (!showsFault(red)) throw new Refusal(`${at} shows nothing at ${short(t.at)} (R${red.no}): ${unrunText(red)}; nothing is recorded`, `do: make the twin exit 1 at a commit before the fix P${t.probe.no} guards and another code when it cannot look, then ${ctx.retry()}`);
  return red;
}

export function proveTwins(ctx, batch, entries, wt) {
  const out = [];
  const b = ctx.board();
  const dir = path.join(probesDir(ctx.root), twinFolder(batch));
  const unproven = unprovenRepair(b, batch);
  for (const t of entries) {
    const at = `the twin of P${t.probe.no}`;
    if (t.sources.length) ensureDir(dir);
    for (const src of t.sources) {
      const dest = path.join(dir, path.basename(src));
      if (path.resolve(src) !== path.resolve(dest)) fs.copyFileSync(src, dest);
    }
    const missing = missingProbeFiles(ctx.root, t.cmd);
    if (missing.length) throw new Refusal(`${at}: ${probeMissingText(missing)}; nothing is recorded`, `do: give each file in "files" and name it in the command as {probes}/${twinFolder(batch)}/<its file name>, then ${ctx.retry()}`);
    const files = recordedFiles(ctx.root, t.cmd);
    const recorded = new Set(files.map((f) => f.path));
    for (const src of t.sources) {
      const n = path.basename(src);
      if (!recorded.has(`${twinFolder(batch)}/${n}`)) throw new Refusal(`${at}: its file ${n} is not reached by its command; nothing is recorded`, `do: import it from the script the command runs, or drop it from "files", then ${ctx.retry()}`);
    }
    const red = unproven ? null : redHere(ctx, batch, t, b);
    const green = unproven ? null : twinRun(ctx, batch, t, wt, { where: 'batch', expect: 'pass' });
    if (green && green.exit !== 0) throw new Refusal(`${at} fails on your tip (R${green.no}); nothing is recorded`, `do: fix the twin or the work, then ${ctx.retry()}`);
    out.push({ probe: t.probe.id, cmd: t.cmd, files, at: t.at, why: t.why, red: red?.id ?? null, green: green?.id ?? null, own: t.own, ...(unproven ? { unproven: true } : {}) });
  }
  return out;
}

// a later report keeps the replacements an earlier one named, for each probe it does not name again or withdraw: one that names none of them must not drop the probe the landing retires
export function keptTwins(twins, previous, cards, b, withdrawn = new Set()) {
  const named = new Set(twins.map((t) => t.probe));
  const kept = previous.filter((t) => !named.has(t.probe) && !withdrawn.has(t.probe) && (!t.own || cards[t.own]?.state === 'done') && !b.probes.get(t.probe)?.retired);
  return [...twins, ...kept];
}

// a report takes back a replacement an earlier report of the batch named: its probe stays as it was, and the landing does not retire it
export function withdrawnTwins(ctx, batch, withdraw, named, refuse) {
  const out = new Set();
  if (withdraw == null) return out;
  if (!Array.isArray(withdraw)) refuse('withdraw_twins is a list of probes, as P<n>');
  const b = ctx.board();
  const held = twinsOf(batch);
  const holds = held.map((t) => b.probes.get(t.probe)).filter(Boolean).map((p) => `P${p.no}`);
  withdraw.forEach((x, i) => {
    const at = `withdraw_twins entry ${i + 1}`;
    const label = typeof x === 'string' ? parseLabel(x) : null;
    const p = label?.kind === 'probe' ? b.find('probe', label.no) : null;
    if (!p) refuse(`${at} names a probe, as P<n>, got ${JSON.stringify(x)}`);
    if (out.has(p.id)) refuse(`${at}: P${p.no} is withdrawn twice`);
    if (!held.some((t) => t.probe === p.id)) refuse(`${at}: B${batch.no} holds no twin of P${p.no} to withdraw${holds.length ? `; it holds ${holds.join(', ')}` : ''}`);
    if (named.some((t) => t.probe.id === p.id)) refuse(`${at}: P${p.no} is replaced under "probe_twins" in this report too: a report either replaces a probe's twin or withdraws it`);
    out.add(p.id);
  });
  return out;
}

export function twinKey(batch, twin) {
  return `${batch.id} ${twin.probe}`;
}

export function runTwin(ctx, batch, twin, cwd, where, of = { batch: batch.id }) {
  const t = tamperedFile(ctx.root, { id: `twin-${batch.id}`, files: twin.files });
  const common = { check: 'probe', cmd: twin.cmd, repo: batch.repo ?? null, where, ...of, expect: 'pass' };
  if (t) {
    const [ev] = ctx.append([{ do: 'run', no: NEXT, ...common, commit: null, dirty: false, state: 'done', exit: null, secs: 0, tail: `${t} changed since the report`, tampered: t }]);
    return ev;
  }
  return runCommand(ctx, { ...common, cwd: probeCwd(ctx, twin.cmd, cwd), timeout: PROBE_TIMEOUT, probes: probesDir(ctx.root) });
}

function freshCards(have, p) {
  const fresh = guardCards(p).filter((c) => !have.has(c));
  for (const c of fresh) have.add(c);
  return fresh;
}

function foldSame(ctx, batch, keep, have, dupes) {
  const lines = [];
  for (const d of dupes) {
    const more = freshCards(have, d);
    if (more.length) ctx.append([{ do: 'probe.attach', probe: keep.id, cards: more, replaces: d.id, batch: batch.id, by: batch.worker }]);
    ctx.append([{ do: 'probe.retire', probe: d.id, why: `folded into P${keep.no} in B${batch.no}: the same command guards its cards`, twin: keep.id, by: batch.worker }]);
    lines.push(`P${d.no} retired: P${keep.no}, with the same command, guards its cards now`);
  }
  return lines;
}

// the standing probes of one command are one probe on the whole board: the oldest keeps the cards of the others, and each other is retired with it as its twin
function foldStanding(ctx, batch) {
  const b = ctx.board();
  const groups = new Map();
  for (const p of b.standingProbes(undefined)) {
    // a requirement's own test stands for its criterion only as a probe of its own
    if (Number.isInteger(p.criterion)) continue;
    // a probe that runs alone is folded only with one that runs alone too
    const key = JSON.stringify([b.cards.get(p.card)?.repo ?? null, p.cmd, !!p.exclusive]);
    groups.set(key, [...(groups.get(key) ?? []), p]);
  }
  const lines = [];
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const [keep, ...dupes] = group.sort((x, y) => x.no - y.no);
    lines.push(...foldSame(ctx, batch, keep, new Set(guardCards(keep)), dupes));
  }
  return lines;
}

export function settleTwins(ctx, batch, commit, runs, twins = twinsOf(batch)) {
  const lines = [];
  for (const t of twins) {
    const b = ctx.board();
    const old = b.probes.get(t.probe);
    if (!old) continue;
    if (old.retired?.twin) {
      lines.push(`P${old.no} was retired already, for its twin ${b.label(old.retired.twin)}: no twin is added`);
      continue;
    }
    const green = runs?.get(twinKey(batch, t)) ?? b.lastRun((r) => (r.batch === batch.id || !!r.group?.includes(batch.id)) && r.check === 'probe' && !r.probe && r.cmd === t.cmd && r.state === 'done' && r.exit === 0 && !r.tampered && (commit == null || r.commit === commit));
    // a requirement's test stands for its criterion only as a probe of its own: folded into or joined to a probe that stands for something else, it loses the criterion
    const criterion = Number.isInteger(old.criterion) ? old.criterion : null;
    const same = b.standingProbes(batch.repo ?? null).filter((p) => p.cmd === t.cmd && p.id !== old.id).sort((x, y) => x.no - y.no);
    if (same.length && criterion == null) {
      const [keep, ...dupes] = same;
      const have = new Set(guardCards(keep));
      const cards = freshCards(have, old);
      if (cards.length) ctx.append([{ do: 'probe.attach', probe: keep.id, cards, replaces: old.id, batch: batch.id, by: batch.worker, green: green?.id ?? undefined }]);
      if (!old.retired) ctx.append([{ do: 'probe.retire', probe: old.id, why: cut(`replaced by its twin P${keep.no} in B${batch.no}: ${t.why}`, 600), twin: keep.id, by: batch.worker }]);
      lines.push(`P${old.no} ${old.retired ? 'was retired already' : 'retired'}: its twin P${keep.no} guards card ${b.cards.get(old.card)?.no} now${t.unproven ? ' (red-before not proven)' : ''}`);
      lines.push(...foldSame(ctx, batch, keep, have, dupes.filter((d) => !Number.isInteger(d.criterion))));
      continue;
    }
    const [p] = ctx.append([{ do: 'probe.add', no: NEXT, card: old.card, cmd: t.cmd, files: t.files, run: t.red, at: t.at, green: green?.id ?? undefined, replaces: old.id, batch: batch.id, by: batch.worker, ...(criterion != null ? { criterion } : {}), ...(t.unproven ? { unproven: true } : {}) }]);
    const carried = guardCards(old).slice(1);
    if (carried.length) ctx.append([{ do: 'probe.attach', probe: p.id, cards: carried, replaces: old.id, batch: batch.id, by: batch.worker }]);
    if (!old.retired) ctx.append([{ do: 'probe.retire', probe: old.id, why: cut(`replaced by its twin P${p.no} in B${batch.no}: ${t.why}`, 600), twin: p.id, by: batch.worker }]);
    lines.push(`P${old.no} ${old.retired ? 'was retired already' : 'retired'}: its twin P${p.no} guards card ${b.cards.get(old.card)?.no} now${t.unproven ? ' (red-before not proven)' : ''}`);
    if (criterion != null) lines.push(...foldSame(ctx, batch, p, new Set([p.card, ...carried]), same.filter((d) => !Number.isInteger(d.criterion))));
  }
  lines.push(...foldStanding(ctx, batch));
  return lines;
}

export function twinLines(b, batches, tag = () => '') {
  return batches.flatMap((x) => twinsOf(x).map((t) => {
    const old = b.probes.get(t.probe);
    const card = old ? b.cards.get(old.card) : null;
    const red = b.runs.get(t.red);
    const seen = t.unproven ? `red-before and green not run here: nothing ran at ${short(t.at)}, because a tag of its card is listed in twins.unproven; GitHub's test run is the only green; judge the twin by reading it` : `red at ${short(t.at)}${red ? ` (R${red.no})` : ''}, green on the tip`;
    if (t.own) return `- P${old?.no} of card ${card?.no}, a card of B${x.no} itself: was \`${old?.cmd}\`; now \`${t.cmd}\`: ${seen}; why: ${cut(t.why, 600)}${tag(t)}`;
    return `- P${old?.no} (card ${card?.no}: ${cut(card?.title ?? '', 60)}) \`${cut(old?.cmd ?? '', 120)}\` retired for its twin \`${cut(t.cmd, 120)}\` (B${x.no}): ${seen}; why: ${cut(t.why, 200)}${tag(t)}`;
  }));
}

// after a report: the twins the batch holds, those this report names and those an earlier one named that it keeps, then the ones it withdraws
export function reportTwinLines(b, batch, named, withdrawn) {
  const out = [];
  const held = batch.active.length ? twinLines(b, [batch], (t) => (named.has(t.probe) ? '' : ' (kept from an earlier report)')) : [];
  if (held.length) out.push(`Probe twins B${batch.no} holds (${held.length}):`, ...held);
  for (const id of withdrawn) {
    const p = b.probes.get(id);
    if (p) out.push(`P${p.no} withdrawn: its twin is not kept, and P${p.no} stays as it was`);
  }
  return out;
}
