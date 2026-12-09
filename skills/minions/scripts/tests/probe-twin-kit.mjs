import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { script, commitFile, git, wtOf, codeOf } from './helpers.mjs';

// The CI stops a test file that runs longer than 15 minutes (see .github/workflows/ci.yml). These three files divide the probe twin tests so that each stays under half of that. Merged into one, the tests took 807 to 886 seconds on Windows.

export const SAYS = (word) => `import fs from 'node:fs';\nlet t = '';\ntry { t = fs.readFileSync('about.txt', 'utf8'); } catch {}\nprocess.exit(t.includes('${word}') ? 0 : 1);\n`;

export function writeFile(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

export function inbox(e, label, data) {
  writeFile(path.join(e.dir, '.minions', 'local', 'inbox', `${label}.json`), JSON.stringify(data));
}

export function standingAbout(e, cls = 'critical') {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['add', '--tag', 'feature:work', 'about page', '--c', '[run] green', '--area', 'about', '--words', 'add an about page']);
  writeFile(path.join(e.dir, '.minions', 'probes', 'p', 'about.mjs'), SAYS('version one'));
  assert.match(e.ok(['probe', '1', 'node {probes}/p/about.mjs']), /^P1 guards card 1: red now/m);
  const before = git(e.dir, 'rev-parse', 'HEAD');
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'about.txt', 'version one\n', '1: about page');
  assert.match(e.ok(['report', 'B1', '--done', 'all'], { cwd: wt }), /^B1 landed at /m);
  e.ok(['add', '--tag', 'feature:work', 'the about page says version two', '--c', '[run] green', '--class', cls, '--area', 'about', '--words', 'it says version two now']);
  return before;
}

export function faultyProbe(e, { landed = false, here = false, start = () => e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]) } = {}) {
  start();
  e.ok(['add', '--tag', 'feature:work', 'about page', '--c', '[run] green', '--class', 'routine', '--words', 'add an about page']);
  writeFile(path.join(e.dir, '.minions', 'probes', 'p', 'about.mjs'), 'process.exit(1)\n');
  assert.match(e.ok(['probe', '1', 'node {probes}/p/about.mjs']), /^P1 guards card 1: red now/m);
  const before = git(e.dir, 'rev-parse', 'HEAD');
  if (landed) commitFile(e.dir, 'about.txt', 'about us\n', 'about page');
  if (landed && git(e.dir, 'remote')) git(e.dir, 'push', '-q', 'origin', 'main');
  const opened = e.ok(['dispatch', '1', ...(here ? ['--here'] : [])]);
  const wt = here ? e.dir : wtOf(opened);
  writeFile(path.join(e.dir, '.minions', 'probes', 'B1', 'about.mjs'), SAYS('about us'));
  const twin = { replaces: 'P1', cmd: 'node {probes}/B1/about.mjs', files: [path.join(e.dir, '.minions', 'probes', 'B1', 'about.mjs')], at: before, why: 'the old one exits 1 whatever the page says' };
  const report = (twins, cards = { 1: { state: 'done', proof: 'about.txt' } }) => e.run(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards, probe_twins: twins }) });
  return { before, wt, twin, report };
}

export function otherLands(e) {
  e.ok(['add', '--tag', 'feature:work', 'a contact page', '--c', '[run] green', '--area', 'contact', '--words', 'add a contact page']);
  const wt = wtOf(e.ok(['dispatch', '2']));
  commitFile(wt, 'other.txt', 'other\n', 'contact page');
  assert.match(e.ok(['report', 'B2', '--done', 'all'], { cwd: wt }), /^B2 landed at /m);
}

export function judge(e, label, findings = []) {
  const r = e.ok(['review', 'B1']);
  const brief = e.ok(['brief', label]);
  inbox(e, label, { findings, covered: 'the replaced probe', not_covered: 'nothing' });
  return { brief, out: e.ok(['verdict', label, '--code', codeOf(r)]) };
}
