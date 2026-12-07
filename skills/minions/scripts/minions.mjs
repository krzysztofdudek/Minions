#!/usr/bin/env node
import fs from 'node:fs';
import { findCommand } from './lib/args.mjs';
import { cli, prepare } from './lib/cli.mjs';

async function main(argv) {
  const { name, index } = findCommand(argv);
  if (name === '_exec') {
    const { execMain } = await import('./lib/runs.mjs');
    return execMain(argv[index + 1]);
  }
  if (name === '_exec-many') {
    const { execManyMain } = await import('./lib/runs.mjs');
    return execManyMain(argv[index + 1]);
  }
  if (name === '_t3-workflow') {
    const { waiterMain } = await import('./lib/t3flow.mjs');
    return waiterMain(argv.slice(index + 1));
  }
  await prepare(argv);
  return cli(argv, { cwd: process.cwd(), env: process.env, stdin: () => fs.readFileSync(0, 'utf8') });
}

main(process.argv.slice(2)).then((code) => {
  process.exitCode = code;
});
