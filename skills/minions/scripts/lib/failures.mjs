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

// the failing tests a run names, each line made comparable across checkouts, machines and timings; empty when the output names none
export function failuresOf(root, run) {
  const out = new Set();
  if (!run) return out;
  for (const raw of outputOf(root, run).split('\n')) {
    const line = raw.replace(/\x1b\[[0-9;]*[A-Za-z]/g, '').trim();
    if (FAILING.some((re) => re.test(line))) out.add(normal(line));
  }
  return out;
}
