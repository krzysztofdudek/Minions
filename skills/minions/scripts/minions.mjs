#!/usr/bin/env node
import fs from 'node:fs';
import { findCommand, parseArgs } from './lib/args.mjs';
import { COMMANDS } from './lib/commands.mjs';
import { Ctx, ownName } from './lib/context.mjs';
import { Refusal, VERSION } from './lib/util.mjs';

async function main(argv) {
  const { name, index } = findCommand(argv);
  if (name === '_exec') {
    const { execMain } = await import('./lib/runs.mjs');
    return execMain(argv[index + 1]);
  }
  if (!name && argv.includes('--version')) {
    process.stdout.write(`minions ${VERSION}\n`);
    return 0;
  }
  const command = name ?? (argv.includes('--help') ? 'help' : 'next');
  const spec = COMMANDS[command];
  if (!spec) {
    process.stderr.write(`minions: unknown command ${command}\ntry: ${ownName()} help\n`);
    return 2;
  }
  const rest = index >= 0 ? [...argv.slice(0, index), ...argv.slice(index + 1)] : argv;
  let ctx;
  try {
    const args = parseArgs(rest, new Set(spec.booleans ?? []));
    ctx = new Ctx({ args, cwd: process.cwd(), env: process.env, stdin: () => fs.readFileSync(0, 'utf8'), command, wordsFilter: spec.wordsFilter });
    if (args.bool('help') && command !== 'help') {
      process.stdout.write(`${ctx.m} ${spec.usage}\n`);
      return 0;
    }
    let warning = null;
    if (spec.root !== false) {
      const root = ctx.root;
      if (command !== 'sync') {
        const { awaitsFirstSync, unsyncedClone } = await import('./lib/store.mjs');
        if (awaitsFirstSync(root)) throw unsyncedClone(root);
      }
      const { reconcileRuns } = await import('./lib/runs.mjs');
      reconcileRuns(ctx);
      (await import('./lib/owed.mjs')).sweepOwed(ctx);
      const { dupWarning } = await import('./lib/moves.mjs');
      warning = dupWarning(ctx.board(), ctx.m);
    }
    const result = await spec.run(ctx);
    if (ctx.wrote && spec.root !== false) (await import('./lib/owed.mjs')).sweepOwed(ctx);
    if (ctx.wrote && spec.root !== false) for (const l of (await import('./lib/batches.mjs')).sweepShown(ctx)) if (!ctx.json) ctx.out(l);
    if (!ctx.quiet) {
      if (warning && !ctx.json) process.stdout.write(warning + '\n');
      if (ctx.json) process.stdout.write(JSON.stringify(result ?? { ok: true, said: ctx.said ?? null }) + '\n');
      else if (ctx.lines.length) process.stdout.write(ctx.lines.join('\n') + '\n');
    }
    return ctx.exitCode ?? 0;
  } catch (e) {
    if (e instanceof Refusal) {
      if (ctx?.lines.length && !ctx.json) process.stdout.write(ctx.lines.join('\n') + '\n');
      process.stderr.write(`minions: ${e.message}\n${e.hint ? `${e.hint}\n` : ''}`);
      return e.code;
    }
    if (ctx?.lines.length && !ctx.json) process.stdout.write(ctx.lines.join('\n') + '\n');
    process.stderr.write(`minions: internal error: ${e.message}\n`);
    if (process.env.MINIONS_DEBUG) process.stderr.write(e.stack + '\n');
    return 1;
  }
}

main(process.argv.slice(2)).then((code) => {
  process.exitCode = code;
});
