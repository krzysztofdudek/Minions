import fs from 'node:fs';
import { runLogFile } from './carried.mjs';

// the lines by which common test runners name a failing test: TAP, node's spec reporter, Jest and Vitest, Mocha, pytest, Go, cargo
const FAILING = [
  /^not ok\b/,
  /^[✖✗✕×❌]\s/,
  /^FAIL\s/,
  /^--- FAIL:/,
  /^(FAILED|ERROR)\s/,
  /^\d+\) \S/,
  /^test .+ \.\.\. FAILED$/,
];

function normal(line) {
  return line
    .replace(/\x1b\[[0-9;]*[A-Za-z]/g, '')
    .trim()
    .replace(/^not ok \d+\s*(- )?/, 'not ok ')
    .replace(/^\d+\) /, ') ')
    .replace(/\s*\(\d+(\.\d+)?\s*(ms|s)\)$/, '')
    .replace(/\s+\d+(\.\d+)?\s*(ms|s)$/, '')
    .replace(/(?:[A-Za-z]:)?(?:[\\/][^\s\\/:'"()]+)+[\\/]([^\s\\/:'"()]+)/g, '$1')
    .replace(/\s+/g, ' ');
}

function outputOf(root, run) {
  const file = runLogFile(root, run);
  if (file) {
    try {
      return fs.readFileSync(file, 'utf8');
    } catch {}
  }
  return run.tail ?? '';
}

// the failing tests an output names, each line made comparable across checkouts, machines and timings
export function failingLines(output) {
  const out = new Set();
  for (const raw of output.split('\n')) {
    const line = raw.replace(/\x1b\[[0-9;]*[A-Za-z]/g, '').trim();
    if (FAILING.some((re) => re.test(line))) out.add(normal(line));
  }
  return [...out];
}

// those of a run: as its record keeps them, which outlives its log; empty when the output names none
export function failuresOf(root, run) {
  if (!run) return new Set();
  return new Set(run.failing ?? failingLines(outputOf(root, run)));
}
