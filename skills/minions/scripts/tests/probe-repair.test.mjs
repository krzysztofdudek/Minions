import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, commitFile, wtOf } from './helpers.mjs';

const SAYS = (word) => `import fs from 'node:fs';\nlet t = '';\ntry { t = fs.readFileSync('about.txt', 'utf8'); } catch {}\nprocess.exit(t.includes('${word}') ? 0 : 1);\n`;

function writeFile(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

function probeFile(e) {
  return path.join(e.dir, '.minions', 'probes', 'p', 'about.mjs');
}

function keptTexts(e) {
  const dir = path.join(e.dir, '.minions', 'local', 'probe-texts');
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).map((f) => fs.readFileSync(path.join(dir, f), 'utf8'));
}

function standingAbout(e) {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  e.ok(['add', '--tag', 'feature:work', 'about page', '--c', '[run] green', '--area', 'about', '--words', 'add an about page']);
  writeFile(probeFile(e), SAYS('version one'));
  assert.match(e.ok(['probe', '1', 'node {probes}/p/about.mjs']), /^P1 guards card 1: red now/m);
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'about.txt', 'version one\n', '1: about page');
  assert.match(e.ok(['report', 'B1', '--done', 'all'], { cwd: wt }), /^B1 landed at /m);
  e.ok(['add', '--tag', 'feature:work', 'the about page says version two', '--c', '[run] green', '--class', 'critical', '--area', 'about', '--words', 'it says version two now']);
}

test('a standing probe repaired in place: the text it was recorded with is kept, and the review of the batch that sees the change shows it and the new text', withEnv({}, (e) => {
  standingAbout(e);
  assert.ok(keptTexts(e).some((t) => t.includes('version one')), 'the text recorded with the probe is kept under the record');
  writeFile(probeFile(e), SAYS('version two'));
  const wt = wtOf(e.ok(['dispatch', '2']));
  commitFile(wt, 'about.txt', 'version two\n', '2: version two');
  const cards = { 2: { state: 'done', proof: 'about.txt' } };
  assert.match(e.ok(['report', 'B2', '-'], { cwd: wt, input: JSON.stringify({ cards }) }), /^B2 reported: waits for a review/m);
  e.ok(['review', 'B2']);
  const vb = e.ok(['brief', 'V1']);
  assert.match(vb, /^Standing probes changed in place, each to judge \(1\):$/m);
  assert.match(vb, /^- P1 \(card 1\) `node \{probes\}\/p\/about\.mjs`, file p\/about\.mjs, changed in place and seen by B2: recorded ".*version one.*"; now ".*version two.*"$/m);
  assert.ok(keptTexts(e).some((t) => t.includes('version two')), 'the new text is kept too');
}));

test('a standing probe left as it was leaves nothing for the review to judge', withEnv({}, (e) => {
  standingAbout(e);
  const wt = wtOf(e.ok(['dispatch', '2']));
  commitFile(wt, 'about.txt', 'version two\n', '2: version two');
  const cards = { 2: { state: 'done', proof: 'about.txt' } };
  e.ok(['report', 'B2', '-'], { cwd: wt, input: JSON.stringify({ cards }) });
  e.ok(['review', 'B2']);
  assert.doesNotMatch(e.ok(['brief', 'V1']), /Standing probes changed in place/);
}));
