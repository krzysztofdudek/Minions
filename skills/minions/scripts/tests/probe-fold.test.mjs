import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, commitFile, git, wtOf } from './helpers.mjs';

const CMD = 'node {probes}/p/either.mjs';
// one command for both pages: it passes once either page is on the target, so each card's own landing passes it
const EITHER = "import fs from 'node:fs';\nprocess.exit(fs.existsSync('about.txt') || fs.existsSync('contact.txt') ? 0 : 1);\n";

function writeEither(e) {
  const dir = path.join(e.dir, '.minions', 'probes', 'p');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'either.mjs'), EITHER);
}

function landPage(e, n, file, text) {
  const wt = wtOf(e.ok(['dispatch', String(n)]));
  commitFile(wt, file, text, `${n}: ${file}`);
  const out = e.ok(['report', `B${n}`, '--done', 'all'], { cwd: wt });
  assert.match(out, new RegExp(`^B${n} landed at `, 'm'));
  return out;
}

function standingLabels(e) {
  return e.ok(['list', 'probes']).split('\n').filter((l) => / · standing · /.test(l)).map((l) => l.split(' ')[0]);
}

test('two standing probes of one command on two done cards fold into one that guards both cards, when the next landing settles', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['add', '--tag', 'feature:work', 'about page', '--c', '[run] green', '--area', 'about', '--words', 'add an about page']);
  e.ok(['add', '--tag', 'feature:work', 'contact page', '--c', '[run] green', '--area', 'contact', '--words', 'add a contact page']);
  writeEither(e);
  assert.match(e.ok(['probe', '1', CMD]), /^P1 guards card 1: red now/m);
  assert.match(e.ok(['probe', '2', CMD]), /^P2 guards card 2: red now/m);
  landPage(e, 1, 'about.txt', 'about\n');
  const out = landPage(e, 2, 'contact.txt', 'contact\n');
  assert.match(out, /^P2 retired: P1, with the same command, guards its cards now$/m);

  assert.deepEqual(standingLabels(e), ['P1']);
  const listed = e.ok(['list', 'probes']);
  assert.match(listed, /^P1 cards 1 and 2 · standing · /m);
  assert.match(listed, /^P2 card 2 · retired · /m);
  const [p1, p2] = e.events().filter((x) => x.do === 'probe.add');
  assert.deepEqual(e.events().filter((x) => x.do === 'probe.attach').map((x) => [x.probe, x.cards]), [[p1.id, [p2.card]]]);
  assert.equal(e.events().find((x) => x.do === 'probe.retire' && x.probe === p2.id).twin, p1.id);
}));

test('a probe that guards two cards names both of them in show, list probes, the board page\'s probe list, a red landing, and the defect filed for it', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  e.ok(['set', 'probes.when', 'landing', '--words', 'w']);
  e.ok(['add', '--tag', 'release:0.5.0', 'about page', '--c', '[run] green', '--area', 'about', '--words', 'add an about page']);
  e.ok(['add', '--tag', 'release:0.4.2', 'contact page', '--c', '[run] green', '--area', 'contact', '--words', 'add a contact page']);
  e.ok(['add', 'footer', '--c', '[run] green', '--area', 'web', '--words', 'add a footer']);
  e.ok(['add', 'menu', '--c', '[run] green', '--area', 'ui', '--words', 'add a menu']);
  writeEither(e);
  e.ok(['probe', '1', CMD]);
  e.ok(['probe', '2', CMD]);
  landPage(e, 1, 'about.txt', 'about\n');
  landPage(e, 2, 'contact.txt', 'contact\n');

  assert.match(e.ok(['show', 'P1']), /^P1 guards cards 1 and 2: about page · contact page$/m);
  assert.deepEqual(e.json(['show', 'P1']).cards, [1, 2]);
  assert.match(e.ok(['list', 'probes']), /^P1 cards 1 and 2 · standing · /m);
  assert.deepEqual(e.json(['health', 'probes']).items.map((p) => [p.label, p.cards.map((c) => c.no)]), [['P1', [1, 2]]]);

  const breaks = wtOf(e.ok(['dispatch', '3']));
  git(breaks, 'rm', '-q', 'about.txt', 'contact.txt');
  git(breaks, 'commit', '-q', '-m', '3: drop both pages');
  assert.match(e.run(['report', 'B3', '--done', 'all'], { cwd: breaks }).all, /^B3 back to you: P1 \(cards 1 and 2: about page · contact page\) fails after this change; main was not touched$/m);

  git(e.dir, 'rm', '-q', 'about.txt', 'contact.txt');
  git(e.dir, 'commit', '-q', '-m', 'someone takes both pages out of main');
  const menu = wtOf(e.ok(['dispatch', '4']));
  commitFile(menu, 'menu.txt', 'menu\n', '4: menu');
  const landed = e.ok(['report', 'B4', '--done', 'all'], { cwd: menu });
  assert.match(landed, /^B4 landed at /m);
  const filed = landed.match(/^B4 not charged for P1: it is red on main by itself too \(R\d+\); filed (\d+) ready/m);
  assert.ok(filed, landed);
  const defect = e.json(['show', filed[1]]);
  assert.match(defect.title, /^main is red by itself: P1 \(cards 1 and 2: about page · contact page\) fails on \w+$/);
  assert.ok(defect.tags.includes('release:0.5.0') && defect.tags.includes('release:0.4.2'), `the defect carries the release tags of both cards: ${defect.tags}`);
}));
