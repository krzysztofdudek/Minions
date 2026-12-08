import fs from 'node:fs';
import path from 'node:path';
import { NEXT } from './store.mjs';
import { splitId } from './ids.mjs';
import { runCommand, runTogether, probesDir } from './runs.mjs';
import { topLevel, commonDir } from './git.mjs';
import { Refusal, sha256File, samePath, insidePath } from './util.mjs';
import { probeRoot, holdsFile } from './carried.mjs';

export const PROBE_TIMEOUT = 300;

// exit 1 is the probe's word that the fault is there; any other failure (a setup that broke, a missing option, a crash it caught, a timeout) says it could not look
export const FAULT_EXIT = 1;

export function showsFault(run) {
  return run?.state === 'done' && run.exit === FAULT_EXIT && !run.tampered;
}

export function unrunText(run) {
  if (run.tampered) return `a file of it changed (${run.tampered})`;
  return `it exits ${run.exit}, not 1: a probe exits 1 to show its fault, and any other failure says it could not run`;
}

export function reviewProbeFolder(review) {
  return `V${review.first}-${splitId(review.id)[0]}`;
}

const SCRIPT = /\.(mjs|cjs|js|ts|mts|cts)$/i;
const RELATIVE = /(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*)(["'])(\.\.?\/[^"'\n]+)\1/g;

function helpersOf(file) {
  if (!SCRIPT.test(file)) return [];
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch {
    return [];
  }
  const out = [];
  for (const m of text.matchAll(RELATIVE)) out.push(path.resolve(path.dirname(file), m[2].split('?')[0]));
  return out;
}

export function probeFiles(root, cmd, probes = probesDir(root)) {
  const dir = probes;
  const out = [];
  const seen = new Set();
  const take = (file) => {
    const rel = path.relative(dir, file).split(path.sep).join('/');
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel) || seen.has(rel)) return;
    seen.add(rel);
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return;
    out.push({ path: rel, sha256: sha256File(file) });
    helpersOf(file).forEach(take);
  };
  const re = /\{probes\}[\/\\]([^\s"']+)/g;
  let m;
  while ((m = re.exec(String(cmd)))) take(path.join(dir, ...m[1].split('\\').join('/').split('/')));
  return out;
}

export function unrecordedHelpers(root, probes, writer) {
  const out = [];
  for (const p of probes) {
    const files = p.files ?? [];
    if (p.retired || !files.length || splitId(p.id)[0] !== writer) continue;
    if (!files.every((f) => holdsFile(path.join(probesDir(root), ...f.path.split('/')), f.sha256))) continue;
    const known = new Set(files.map((f) => f.path));
    const more = probeFiles(root, p.cmd).filter((f) => !known.has(f.path));
    if (more.length) out.push({ probe: p, files: more });
  }
  return out;
}

export function missingProbeFiles(root, cmd) {
  const out = [];
  const re = /\{probes\}[\/\\]([^\s"']+)/g;
  let m;
  while ((m = re.exec(String(cmd)))) {
    const rel = m[1].split('\\').join('/');
    const file = path.join(probesDir(root), ...rel.split('/'));
    let ok = false;
    try {
      ok = fs.statSync(file).isFile();
    } catch {}
    if (!ok && !out.includes(rel)) out.push(rel);
  }
  return out;
}

export function probeMissingText(missing) {
  return `the probe names ${missing.map((f) => `{probes}/${f}`).join(', ')}, which ${missing.length > 1 ? 'do' : 'does'} not exist: a probe file must exist when the probe is registered`;
}

// {root} is the board's folder. Where a command starts a path with it ({root}/skills/…), that names the same folder as the path does; as a bare argument a probe reads the record through it and names no checkout, so it stays as written
function plainCommand(root, cmd) {
  return String(cmd).replace(/\{root\}(?=[\\/])/g, () => root).split('{probes}').join('').split('\\').join('/');
}

function realOf(dir) {
  try {
    return fs.realpathSync(dir);
  } catch {
    return dir;
  }
}

export function namesMainCheckout(root, cmd) {
  const text = plainCommand(root, cmd);
  return [root, realOf(root)].some((dir) => namesFolder(text, dir));
}

export function namesProbeFolder(root, cmd) {
  const text = plainCommand(root, cmd);
  const dir = probesDir(root);
  return [dir, realOf(dir), path.relative(root, dir).split(path.sep).join('/')].some((d) => namesFolder(text, d));
}

export function probeFolderText(root) {
  return `the probe names a file of the board's folder, ${probesDir(root)}, by a path: nothing records that file, so it can change unseen`;
}

export function probeFolderRefusal(root) {
  return new Refusal(probeFolderText(root), `do: name it in the command as {probes}/<its path there>, then register the probe again`);
}

function namesFolder(text, dir) {
  const here = String(dir).split('\\').join('/').replace(/\/+$/, '');
  if (!here) return false;
  for (let at = text.indexOf(here); at !== -1; at = text.indexOf(here, at + 1)) {
    const before = text.charAt(at - 1);
    const after = text.charAt(at + here.length);
    if (!/[A-Za-z0-9_.-]/.test(before) && !/[A-Za-z0-9_.-]/.test(after)) return true;
  }
  return false;
}

const FULL_PATH = /(?:^|[\s"'=:(<>|;&`])((?:\/|[A-Za-z]:[\\/])[^\s"'`;|&<>()]+)/g;

function toolFolders() {
  return String(process.env.PATH ?? '').split(path.delimiter).filter((d) => path.isAbsolute(d));
}

export function fileOutside(root, cmd, inside = []) {
  const kept = [root, ...inside.filter(Boolean)];
  const tools = toolFolders();
  for (const m of String(cmd).matchAll(FULL_PATH)) {
    const file = m[1];
    let ok = false;
    try {
      ok = fs.statSync(file).isFile();
    } catch {}
    if (!ok) continue;
    if (kept.some((dir) => insidePath(file, dir))) continue;
    if (tools.some((dir) => samePath(path.dirname(file), dir))) continue;
    return file;
  }
  return null;
}

export function fileOutsideText(file) {
  return `the probe names ${file} by its full path, outside the board's folder: nothing records that file, so it can change unseen, and once its folder is emptied the probe fails at every run`;
}

export function fileOutsideRefusal(root, file) {
  return new Refusal(fileOutsideText(file), `do: write it under ${probesDir(root)} and name it in the command as {probes}/<its path there>, then register the probe again`);
}

export const MAIN_CHECKOUT_WAY ='write the command against {dir}, the checkout the probe runs in';

export function mainCheckoutText(root) {
  return `the probe names the main checkout, ${root}: it tests that checkout, which gets the change only when the batch lands, so the probe cannot pass before then`;
}

export function mainCheckoutRefusal(root) {
  return new Refusal(mainCheckoutText(root), `do: ${MAIN_CHECKOUT_WAY}, instead of ${root}: node {dir}/<the file>`);
}

export function tamperedFile(root, probe) {
  const dir = probeRoot(root, probe);
  for (const f of probe.files ?? []) {
    const file = path.join(dir, ...f.path.split('/'));
    if (!fs.existsSync(file)) return f.path;
    if (sha256File(file) !== f.sha256) return f.path;
  }
  return null;
}

// The board's folder is not in git, so no batch or target checkout has it: a command that names a file there by a path from its own folder can run only from the board root.
const BOARD_FOLDER_PATH = /(?:^|[\s"'])(?:\.\/)?\.minions[\\/]/;

export function runsFromBoardRoot(cmd) {
  return BOARD_FOLDER_PATH.test(String(cmd));
}

export function probeCwd(ctx, cmd, dir) {
  return runsFromBoardRoot(cmd) ? ctx.root : dir;
}

// A probe runs the project's code, so from a checkout with a dev container it runs in that container (containerCommand). It stays on this machine when it is already in a container, when its command names the board's folder, the board root or Docker, when a file it reads names the board's environment, the board's folder or Docker, or when its checkout has no dev container.
const NEEDS_HERE = /MINIONS_ROOT|\.minions[\\/]|\bdocker\b/;

function readsHere(file) {
  try {
    return NEEDS_HERE.test(fs.readFileSync(file, 'utf8'));
  } catch {
    return false;
  }
}

export function probeBox(root, cmd, dir, probes = probesDir(root), { inside = fs.existsSync('/.dockerenv') } = {}) {
  if (inside || !dir || runsFromBoardRoot(cmd) || /\{root\}|\bdocker\b/.test(String(cmd))) return null;
  const top = topLevel(dir);
  if (!top || !fs.existsSync(path.join(top, '.devcontainer', 'devcontainer.json'))) return null;
  const files = probeFiles(root, cmd, probes);
  if (files.some((f) => readsHere(path.join(probes, ...f.path.split('/'))))) return null;
  return { top, probes, files: files.map((f) => f.path), seconds: PROBE_TIMEOUT };
}

export function runProbe(ctx, probe, cwd, { expect = 'pass', where, batch, group, review } = {}) {
  const t = tamperedFile(ctx.root, probe);
  const card = ctx.board().cards.get(probe.card);
  const common = { check: 'probe', cmd: probe.cmd, repo: card?.repo ?? null, where: where ?? 'other', batch, group, review, probe: probe.id, expect };
  if (t) {
    const [ev] = ctx.append([{ do: 'run', no: NEXT, ...common, commit: null, dirty: false, state: 'done', exit: null, secs: 0, tail: `${t} changed since the probe was registered`, tampered: t }]);
    return ev;
  }
  return runCommand(ctx, { ...common, cwd: probeCwd(ctx, probe.cmd, cwd), timeout: PROBE_TIMEOUT, probes: probeRoot(ctx.root, probe), inBox: probeBox(ctx.root, probe.cmd, cwd, probeRoot(ctx.root, probe)) });
}

const red = (r) => r.exit !== 0 || !!r.tampered;

// Runs probes that should pass, several at once up to land.parallel, and records them as one after another would: in the order given, ending with the first red.
export function runProbes(ctx, probes, cwd, opts = {}) {
  const limit = ctx.board().config.get('land.parallel');
  const out = [];
  let i = 0;
  while (i < probes.length) {
    let j = i;
    while (j < probes.length && !tamperedFile(ctx.root, probes[j])) j++;
    const runs = limit > 1 && j - i > 1 ? togetherProbes(ctx, probes.slice(i, j), cwd, opts, limit) : [runProbe(ctx, probes[i], cwd, opts)];
    out.push(...runs);
    if (red(runs.at(-1))) return out;
    i += runs.length;
  }
  return out;
}

function togetherProbes(ctx, probes, cwd, { where, batch, group, review } = {}, limit) {
  const b = ctx.board();
  const jobs = probes.map((p) => ({
    alone: !!p.exclusive,
    o: { check: 'probe', cmd: p.cmd, repo: b.cards.get(p.card)?.repo ?? null, where: where ?? 'other', batch, group, review, probe: p.id, expect: 'pass', cwd: probeCwd(ctx, p.cmd, cwd), timeout: PROBE_TIMEOUT, probes: probeRoot(ctx.root, p), inBox: probeBox(ctx.root, p.cmd, cwd, probeRoot(ctx.root, p)) },
  }));
  return runTogether(ctx, jobs, limit);
}

export function probeCheckout(ctx, card) {
  const top = topLevel(ctx.cwd);
  let repoDir = null;
  try {
    repoDir = ctx.repoDir(card.repo, { quiet: true });
  } catch {}
  if (top && repoDir && samePath(commonDir(top), commonDir(repoDir))) return top;
  if (repoDir) {
    try {
      return ctx.targetCheckout(card.repo);
    } catch {
      return repoDir;
    }
  }
  return ctx.root;
}

export function runWaitingProbes(ctx, wanted = () => true) {
  const b = ctx.board();
  const waiting = [];
  for (const card of b.cards.values()) {
    if (!wanted(card) || card.landed?.result || b.column(card) !== 'checking') continue;
    for (const x of b.cardStatus(card).items) if (x.type === 'probe' && !x.ok) waiting.push({ card, probe: x.probe });
  }
  const ran = [];
  for (const { card, probe } of waiting) {
    let dir;
    try {
      dir = ctx.targetCheckout(card.repo ?? null);
    } catch {
      continue;
    }
    const run = runProbe(ctx, probe, dir, { expect: 'pass', where: 'target' });
    ran.push({ card, probe, run });
  }
  return ran.map(({ card, probe, run }) => {
    const nb = ctx.board();
    const green = run.exit === 0 && !run.tampered;
    return `P${probe.no} of card ${card.no} on ${nb.branchOf(card.repo ?? null)}: ${green ? 'green' : 'RED'} (R${run.no}) · card ${card.no} is in ${nb.column(nb.cards.get(card.id))}`;
  });
}

export function registerProbe(ctx, card, cmd, { cwd, where, batch, review, by, filed, at } = {}) {
  const b = ctx.board();
  const who = by ?? ctx.who.by;
  if (b.inOpenBatch(card)) {
    const ob = b.batchOf(card);
    if (ob.workers.includes(who) || ob.worker === who) {
      throw new Refusal(`you carry ${b.label(ob)}: someone other than the worker writes the probe of card ${card.no}`, `do: say what the probe should show in your report, as a proof line or as a card in "found"`);
    }
  }
  if (card.landed?.result) throw new Refusal(`card ${card.no}'s result was ${card.landed.result === 'show' ? 'shown' : 'recorded'}, not merged: no run could ever count for a probe added now`, `do: file a card for what the probe should show, with the probe`);
  const missing = missingProbeFiles(ctx.root, cmd);
  if (missing.length) throw new Refusal(probeMissingText(missing), `do: write ${missing.map((f) => path.join(probesDir(ctx.root), ...f.split('/'))).join(', ')} first, then register the probe again`);
  if (namesProbeFolder(ctx.root, cmd)) throw probeFolderRefusal(ctx.root);
  if (!card.landed && namesMainCheckout(ctx.root, cmd)) throw mainCheckoutRefusal(ctx.root);
  const dir = cwd ?? probeCheckout(ctx, card);
  const outside = fileOutside(ctx.root, cmd, [dir]);
  if (outside) throw fileOutsideRefusal(ctx.root, outside);
  const files = probeFiles(ctx.root, cmd);
  const run = runCommand(ctx, { check: 'probe', cmd, repo: card.repo ?? null, where: where ?? 'other', batch, review, cwd: probeCwd(ctx, cmd, dir), timeout: PROBE_TIMEOUT, expect: 'fail', inBox: probeBox(ctx.root, cmd, dir) });
  if (run.exit === 0) return { passes: true, run };
  if (!showsFault(run)) return { unrun: true, run };
  const [p] = ctx.append([{ do: 'probe.add', no: NEXT, card: card.id, cmd, files, run: run.id, at: at ?? undefined, review: review ?? undefined, filed: filed || undefined, ...(by ? { by } : {}) }]);
  return { probe: p, run };
}
