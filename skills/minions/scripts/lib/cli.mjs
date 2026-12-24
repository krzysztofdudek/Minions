import { findCommand, parseArgs } from './args.mjs';
import { isPresent, refuseTrial } from './trial.mjs';
import { COMMANDS, commandHelp, droppedFlags, isRead, records, loadModule, loadedModule, unknownFlag } from './commands.mjs';
import { Ctx, ownName } from './context.mjs';
import { inOwnRun, refuseInRun } from './ofrun.mjs';
import { Refusal, UsageError, VERSION } from './util.mjs';
import { thisCopy, sameCopy, engineCopy, lastWriter, toolCommand, shown } from './copies.mjs';

const ALONGSIDE = ['./store.mjs', './runs.mjs', './owed.mjs', './moves.mjs', './batches.mjs', './runners.mjs', './watch.mjs', './hook.mjs', './heard.mjs'];
// the engine writes through its own process; the copy check is for the commands an agent or a person runs beside them
const OWN_WRITERS = new Set(['_engine']);

// A copy of the tool whose code differs from the running engine's could record what the engine's code reads otherwise.
function copyCheck(ctx, command, spec) {
  if (!records(command, spec, ctx.args) || OWN_WRITERS.has(command)) return null;
  const mine = thisCopy();
  const engine = engineCopy(ctx.root);
  if (engine) {
    if (sameCopy(mine, engine)) return null;
    throw new Refusal(`an engine runs this board from another copy of minions (${shown(engine.script)}), whose code differs from this one (${shown(mine.script)}): nothing is recorded`, `${toolCommand(engine.script)}${ctx.retry().slice(ctx.m.length)}`);
  }
  const last = lastWriter(ctx.root);
  if (!last || sameCopy(mine, last)) return null;
  return `minions: warning: this copy of minions (${shown(mine.script)}) runs other code than the copy that last wrote to this record (${shown(last.script)})`;
}

function commandOf(argv) {
  const { name, index } = findCommand(argv);
  return { command: name ?? (argv.includes('--help') ? 'help' : 'next'), named: name, index };
}

export async function prepare(argv) {
  const spec = COMMANDS[commandOf(argv).command];
  if (!spec) return;
  if (spec.run.mod) await loadModule(spec.run.mod);
  if (spec.root !== false) for (const m of ALONGSIDE) await loadModule(m);
}

export async function prepareAll() {
  for (const spec of Object.values(COMMANDS)) if (spec.run.mod) await loadModule(spec.run.mod);
  for (const m of ALONGSIDE) await loadModule(m);
}

// the arguments of the last command that ran, with what it asked of them
export const reading = { last: null };

// names a person or an older brief may still call, with the command that does their work now
const NOW = { pause: 'stop --hard', resume: 'start' };

