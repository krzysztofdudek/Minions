import { findCommand, parseArgs } from './args.mjs';
import { COMMANDS, loadModule, loadedModule, unknownFlag } from './commands.mjs';
import { Ctx, ownName } from './context.mjs';
import { Refusal, UsageError, VERSION } from './util.mjs';

const ALONGSIDE = ['./store.mjs', './runs.mjs', './owed.mjs', './moves.mjs', './batches.mjs'];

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

// Returns the exit code, or a promise of it for a command that keeps running (serve, hub, hook, the engine loop).
export function cli(argv, { cwd, env, stdin }) {
  const { command, named, index } = commandOf(argv);
  if (!named && argv.includes('--version')) {
    process.stdout.write(`minions ${VERSION}\n`);
    return 0;
  }
  const spec = COMMANDS[command];
  if (!spec) {
    process.stderr.write(`minions: unknown command ${command}\ntry: ${ownName(env)} help\n`);
    return 2;
  }
  const rest = index >= 0 ? [...argv.slice(0, index), ...argv.slice(index + 1)] : argv;
  let ctx;
  let warning = null;
  const fail = (e) => {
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
      if (!ctx.quiet) {
        if (warning && !ctx.json) process.stdout.write(warning + '\n');
        if (ctx.json) process.stdout.write(JSON.stringify(result ?? { ok: true, said: ctx.said ?? null }) + '\n');
        else if (ctx.lines.length) process.stdout.write(ctx.lines.join('\n') + '\n');
      }
      return ctx.exitCode ?? 0;
    } catch (e) {
      return fail(e);
    }
  };
  try {
    const args = parseArgs(rest, new Set(spec.booleans ?? []));
    ctx = new Ctx({ args, cwd, env, stdin, command, wordsFilter: spec.wordsFilter });
    const unknown = args.bool('help') && command !== 'help' ? null : unknownFlag(command, args.flags);
    if (unknown) {
      const names = unknown.all.map((f) => `--${f}`).join(', ');
      throw new UsageError(`${command} has no option ${names}${unknown.mean ? `: did you mean --${unknown.mean}?` : ''}; nothing is recorded`, `${ctx.m} ${spec.usage}`);
    }
    if (args.bool('help') && command !== 'help') {
      process.stdout.write(`${ctx.m} ${spec.usage}\n`);
      return 0;
    }
    if (spec.root !== false) {
      const root = ctx.root;
      if (command !== 'sync') {
        const { awaitsFirstSync, unsyncedClone } = loadedModule('./store.mjs');
        if (awaitsFirstSync(root)) throw unsyncedClone(root);
      }
      loadedModule('./runs.mjs').reconcileRuns(ctx);
      loadedModule('./owed.mjs').sweepOwed(ctx);
      warning = loadedModule('./moves.mjs').dupWarning(ctx.board(), ctx.m);
    }
    const result = spec.run(ctx);
    if (typeof result?.then === 'function') return result.then(finish, fail);
    return finish(result);
  } catch (e) {
    return fail(e);
  }
}
