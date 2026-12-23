import path from 'node:path';
import { NEXT } from './store.mjs';
import { runCommand, probeBox, probeContainer, probeNotRun, containerNote, CONTAINER_WAITS, CUT_OFF } from './runs.mjs';
import { topLevel, commonDir } from './git.mjs';
import { Refusal, samePath } from './util.mjs';
import { readShown } from './outcomes.mjs';
import { leaveMended } from './mended.mjs';
import { COMMANDS, records } from './commands.mjs';
import { findCommand, parseArgs } from './args.mjs';
import { locateRoot } from './root.mjs';
import { innerCommands, refuseCommand, toolCall } from './faultshown.mjs';

export const PROBE_TIMEOUT = 300;

const SAID = 600;
// the command and what it printed, for whoever is told it keeps work out
export const saidBy = (cmd, run) => `\n  command: \`${cmd}\`\n  it printed: ${String(run.tail ?? '').trim().slice(-SAID) || 'nothing'}`;

// exit 1 is the probe's word that the fault is there; any other failure (a setup that broke, a missing option, a crash it caught, an error it did not catch, a timeout) says it could not look
export const FAULT_EXIT = 1;

export function showsFault(run) {
  return readShown(run) === 'fault';
}

// a probe that should pass and could not look: it ended with neither 0 nor its fault's exit 1, or on an error it did not catch
export function cannotLook(run) {
  return run?.state === 'done' && readShown(run) === 'blind';
}

export function unrunText(run) {
  if (probeNotRun(run)) return containerNote(run);
  if (run.exit === CUT_OFF) return 'it was cut off at its time limit, so it says nothing';
  if (run.refused) return `it ran ${run.refused}, a command that records, on the board it belongs to, and the tool refused it there: ${RECORDING_WAY}`;
  if (run.uncaught) return 'it stops on an error it does not catch: only a probe\'s own exit 1 shows its fault, and an error it does not catch says it could not run';
  return `it exits ${run.exit}, not 1: a probe exits 1 to show its fault, and any other failure says it could not run`;
}

export function runProbe(ctx, probe, cwd, { expect = 'pass', where, batch, group, review } = {}) {
  const repo = ctx.board().cards.get(probe.card)?.repo ?? null;
  return runCommand(ctx, { check: 'probe', cmd: probe.cmd, repo, where: where ?? 'other', batch, group, review, probe: probe.id, expect, cwd, timeout: PROBE_TIMEOUT });
}

// Runs probes that should pass, one after another, ending with the first red.
export function runProbes(ctx, probes, cwd, opts = {}) {
  const out = [];
  for (const probe of probes) {
    out.push(runProbe(ctx, probe, cwd, opts));
    if (out.at(-1).exit !== 0) break;
  }
  return out;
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

export function runsInContainer(root, dir, container = true) {
  if (process.platform === 'win32') return false;
  return !!probeBox(root, dir, { container });
}

// a twin does not wait for a first run: its red-before is judged by its batch
export function pendingProbes(b, card) {
  return b.liveProbes(card).filter((p) => p.card === card.id && p.run == null && !p.replaces &&!b.runsOfProbe(p.id).some(showsFault));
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
    const pending = b.cardStatus(card).items.filter((x) => !x.ok).flatMap((x) => (x.type === 'probe' ? [x.probe] : x.detail?.probes ?? []));
    for (const probe of oneEach ? pending.slice(0, 1) : pending) waiting.push({ card, probe });
  }
  // the test of a criterion two cards name, or a card and its requirement, runs once
  return waiting.filter((x, i) => waiting.findIndex((y) => y.probe.id === x.probe.id) === i);
}

// an agreed requirement whose cards are all done waits only on its own proof: its tests run where a card's waiting probes do
function waitingTests(b, card) {
  if (b.column(card) !== 'agreed') return [];
  const r = b.requirementState(card);
  if (r.changed || b.holdsNoText(card) || r.done.length !== r.cut.length) return [];
  return r.own.items.filter((x) => !x.ok && x.tests?.length).flatMap((x) => x.runs.filter((y) => !y.run).map((y) => y.probe));
}

const checkingOf = (b, repo) => (c) => c.kind !== 'requirement' && b.sameRepo(c.repo, repo);

export function checkingPending(b, repo) {
  return waitingProbes(b, checkingOf(b, repo), { oneEach: true });
}

export function runCheckingProbes(ctx, repo) {
  return runWaitingProbes(ctx, checkingOf(ctx.board(), repo), { oneEach: true });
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
    if (ctx.board().paused && probeBox(ctx.root, dir, { container: probeContainer(ctx) })) {
      ran.push({ card, probe, run: null });
      continue;
    }
    const run = runProbe(ctx, probe, dir, { expect: 'pass', where: 'target' });
    ran.push({ card, probe, run });
  }
  leaveMended(ctx);
  return ran.map(({ card, probe, run }) => {
    if (!run) return `P${probe.no} of card ${card.no}: ${CONTAINER_WAITS}`;
    const nb = ctx.board();
    return `P${probe.no} of card ${card.no} on ${nb.branchOf(card.repo ?? null)}: ${run.exit === 0 ? 'green' : probeNotRun(run) ? 'not run' : cannotLook(run) ? 'could not look' : 'RED'} (R${run.no}) · card ${card.no} is in ${nb.column(nb.cards.get(card.id))}`;
  });
}

