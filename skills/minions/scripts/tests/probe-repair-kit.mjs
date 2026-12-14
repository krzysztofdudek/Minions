import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { script, commitFile, wtOf } from './helpers.mjs';
import { readBoard } from '../lib/boards.mjs';
import { tamperedFile } from '../lib/probes.mjs';

export const SAYS = (word) => `import fs from 'node:fs';\nlet t = '';\ntry { t = fs.readFileSync('about.txt', 'utf8'); } catch {}\nprocess.exit(t.includes('${word}') ? 0 : 1);\n`;

export function writeFile(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

export function probeFile(e) {
  return path.join(e.dir, '.minions', 'probes', 'p', 'about.mjs');
}

export function standingAbout(e) {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  e.ok(['add', '--tag', 'feature:work', 'about page', '--c', '[run] green', '--area', 'about', '--words', 'add an about page']);
  writeFile(probeFile(e), SAYS('version one'));
  assert.match(e.ok(['probe', '1', 'node {probes}/p/about.mjs']), /^P1 guards card 1: red now/m);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'about.txt', 'version one\n', '1: about page');
  assert.match(e.ok(['report', 'B1', '--done', 'all'], { cwd: wt }), /^B1 landed at /m);
  e.ok(['add', '--tag', 'feature:work', 'the about page says version two', '--c', '[run] green', '--class', 'critical', '--area', 'about', '--words', 'it says version two now']);
}

export function inbox(e, label, data) {
  const dir = path.join(e.dir, '.minions', 'local', 'inbox');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${label}.json`), JSON.stringify(data));
}

export function tampered(e) {
  const [p] = [...readBoard(e.dir).probes.values()];
  return tamperedFile(e.dir, p);
}

export function reportInPlace(e, text) {
  writeFile(probeFile(e), SAYS(text));
  const wt = wtOf(e.ok(['dispatch', '2']));
  commitFile(wt, 'about.txt', `${text}\n`, `2: ${text}`);
  const cards = { 2: { state: 'done', proof: 'about.txt' } };
  assert.match(e.ok(['report', 'B2', '-'], { cwd: wt, input: JSON.stringify({ cards }) }), /^B2 reported: waits for a review/m);
}