// Returns the exit code, or a promise of it for a command that keeps running (hub, hook, the engine loop).
export function cli(argv, { cwd, env, stdin }) {
  const { command, named, index } = commandOf(argv);
  if (!named && argv.includes('--version')) {
    process.stdout.write(`minions ${VERSION}\n`);
    return 0;
  }
  const spec = COMMANDS[command];
  if (!spec) {
    process.stderr.write(`minions: unknown command ${command}\ntry: ${ownName(env)} ${NOW[command] ?? 'help'}\n`);
    return 2;
  }
  const rest = index >= 0 ? [...argv.slice(0, index), ...argv.slice(index + 1)] : argv;
  // what follows -- is the command use runs, with its own flags, so use reads its arguments itself
  if (command === 'use') return loadModule(spec.run.mod).then((m) => m.useMain(argv.slice(index + 1), { cwd, env }));
  let ctx;
  let warning = null;
  let copyWarning = null;
  // a program reads the answer on standard output, whatever went wrong; the command itself says what it knows of its own failures
  const failProgram = (e) => {
    process.stderr.write(`minions: ${e.message}\n${e.hint ? `${e.hint}\n` : ''}${env.MINIONS_DEBUG ? `${e.stack}\n` : ''}`);
    process.stdout.write(`${JSON.stringify({ code: e.word ?? (e instanceof UsageError ? 'bad-call' : 'stopped'), ...(spec.forProgram ? { said: null } : {}), why: e.why ?? e.message })}\n`);
    return e instanceof Refusal ? e.code : 1;
  };
  const fail = (e) => {
    if (spec.forProgram || (spec.codes && argv.includes('--json'))) return failProgram(e);
    if (ctx?.lines.length && !ctx.json) process.stdout.write(ctx.lines.join('\n') + '\n');
    if (e instanceof Refusal) {
      process.stderr.write(`minions: ${e.message}\n${e.hint ? `${e.hint}\n` : ''}`);
      return e.code;
    }
    process.stderr.write(`minions: internal error: ${e.message}\n`);
    if (env.MINIONS_DEBUG) process.stderr.write(e.stack + '\n');
    return 1;
  };
  const finish = (result) => {
    try {
      if (ctx.wrote && spec.root !== false) loadedModule('./owed.mjs').sweepOwed(ctx);
      if (ctx.wrote && spec.root !== false) for (const l of loadedModule('./batches.mjs').sweepShown(ctx)) if (!ctx.json) ctx.out(l);
      if (spec.root !== false) for (const l of loadedModule('./heard.mjs').heardLines(ctx)) if (!ctx.json) ctx.after.push(l);
      for (const l of ctx.after) ctx.out(l);
      if (copyWarning) process.stderr.write(copyWarning + '\n');
      if (spec.root !== false) {
        const stop = loadedModule('./runners.mjs').stopNotice(ctx);
        if (stop) process.stderr.write(stop + '\n');
      }
      if (!ctx.quiet) {
        if (warning && !ctx.json) process.stdout.write(warning + '\n');
        if (ctx.json) process.stdout.write(JSON.stringify(result ?? { ok: true, said: ctx.said ?? null }) + '\n');
        else if (ctx.lines.length) process.stdout.write(ctx.lines.join('\n') + '\n');
      }
      return ctx.exitCode ?? 0;
    } catch (e) {
      if (!spec.forProgram) return fail(e);
      // what is tidied after an act changes nothing of what the act did
      process.stderr.write(`minions: ${e.message}\n`);
      process.stdout.write(`${JSON.stringify(result)}\n`);
      return ctx.exitCode ?? 0;
    }
  };
  try {
    const args = parseArgs(rest, new Set(spec.booleans ?? []));
    ctx = new Ctx({ args, cwd, env, stdin, command, wordsFilter: spec.wordsFilter });
    if (spec.forProgram) ctx.json = true;
    const unknown = args.bool('help') && command !== 'help' ? null : unknownFlag(command, args.flags);
    if (unknown) {
      const names = unknown.all.map((f) => `--${f}`).join(', ');
      const rename = Object.fromEntries(Object.entries(unknown.means).filter(([, mean]) => mean));
      const unmeant = unknown.all.filter((f) => !rename[f]);
      throw new UsageError(`${command} has no option ${names}${unknown.mean ? `: did you mean --${unknown.mean}?` : ''}; nothing is recorded`, ctx.retry('', { unmeant, rename }));
    }
    const dropped = args.bool('help') ? [] : droppedFlags(command, args, isRead(spec, args));
    if (dropped.length) {
      const said = dropped.map((d) => `--${d.name} only for ${d.what}`).join(', ');
      throw new UsageError(`${command} takes ${said}: it would be dropped here; nothing is recorded`, ctx.retry('', { drop: dropped.map((d) => d.name) }));
    }
    if (args.bool('help') && command !== 'help') {
      process.stdout.write(commandHelp(command, ctx.m).join('\n') + '\n');
      return 0;
    }
    if (spec.root !== false) {
      const root = ctx.root;
      refuseTrial(root, env);
      if (records(command, spec, args)) refuseInRun(env, root, command);
      if (command !== 'sync') {
        const { awaitsFirstSync, unsyncedClone } = loadedModule('./store.mjs');
        if (awaitsFirstSync(root)) throw unsyncedClone(root);
      }
      // on a shared board that sends each act at once, a command that records reads the newest state first; say looks for itself
      if (command !== 'sync' && !spec.forProgram && !inOwnRun(env, root) && records(command, spec, args)) loadedModule('./store.mjs').lookThere(root);
      copyWarning = copyCheck(ctx, command, spec);
      if (args.has('words') && !spec.read) ctx.refuseAgent();
      // a read tidies the record on the way, which a run of this board leaves to others
      const quiet = inOwnRun(env, root);
      // an act of the tidying would send what waits before sync could count it and say what became of it
      const tidies = !quiet && !(command === 'sync' && isPresent(root));
      if (tidies) loadedModule('./runs.mjs').reconcileRuns(ctx);
      if (tidies) loadedModule('./owed.mjs').sweepOwed(ctx);
      warning = loadedModule('./moves.mjs').dupWarning(ctx.board(), ctx.m);
      if (!quiet) loadedModule('./watch.mjs').noteLook(ctx, command);
      // an answer is not heard by the command that records it
      if (!quiet && command !== 'answer' && !spec.forProgram) ctx.heardWith = (acts) => loadedModule('./watch.mjs').heardBy(ctx, acts);
      // --json is read by a program, which the page would break
      if (!ctx.json && !OWN_WRITERS.has(command) && !command.startsWith('_')) loadedModule('./hook.mjs').pageAfterSummary(ctx);
    }
    args.asked.clear();
    reading.last = args;
    const result = spec.run(ctx);
    if (typeof result?.then === 'function') return result.then(finish, fail);
    return finish(result);
  } catch (e) {
    return fail(e);
  }
}