// The words a shell hands the tool, one list per command: quotes come off, and ; & | ( ) a backquote or a line end end a command. A backslash before a space or a quote keeps it in the word; any other stays as it is: the tool reads it as a path separator in a probe command.
export function shellCommands(text) {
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
  const chars = [...String(text)];
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    if (!quote && ch === '\\' && /\s/.test(chars[i + 1] ?? '')) {
      i++;
      if (chars[i] !== '\n') word = (word ?? '') + chars[i];
      continue;
    }
    if (ch === '\\' && (chars[i + 1] === '"' ? quote !== "'" : chars[i + 1] === "'" && !quote)) {
      word = (word ?? '') + chars[++i];
      continue;
    }
    if (quote) {
      if (ch === quote) quote = null;
      else word += ch;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      word ??= '';
    } else if (ch === '&' && (/[<>]/.test(chars[i - 1] ?? '') || chars[i + 1] === '>')) {
      word = (word ?? '') + ch;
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

// The recording command of the tool that a command plainly runs on the board it belongs to, or null. It says so before anything runs; the tool itself
// refuses the write in a run (ofrun.mjs), so what this cannot tell (a variable, a folder made on the way, a board named in the environment) it leaves.
export function recordingOnBoard(root, cmd, dir = process.cwd()) {
  if (/MINIONS_ROOT/.test(cmd)) return null;
  let base = dir;
  for (const line of shellCommands(cmd)) {
    const words = line.map((w) => w.split('{root}').join(root).split('{dir}').join(dir));
    const inner = base && innerCommands(words).map((x) => recordingOnBoard(root, x, base)).find(Boolean);
    if (inner) return inner;
    if (/^(?:cd|pushd|popd)$/.test(words[0])) {
      base = words[0] === 'cd' && base && words[1] && !/[$*?~-]/.test(words[1]) ? path.resolve(base, words[1]) : null;
      continue;
    }
    const argv = toolCall(words);
    if (!argv) continue;
    const { name, index } = findCommand(argv);
    if (!name || !Object.hasOwn(COMMANDS, name)) continue;
    const spec = COMMANDS[name];
    let args;
    try {
      args = parseArgs([...argv.slice(0, index), ...argv.slice(index + 1)], new Set(spec.booleans ?? []));
    } catch {
      continue;
    }
    if (args.bool('help') || !records(name, spec, args)) continue;
    const [flagRoot, flagRecord] = [args.get('root'), args.get('record')];
    if (!base || /[$*?~]/.test(`${flagRoot ?? ''}${flagRecord ?? ''}`)) continue;
    try {
      if (samePath(locateRoot({ cwd: base, flagRoot, flagRecord, env: { MINIONS_ROOT: root, MINIONS_DIR: dir } })?.root, root)) return name;
    } catch {}
  }
  return null;
}

export const RECORDING_WAY = 'write the command against a board made for the run: --root <a new temporary folder> on every command (init the board there first), and remove that folder when the run ends';

export function recordingText(root, name) {
  return `the probe runs ${name}, a command that records, on the board it belongs to, ${root}: every run would change that board's record`;
}

function refuseOwnWorker(b, card, who) {
  if (!b.inOpenBatch(card)) return;
  const ob = b.batchOf(card);
  if (ob.workers.includes(who) || ob.worker === who) {
    throw new Refusal(`you carry ${b.label(ob)}: someone other than the worker writes the probe of card ${card.no}`, `do: say what the probe should show in your report, as a proof line or as a card in "found"`);
  }
}

// the run that shows whether the fault of a command is there; the card may be filed later (a card's repo is all this reads of it)
export function probeRunOf(ctx, card, cmd, { cwd, where, batch, review } = {}) {
  const dir = cwd ?? probeCheckout(ctx, card);
  refuseCommand(ctx.root, cmd, dir);
  return runCommand(ctx, { check: 'probe', cmd, repo: card.repo ?? null, where: where ?? 'other', batch, review, cwd: dir, timeout: PROBE_TIMEOUT, expect: 'fail' });
}

// the board is read in calls of their own: no frame holds it while the probe runs
export function registerProbe(ctx, card, cmd, { cwd, where, batch, review, by, filed, at } = {}) {
  refuseOwnWorker(ctx.board(), card, by ?? ctx.who.by);
  if (card.landed?.result) throw new Refusal(`card ${card.no}'s result was ${card.landed.result === 'show' ? 'shown' : 'recorded'}, not merged: no run could ever count for a probe added now`, `do: file a card for what the probe should show, with the probe`);
  const run = probeRunOf(ctx, card, cmd, { cwd, where, batch, review });
  if (run.exit === 0) return { passes: true, run };
  if (!showsFault(run)) return { unrun: true, run };
  const [p] = ctx.append([{ do: 'probe.add', no: NEXT, card: card.id, cmd, run: run.id, at: at ?? undefined, review: review ?? undefined, filed: filed || undefined, ...(by ? { by } : {}) }]);
  return { probe: p, run };
}
