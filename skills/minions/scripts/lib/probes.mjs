import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NEXT, localDir } from './store.mjs';
import { splitId } from './ids.mjs';
import { runCommand, runTogether, probesDir, probeBox, probeContainer, probeNotRun, containerNote, CONTAINER_WAITS } from './runs.mjs';
import { topLevel, commonDir } from './git.mjs';
import { Refusal, sha256File, samePath, insidePath, ensureDir, cut, waitForCalm } from './util.mjs';
import { probeRoot, holdsFile } from './carried.mjs';
import { openRepairs } from './state.mjs';
import { doubtWaiting } from './flags.mjs';
import { COMMANDS, isRead } from './commands.mjs';
import { findCommand, parseArgs } from './args.mjs';
import { locateRoot } from './root.mjs';

export const PROBE_TIMEOUT = 300;

// exit 1 is the probe's word that the fault is there; any other failure (a setup that broke, a missing option, a crash it caught, an error it did not catch, a timeout) says it could not look
export const FAULT_EXIT = 1;

export function showsFault(run) {
  return run?.state === 'done' && run.exit === FAULT_EXIT && !run.tampered && !run.uncaught;
}

// a probe that should pass and could not look: it ended with neither 0 nor its fault's exit 1, or on an error it did not catch; a changed file of it is a protection matter and stays red
export function cannotLook(run) {
  return run?.state === 'done' && !run.tampered && run.exit !== 0 && (run.exit !== FAULT_EXIT || !!run.uncaught);
}

