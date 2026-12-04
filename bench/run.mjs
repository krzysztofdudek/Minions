#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeScenario, describe, DEFAULTS } from './lib/scenario.mjs';
import { runJarl } from './lib/jarl-driver.mjs';
import { runMinions } from './lib/minions-driver.mjs';
import { measureTexts } from './lib/texts.mjs';
import { toMarkdown } from './lib/report.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const USAGE = `usage: node bench/run.mjs --jarl <dir> [--seed n] [--tasks n] [--packages n] [--rework share] [--judgement share] [--routine share] [--critical share] [--wip n] [--modes balanced,fast,strict] [--out <dir>] [--commit <text>] [--no-jarl]`;

function parse(argv) {
  const o = { modes: ['balanced', 'fast', 'strict'], out: HERE, commit: 'unknown', jarl: null, noJarl: false, params: {} };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const v = () => {
      if (i + 1 >= argv.length) throw new Error(`${a} needs a value\n${USAGE}`);
      return argv[++i];
    };
    if (a === '--jarl') o.jarl = path.resolve(v());
    else if (a === '--no-jarl') o.noJarl = true;
    else if (a === '--modes') o.modes = v().split(',');
    else if (a === '--out') o.out = path.resolve(v());
    else if (a === '--commit') o.commit = v();
    else if (a === '--help') {
      console.log(USAGE);
      process.exit(0);
    } else if (a.startsWith('--') && a.slice(2) in DEFAULTS) o.params[a.slice(2)] = Number(v());
    else throw new Error(`unknown argument ${a}\n${USAGE}`);
  }
  if (!o.jarl && !o.noJarl) throw new Error(`--jarl <dir> is required, or --no-jarl\n${USAGE}`);
  return o;
}

async function main() {
  const o = parse(process.argv.slice(2));
  const scenario = makeScenario(o.params);
  const shape = describe(scenario);
  const runs = [];
  if (!o.noJarl) {
    process.stderr.write('Jarl: driving the scenario\n');
    runs.push(await runJarl(scenario, { jarlDir: o.jarl }));
  }
  for (const mode of o.modes) {
    process.stderr.write(`Minions ${mode}: driving the scenario\n`);
    runs.push(await runMinions(scenario, { mode }));
  }
  const jarlRun = runs.find((r) => r.tool === 'jarl');
  const res = {
    meta: {
      date: new Date().toISOString().slice(0, 10),
      commit: o.commit,
      jarlVersion: jarlRun?.standing.version ?? 'not run',
      jarlDir: o.jarl ?? 'not given',
      node: process.versions.node,
      platform: `${process.platform} ${process.arch}`,
    },
    scenario: {
      params: scenario.params,
      shape,
      packages: scenario.packages.map((p) => ({ no: p.no, packet: p.packet, tasks: p.tasks.length, cls: p.cls, judgement: p.judgement, rework: p.rework })),
    },
    texts: measureTexts(o.noJarl ? null : o.jarl),
    runs: runs.map(({ base, log, ...r }) => r),
  };
  fs.mkdirSync(o.out, { recursive: true });
  fs.writeFileSync(path.join(o.out, 'results.json'), JSON.stringify(res, null, 1) + '\n');
  fs.writeFileSync(path.join(o.out, 'results.md'), toMarkdown(res));
  const failed = runs.filter((r) => r.end.stopped);
  for (const r of failed) process.stderr.write(`${r.tool} ${r.mode ?? ''} stopped: ${r.end.stopped}\n`);
  process.stderr.write(`wrote ${path.join(o.out, 'results.md')} and results.json\n`);
  return failed.length ? 1 : 0;
}

main().then(
  (code) => {
    process.exitCode = code;
  },
  (e) => {
    process.stderr.write(`${e.stack ?? e.message}\n`);
    process.exitCode = 2;
  },
);
