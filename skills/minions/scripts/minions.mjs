#!/usr/bin/env node
import fs from 'node:fs';
import v8 from 'node:v8';
import { findCommand } from './lib/args.mjs';
import { cli, prepare } from './lib/cli.mjs';

// A process that keeps running folds the record again on every change; with V8's defaults each fold's garbage piled up
// to gigabytes before a collection on a long board. This flag keeps the heap near what is live and gives the rest back when idle.
const KEEPS_RUNNING = new Set(['serve', 'hub', '_engine']);

async function main(argv) {
  const { name, index } = findCommand(argv);
  if (KEEPS_RUNNING.has(name)) v8.setFlagsFromString('--optimize-for-size');
  // the hub or server that reads an engine's output may be gone: the engine still ends its step and lets go of its lock
  if (name === '_engine') for (const s of [process.stdout, process.stderr]) s.on('error', () => {});
  if (name === '_exec') {
    const { execMain } = await import('./lib/runs.mjs');
    return execMain(argv[index + 1]);
  }
  if (name === '_exec-many') {
    const { execManyMain } = await import('./lib/runs.mjs');
    return execManyMain(argv[index + 1]);
  }
  if (name === '_t3-thread') {
    const { threadWaiterMain } = await import('./lib/t3flow.mjs');
    return threadWaiterMain(argv.slice(index + 1));
  }
  if (name === '_t3-workflow') {
    const { waiterMain } = await import('./lib/t3flow.mjs');
    return waiterMain(argv.slice(index + 1));
  }
  if (name === '_start-page') {
    const { startPageMain } = await import('./lib/hook.mjs');
    return startPageMain(argv.slice(index + 1));
  }
  await prepare(argv);
  return cli(argv, { cwd: process.cwd(), env: process.env, stdin: () => fs.readFileSync(0, 'utf8') });
}

main(process.argv.slice(2)).then((code) => {
  process.exitCode = code;
});