export function unrunText(run) {
  if (probeNotRun(run)) return containerNote(run);
  if (run.tampered) return `a file of it changed (${run.tampered})`;
  if (run.uncaught) return 'it stops on an error it does not catch: only a probe\'s own exit 1 shows its fault, and an error it does not catch says it could not run';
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

export function probeFiles(root, cmd) {
  const dir = probesDir(root);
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
  const text = String(cmd).replace(/\{root\}(?=[\\/])/g, () => root).split('{probes}').join('').split('\\').join('/');
  return text.split(/(\s+)/).map((t) => (t.includes('/') ? path.posix.normalize(t) : t)).join('');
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

// The record holds the checksum of each probe file, not its text: the text it was recorded with is kept under that checksum, so a repair in place can be shown against it.
function probeText(root, sha) {
  return localDir(root, 'probe-texts', sha);
}

function keepText(root, file, sha) {
  if (!holdsFile(file, sha)) return;
  const kept = probeText(root, sha);
  if (holdsFile(kept, sha)) return;
  ensureDir(path.dirname(kept));
  fs.copyFileSync(file, kept);
}

export function recordedFiles(root, cmd) {
  const files = probeFiles(root, cmd);
  for (const f of files) keepText(root, path.join(probesDir(root), ...f.path.split('/')), f.sha256);
  return files;
}

// A standing probe whose file no longer holds the text it was recorded with was repaired in place. The new text is kept beside the recorded one, and the first batch to see the change records it, so that batch's review shows the difference.
export function noteRepairs(ctx, probe, batch = null) {
  const p = ctx.board().probes.get(probe.id);
  if (!p || p.retired) return [];
  const dir = probesDir(ctx.root);
  const changed = [];
  for (const f of p.files ?? []) {
    const file = path.join(dir, ...f.path.split('/'));
    const now = holdsFile(file, null) ? sha256File(file) : null;
    if (now === f.sha256) continue;
    const seen = (p.repairs ?? []).filter((r) => r.files.some((x) => x.path === f.path && x.after === now));
    if (seen.some((r) => r.batch) || (!batch && seen.length)) continue;
    changed.push({ path: f.path, before: f.sha256, after: now });
  }
  if (!changed.length) return [];
  for (const x of changed) if (x.after) keepText(ctx.root, path.join(dir, ...x.path.split('/')), x.after);
  return ctx.append([{ do: 'probe.repair', probe: p.id, files: changed, batch: batch ?? undefined }]);
}

function textOf(root, sha) {
  if (!sha) return 'nothing (the file is gone)';
  try {
    return `"${cut(fs.readFileSync(probeText(root, sha), 'utf8').replace(/\s+/g, ' ').trim(), 300)}"`;
  } catch {
    return 'text not kept';
  }
}

export function repairLines(ctx, b, batches) {
  const mine = new Set(batches.filter(Boolean).map((x) => x.id));
  const text = (sha) => textOf(ctx.root, sha);
  return [...b.probes.values()].flatMap((p) => (p.repairs ?? []).filter((r) => mine.has(r.batch)).flatMap((r) => r.files.map((f) => `- P${p.no} (card ${b.cards.get(p.card)?.no}) \`${cut(p.cmd, 120)}\`, file ${f.path}, changed in place and seen by ${b.label(r.batch)}: recorded ${text(f.before)}; now ${text(f.after)}`)));
}

function repairFlag(ctx, p, open) {
  const b = ctx.board();
  return {
    ref: p.id,
    items: open.map((x) => `changed in place by ${x.batch ? b.label(x.batch) : 'a run outside any batch'}, file ${x.path}: recorded ${textOf(ctx.root, x.before)}; now ${textOf(ctx.root, x.after)}`),
    repairs: open.map((x) => ({ path: x.path, after: x.after })),
  };
}

function judgeableRepairFlags(ctx, b, p, open) {
  if (!open.length || doubtWaiting(b, p.id)) return [];
  const flag = repairFlag(ctx, p, open);
  return b.flagAnswered(p.id, flag.items) ? [] : [flag];
}

export function batchRepairFlags(ctx, batch) {
  const b = ctx.board();
  return [...b.probes.values()].flatMap((p) => {
    if (p.retired) return [];
    return judgeableRepairFlags(ctx, b, p, openRepairs(p).filter((x) => x.batch === batch.id));
  });
}

export function doubtedRepairProbe(b, q) {
  for (const lead of b.leads.values()) {
    if (lead.situation !== 'doubt' || b.doubtQuestion(lead)?.id !== q.id) continue;
    const j = b.reviews.get(lead.ref)?.verdict?.flags?.[lead.entry - 1];
    const p = j?.ref ? b.probes.get(j.ref) : null;
    if (p && !p.retired && openRepairs(p).length) return p;
  }
  return null;
}

export function debtRepairFlags(ctx, repo, area) {
  const b = ctx.board();
  return [...b.probes.values()].flatMap((p) => {
    const card = b.cards.get(p.card);
    if (p.retired || (card?.repo ?? null) !== (repo ?? null) || (area != null && card?.area !== area)) return [];
    return judgeableRepairFlags(ctx, b, p, openRepairs(p).filter((x) => x.batch == null || b.batches.get(x.batch)?.state === 'landed'));
  });
}

// The board's folder is not in git, so no batch or target checkout has it: a command that names a file there by a path from its own folder can run only from the board root.
const BOARD_FOLDER_PATH = /(?:^|[\s"'])(?:\.\/)?\.minions[\\/]/;

export function runsFromBoardRoot(cmd) {
  return BOARD_FOLDER_PATH.test(String(cmd));
}

export function probeCwd(ctx, cmd, dir) {
  return runsFromBoardRoot(cmd) ? ctx.root : dir;
}

export function runProbe(ctx, probe, cwd, { expect = 'pass', where, batch, group, review } = {}) {
  noteRepairs(ctx, probe, batch);
  const t = tamperedFile(ctx.root, probe);
  const card = ctx.board().cards.get(probe.card);
  const common = { check: 'probe', cmd: probe.cmd, repo: card?.repo ?? null, where: where ?? 'other', batch, group, review, probe: probe.id, expect };
  if (t) {
    const [ev] = ctx.append([{ do: 'run', no: NEXT, ...common, commit: null, dirty: false, state: 'done', exit: null, secs: 0, tail: `${t} changed since the probe was registered`, tampered: t }]);
    return ev;
  }
  return runCommand(ctx, { ...common, cwd: probeCwd(ctx, probe.cmd, cwd), timeout: PROBE_TIMEOUT, probes: probeRoot(ctx.root, probe) });
}

const red = (r) => r.exit !== 0 || !!r.tampered;

// Runs probes that should pass, several at once up to land.parallel (or the limit given), and records them as one after another would: in the order given, ending with the first red.
export function runProbes(ctx, probes, cwd, opts = {}) {
  for (const p of probes) noteRepairs(ctx, p, opts.batch);
  const limit = opts.limit ?? ctx.board().config.get('land.parallel');
  const out = [];
  // a sweep the engine stops ends once the probes it runs have ended
  const halted = () => !!opts.sweep && !!ctx.halt?.stopped();
  let i = 0;
  while (i < probes.length && !halted()) {
    let j = i;
    while (j < probes.length && !tamperedFile(ctx.root, probes[j])) j++;
    if (opts.sweep) {
      waitForCalm((text) => {
        ctx.beforeWait?.();
        process.stderr.write(text + '\n');
      }, halted);
    }
    if (halted()) break;
    const runs = limit > 1 && j - i > 1 ? togetherProbes(ctx, probes.slice(i, j), cwd, opts, limit) : [runProbe(ctx, probes[i], cwd, opts)];
    out.push(...runs);
    if (red(runs.at(-1))) return out;
    i += runs.length;
  }
  return out;
}

function togetherProbes(ctx, probes, cwd, { where, batch, group, review, sweep } = {}, limit) {
  return runTogether(ctx, probeJobs(ctx, probes, cwd, { where, batch, group, review }), limit, { calm: !!sweep, halt: sweep ? ctx.halt : null });
}

// the board is read in a call of its own, so no frame holds it while the probes run
function probeJobs(ctx, probes, cwd, { where, batch, group, review }) {
  const b = ctx.board();
  return probes.map((p) => ({
    alone: !!p.exclusive,
    o: { check: 'probe', cmd: p.cmd, repo: b.cards.get(p.card)?.repo ?? null, where: where ?? 'other', batch, group, review, probe: p.id, expect: 'pass', cwd: probeCwd(ctx, p.cmd, cwd), timeout: PROBE_TIMEOUT, probes: probeRoot(ctx.root, p) },
  }));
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

export function runsInContainer(root, cmd, dir, container = true) {
  if (process.platform === 'win32') return false;
  return !!probeBox(root, runsFromBoardRoot(cmd) ? root : dir, probesDir(root), { container });
}

// a twin or an unproven probe does not wait for a first run: its red-before is judged by its batch, or by reading it
export function pendingProbes(b, card) {
  return b.liveProbes(card).filter((p) => p.card === card.id && p.run == null && !p.unproven && !p.replaces && !b.runsOfProbe(p.id).some(showsFault));
}

function waitingProbes(b, wanted, { oneEach = false } = {}) {
  const waiting = [];
  for (const card of b.cards.values()) {
    if (!wanted(card) || card.landed?.result) continue;
    if (card.kind === 'requirement') {
      for (const probe of waitingTests(b, card)) waiting.push({ card, probe });
      continue;
    }
    if (b.column(card) !== 'checking') continue;
    const pending = b.cardStatus(card).items.filter((x) => x.type === 'probe' && !x.ok);
    for (const x of oneEach ? pending.slice(0, 1) : pending) waiting.push({ card, probe: x.probe });
  }
  return waiting;
}

// an agreed requirement whose cards are all done and whose cutting is finished waits only on its own proof: its tests run where a card's waiting probes do
function waitingTests(b, card) {
  if (b.column(card) !== 'agreed') return [];
  const r = b.requirementState(card);
  if (r.changed || !r.cutFinished || r.done.length !== r.cut.length || r.earlier.length) return [];
  return r.own.items.filter((x) => !x.ok && x.tests?.length).flatMap((x) => x.runs.filter((y) => !y.run).map((y) => y.probe));
}

// a requirement's test is a probe that runs only the test(s) standing for one of its [run] criteria; the whole suite, a configured check, stands for none of them
export function registerTest(ctx, card, cmd, index) {
  const b = ctx.board();
  const check = b.config.checks().find((c) => String(c.cmd).trim() === String(cmd).trim());
  if (check) throw new Refusal(`the command is the check ${check.name}, which runs the whole suite: a requirement's [run] criterion is proven only by its own test, a command that runs just the test file or the filtered test name standing for it; nothing is recorded`, `do: ${ctx.m} probe ${card.no} "<a command that runs only the test of [run] ${index + 1}>" --criterion ${index + 1}`);
  const missing = missingProbeFiles(ctx.root, cmd);
  if (missing.length) throw new Refusal(probeMissingText(missing), `do: write ${missing.map((f) => path.join(probesDir(ctx.root), ...f.split('/'))).join(', ')} first, then attach the test again`);
  if (namesProbeFolder(ctx.root, cmd)) throw probeFolderRefusal(ctx.root);
  if (readsToolSource(ctx.root, cmd)) throw toolSourceRefusal();
  if (namesMainCheckout(ctx.root, cmd)) throw mainCheckoutRefusal(ctx.root);
  let dir;
  try {
    dir = ctx.targetCheckout(card.repo ?? null);
  } catch {
    dir = probeCheckout(ctx, card);
  }
  const writes = recordingOnBoard(ctx.root, cmd, probeCwd(ctx, cmd, dir));
  if (writes) throw recordingRefusal(ctx.root, writes);
  const outside = fileOutside(ctx.root, cmd, [dir]);
  if (outside) throw fileOutsideRefusal(ctx.root, outside);
  const files = recordedFiles(ctx.root, cmd);
  const run = runCommand(ctx, { check: 'probe', cmd, repo: card.repo ?? null, where: 'target', cwd: probeCwd(ctx, cmd, dir), timeout: PROBE_TIMEOUT, expect: 'pass' });
  if (run.exit !== 0 && !showsFault(run)) return { unrun: true, run };
  const [p] = ctx.append([{ do: 'probe.add', no: NEXT, card: card.id, cmd, files, run: run.id, criterion: index, green: run.exit === 0 && !run.tampered ? run.id : undefined }]);
  return { probe: p, run, green: run.exit === 0 && !run.tampered };
}

const checkingOf = (repo) => (c) => c.kind !== 'requirement' && (c.repo ?? null) === (repo ?? null);

export function checkingPending(b, repo) {
  return waitingProbes(b, checkingOf(repo), { oneEach: true });
}

export function runCheckingProbes(ctx, repo) {
  return runWaitingProbes(ctx, checkingOf(repo), { oneEach: true });
}

export function runWaitingProbes(ctx, wanted = () => true, opts = {}) {
  const ran = [];
  for (const { card, probe } of waitingProbes(ctx.board(), wanted, opts)) {
    let dir;
    try {
      dir = ctx.targetCheckout(card.repo ?? null);
    } catch {
      continue;
    }
    if (ctx.board().paused && probeBox(ctx.root, probeCwd(ctx, probe.cmd, dir), probeRoot(ctx.root, probe), { container: probeContainer(ctx) })) {
      ran.push({ card, probe, run: null });
      continue;
    }
    const run = runProbe(ctx, probe, dir, { expect: 'pass', where: 'target' });
    ran.push({ card, probe, run });
  }
  return ran.map(({ card, probe, run }) => {
    if (!run) return `P${probe.no} of card ${card.no}: ${CONTAINER_WAITS}`;
    const nb = ctx.board();
    const green = run.exit === 0 && !run.tampered;
    return `P${probe.no} of card ${card.no} on ${nb.branchOf(card.repo ?? null)}: ${green ? 'green' : probeNotRun(run) ? 'not run' : 'RED'} (R${run.no}) · card ${card.no} is in ${nb.column(nb.cards.get(card.id))}`;
  });
}

const TOOL_SOURCE = /skills[\\/]minions[\\/]scripts[\\/](?:lib|page)(?![\w.-])/;

// a probe that reads or slices the tool's own lib or page folder breaks at every refactor of it, while what people see stays right
export function readsToolSource(root, cmd) {
  const texts = [String(cmd)];
  for (const f of probeFiles(root, cmd)) {
    try {
      texts.push(fs.readFileSync(path.join(probesDir(root), ...f.path.split('/')), 'utf8'));
    } catch {}
  }
  return texts.some((t) => TOOL_SOURCE.test(t));
}

export function toolSourceRefusal() {
  return new Refusal(
    "the probe reads a file of the tool's own source (skills/minions/scripts/lib or skills/minions/scripts/page): a refactor of the tool fails it while what people see stays right, so a probe drives a command or the page instead",
    'do: write the probe to run a command of the tool or to open the page, then record it again',
  );
}

// The words a shell hands the tool, one list per command: quotes come off, and ; & | ( ) a backquote or a line end end a command. Backslashes stay as they are: the tool reads them as path separators in a probe command.
function shellCommands(text) {
  const out = [];
  let words = [];
  let word = null;
  let quote = null;
  const endWord = () => {
    if (word !== null) words.push(word);
    word = null;
  };
  const endCommand = () => {
    endWord();
    if (words.length) out.push(words);
    words = [];
  };
  for (const ch of String(text)) {
    if (quote) {
      if (ch === quote) quote = null;
      else word += ch;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      word ??= '';
    } else if (ch === '\n' || /[;&|()`]/.test(ch)) {
      endCommand();
    } else if (/\s/.test(ch)) {
      endWord();
    } else {
      word = (word ?? '') + ch;
    }
  }
  endCommand();
  return out;
}

const TOOL_FILE = /^minions(?:\.(?:mjs|cjs|js|cmd))?$/i;

// The recording command of the tool (any command but the reads) that a probe command runs against the board the probe belongs to, or null. With --root or --record it runs against the board that names; with neither, against the board of the folder the probe runs in, which is the probe's own board: a check's own board never wins there.
export function recordingOnBoard(root, cmd, cwd = process.cwd()) {
  for (const line of shellCommands(cmd)) {
    const words = line.map((w) => w.split('{root}').join(root));
    const at = words.findIndex((w) => TOOL_FILE.test(w.split(/[\\/]/).pop()));
    if (at < 0) continue;
    const argv = words.slice(at + 1);
    const { name, index } = findCommand(argv);
    if (!name || !Object.hasOwn(COMMANDS, name)) continue;
    const spec = COMMANDS[name];
    let args;
    try {
      args = parseArgs([...argv.slice(0, index), ...argv.slice(index + 1)], new Set(spec.booleans ?? []));
    } catch {
      continue;
    }
    if (args.bool('help') || isRead(spec, args)) continue;
    if (!args.has('root') && !args.has('record')) return name;
    try {
      const named = args.has('root') ? locateRoot({ cwd, flagRoot: args.get('root'), env: {} }) : locateRoot({ cwd, flagRecord: args.get('record'), env: {} });
      if (samePath(named.root, root)) return name;
    } catch {}
  }
  return null;
}

export const RECORDING_WAY = 'write the command against a board made for the run: --root <a new temporary folder> on every command (init the board there first), and remove that folder when the run ends';

export function recordingText(root, name) {
  return `the probe runs ${name}, a command that records, on the board it belongs to, ${root}: every run would change that board's record`;
}

export function recordingRefusal(root, name) {
  return new Refusal(recordingText(root, name), `do: ${RECORDING_WAY}, then register the probe again`);
}

function refuseOwnWorker(b, card, who) {
  if (!b.inOpenBatch(card)) return;
  const ob = b.batchOf(card);
  if (ob.workers.includes(who) || ob.worker === who) {
    throw new Refusal(`you carry ${b.label(ob)}: someone other than the worker writes the probe of card ${card.no}`, `do: say what the probe should show in your report, as a proof line or as a card in "found"`);
  }
}

// the checks of a probe's command and the run that shows whether its fault is there; the card may be filed later (a card's repo is all the checks read of it)
export function probeRunOf(ctx, card, cmd, { cwd, where, batch, review } = {}) {
  const missing = missingProbeFiles(ctx.root, cmd);
  if (missing.length) throw new Refusal(probeMissingText(missing), `do: write ${missing.map((f) => path.join(probesDir(ctx.root), ...f.split('/'))).join(', ')} first, then register the probe again`);
  if (namesProbeFolder(ctx.root, cmd)) throw probeFolderRefusal(ctx.root);
  if (readsToolSource(ctx.root, cmd)) throw toolSourceRefusal();
  if (!card.landed && namesMainCheckout(ctx.root, cmd)) throw mainCheckoutRefusal(ctx.root);
  const dir = cwd ?? probeCheckout(ctx, card);
  const writes = recordingOnBoard(ctx.root, cmd, probeCwd(ctx, cmd, dir));
  if (writes) throw recordingRefusal(ctx.root, writes);
  const outside = fileOutside(ctx.root, cmd, [dir]);
  if (outside) throw fileOutsideRefusal(ctx.root, outside);
  const files = recordedFiles(ctx.root, cmd);
  const run = runCommand(ctx, { check: 'probe', cmd, repo: card.repo ?? null, where: where ?? 'other', batch, review, cwd: probeCwd(ctx, cmd, dir), timeout: PROBE_TIMEOUT, expect: 'fail' });
  return { run, files };
}

// the board is read in calls of their own: no frame holds it while the probe runs
export function registerProbe(ctx, card, cmd, { cwd, where, batch, review, by, filed, at } = {}) {
  refuseOwnWorker(ctx.board(), card, by ?? ctx.who.by);
  if (card.landed?.result) throw new Refusal(`card ${card.no}'s result was ${card.landed.result === 'show' ? 'shown' : 'recorded'}, not merged: no run could ever count for a probe added now`, `do: file a card for what the probe should show, with the probe`);
  const { run, files } = probeRunOf(ctx, card, cmd, { cwd, where, batch, review });
  if (run.exit === 0) return { passes: true, run };
  if (!showsFault(run)) return { unrun: true, run };
  const [p] = ctx.append([{ do: 'probe.add', no: NEXT, card: card.id, cmd, files, run: run.id, at: at ?? undefined, review: review ?? undefined, filed: filed || undefined, ...(by ? { by } : {}) }]);
  return { probe: p, run };
}

const PROBE_TOKEN = /\{probes\}[\/\\]([^\s"']+)/g;
const MOVED_PATH = /^[A-Za-z0-9._\/-]+$/;

function retireWay(ctx, probe) {
  return `do: have the owner retire it with his words, ${ctx.cmd(`probe retire P${probe.no} --words "<the owner's exact words>" --why "…"`)}, then register the check again as a new probe`;
}

// A command may name a file of the board's folder through the home folder ($HOME/…, ${HOME}/…, ~/… or the home folder written out); such a name is the same file as the one written in full.
function homeNamePattern(root) {
  const home = os.homedir();
  const rel = path.relative(home, probesDir(root)).split(path.sep).join('/');
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return null;
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?<![^\\s"'=:(<>|;&])(?:\\$\\{HOME\\}|\\$HOME|~|${esc(home)})/${esc(rel)}/([^\\s"']+)`, 'g');
}

function homeNamedFiles(root, cmd) {
  const re = homeNamePattern(root);
  if (!re) return [];
  const dir = probesDir(root);
  const out = [];
  for (const m of String(cmd).matchAll(re)) {
    const rel = path.posix.normalize(m[1]);
    const file = path.join(dir, ...rel.split('/'));
    if (out.some((f) => f.path === rel) || !fs.existsSync(file) || !fs.statSync(file).isFile()) continue;
    out.push({ path: rel, sha256: sha256File(file) });
  }
  return out;
}

function homeNamesRewritten(root, cmd, from, to) {
  const re = homeNamePattern(root);
  if (!re) return cmd;
  return String(cmd).replace(re, (all, name) => (path.posix.normalize(name) === from ? `{probes}/${to}` : all));
}

export function moveProbe(ctx, probe, text) {
  const b = ctx.board();
  const card = b.cards.get(probe.card);
  if (card) refuseOwnWorker(b, card, ctx.who.by);
  const recorded = probe.files ?? [];
  const files = recorded.length ? recorded : homeNamedFiles(ctx.root, probe.cmd);
  if (!files.length) throw new Refusal(`P${probe.no} names no file of the board's folder: there is nothing to move; nothing is recorded`, ctx.cmd('probes'));
  if (files.length > 1) throw new Refusal(`P${probe.no} names ${files.length} files of the board's folder: a move carries one script, and the others would stay where they are; nothing is recorded`, retireWay(ctx, probe));
  const [from] = files;
  const rel = path.posix.normalize(String(text).replace(/^\{probes\}[\/\\]/, '').split('\\').join('/'));
  if (!MOVED_PATH.test(rel) || rel === '.' || rel === '..' || rel.startsWith('../') || rel.startsWith('/')) throw new Refusal(`"${text}" is no path below the board's probes folder: use letters, digits, dots, dashes, underscores and slashes, and stay inside the folder; nothing is recorded`, `do: name the file by such a path below {probes}, then move the probe again`);
  if (rel === from.path) throw new Refusal(`P${probe.no} names {probes}/${rel} already: there is nothing to move; nothing is recorded`, ctx.cmd('probes'));
  const file = path.join(probesDir(ctx.root), ...rel.split('/'));
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) throw new Refusal(`there is no file at {probes}/${rel}: a move needs the script at its new path first; nothing is recorded`, `do: move the script to ${file}, then move the probe again`);
  if (sha256File(file) !== from.sha256) throw new Refusal(`the file at {probes}/${rel} holds other text than P${probe.no} was recorded with: a move keeps the check as it is, and a changed check goes through retirement; nothing is recorded`, retireWay(ctx, probe));
  const cmd = homeNamesRewritten(ctx.root, String(probe.cmd).replace(PROBE_TOKEN, (all, name) => (path.posix.normalize(name.split('\\').join('/')) === from.path ? `{probes}/${rel}` : all)), from.path, rel);
  const named = probeFiles(ctx.root, cmd);
  if (named.length !== 1 || named[0].path !== rel || named[0].sha256 !== from.sha256) throw new Refusal(`the file at {probes}/${rel} brings other files of the board's folder with it: P${probe.no} would name more than one file; nothing is recorded`, retireWay(ctx, probe));
  ctx.append([{ do: 'probe.move', probe: probe.id, from: from.path, to: rel, cmd }]);
  return { to: rel };
}
