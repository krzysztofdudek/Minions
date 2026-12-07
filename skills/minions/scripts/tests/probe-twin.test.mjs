import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, commitFile, git, wtOf, codeOf } from './helpers.mjs';

const SAYS = (word) => `import fs from 'node:fs';\nlet t = '';\ntry { t = fs.readFileSync('about.txt', 'utf8'); } catch {}\nprocess.exit(t.includes('${word}') ? 0 : 1);\n`;

function writeFile(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

function inbox(e, label, data) {
  writeFile(path.join(e.dir, '.minions', 'local', 'inbox', `${label}.json`), JSON.stringify(data));
}

function standingAbout(e) {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  e.ok(['add', 'about page', '--c', '[run] green', '--area', 'about', '--words', 'add an about page']);
  writeFile(path.join(e.dir, '.minions', 'probes', 'p', 'about.mjs'), SAYS('version one'));
  assert.match(e.ok(['probe', '1', 'node {probes}/p/about.mjs']), /^P1 guards card 1: red now/m);
  const before = git(e.dir, 'rev-parse', 'HEAD');
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'about.txt', 'version one\n', '1: about page');
  assert.match(e.ok(['report', 'B1', '--done', 'all'], { cwd: wt }), /^B1 landed at /m);
  e.ok(['add', 'the about page says version two', '--c', '[run] green', '--class', 'critical', '--area', 'about', '--words', 'it says version two now']);
  return before;
}

test('a worker replaces a standing probe its card deliberately changes: the batch lands with the probe retired and its twin standing, without a lead, and the review lists the replacement', withEnv({}, (e) => {
  const before = standingAbout(e);
  const wt = wtOf(e.ok(['dispatch', '2']));
  const brief = e.ok(['brief', 'B2']);
  assert.match(brief, /The same for a standing probe whose act your cards deliberately change: write its twin/);
  assert.ok(brief.includes(`written in ${path.join(e.dir, '.minions', 'probes', 'B2')}${path.sep} and named in the command as {probes}/B2/<its file name>`));
  assert.match(brief, /Never touch a probe your cards do not change\./);
  commitFile(wt, 'about.txt', 'version two\n', '2: version two');
  const twinFile = path.join(e.base, 'handed', 'about-two.mjs');
  writeFile(twinFile, SAYS('version two'));
  const cards = { 2: { state: 'done', proof: 'about.txt' } };
  const twin = { replaces: 'P1', cmd: 'node {probes}/B2/about-two.mjs', files: [twinFile], at: before, why: 'the page says version two now' };

  const passing = e.run(['report', 'B2', '-'], { cwd: wt, input: JSON.stringify({ cards, probe_twins: [{ ...twin, at: git(e.dir, 'rev-parse', 'HEAD'), cmd: script(e, 'pass.mjs', 'process.exit(0)\n'), files: [] }] }) });
  assert.equal(passing.code, 1);
  assert.match(passing.err, /the twin of P1 passes at \w+ too \(R\d+\): it shows nothing there; nothing is recorded/);
  const own = e.run(['report', 'B2', '-'], { cwd: wt, input: JSON.stringify({ cards, probe_twins: [{ ...twin, replaces: 'P9' }] }) });
  assert.match(own.err, /probe twin entry 1: replaces names a probe that exists, as P<n>, got "P9"/);
  assert.equal(e.json(['show', 'B2']).state, 'open');

  assert.match(e.ok(['report', 'B2', '-'], { cwd: wt, input: JSON.stringify({ cards, probe_twins: [twin] }) }), /^B2 reported: waits for a review/m);
  const r = e.ok(['review', 'B2']);
  const vb = e.ok(['brief', 'V1']);
  assert.match(vb, /Probe replacements the worker reported, each to judge \(1\):\n- P1 \(card 1: about page\) `node \{probes\}\/p\/about\.mjs` retired for its twin `node \{probes\}\/B2\/about-two\.mjs` \(B2\): red at \w+ \(R\d+\), green on the tip; why: the page says version two now/);
  assert.match(vb, /Probe replacements: judge each one listed under What the tool saw/);
  assert.match(vb, /Name each replacement you judged in "covered"\./);
  inbox(e, 'V1', { findings: [], covered: 'the twin guards what the page says', not_covered: 'nothing' });
  const out = e.ok(['verdict', 'V1', '--code', codeOf(r)]);
  assert.match(out, /^B2 landed at /m);
  assert.match(out, /^P1 retired: its twin P2 guards card 1 now$/m);

  const events = e.events();
  assert.ok(!events.some((x) => x.do === 'lead.open'));
  const retire = events.find((x) => x.do === 'probe.retire');
  assert.match(retire.why, /^replaced by its twin P2 in B2: the page says version two now$/);
  const add = events.filter((x) => x.do === 'probe.add').at(-1);
  assert.equal(add.files[0].path, 'B2/about-two.mjs');
  assert.equal(add.at, before);
  const runs = events.filter((x) => x.do === 'run');
  const red = runs.find((x) => x.id === add.run);
  assert.equal(red.commit, before);
  assert.notEqual(red.exit, 0);
  const landed = git(e.dir, 'rev-parse', 'main');
  const green = runs.find((x) => x.id === add.green);
  assert.equal(green.commit, landed);
  assert.equal(green.exit, 0);
  const probes = e.json(['health', 'probes']).items;
  assert.deepEqual(probes.map((p) => [p.label, p.state]), [['P2', 'green']]);
}));

test('a standing probe a batch turns red without naming a twin still sends the batch back', withEnv({}, (e) => {
  standingAbout(e);
  e.ok(['set', 'review.critical', 'none', '--words', 'no review here']);
  const wt = wtOf(e.ok(['dispatch', '2']));
  commitFile(wt, 'about.txt', 'version two\n', '2: version two');
  const back = e.run(['report', 'B2', '--done', 'all'], { cwd: wt });
  assert.match(back.all, /^B2 back to you: P1 \(card 1: about page\) fails after this change/m);
  assert.match(e.ok(['brief', 'B2']), /P1 fails after this change; when your cards deliberately change what it guards, replace it \(rule 2\)/);
  assert.ok(!e.events().some((x) => x.do === 'probe.retire'));
}));

test('reverting a batch that replaced a standing probe brings the probe back and retires its twin', withEnv({}, (e) => {
  const before = standingAbout(e);
  const wt = wtOf(e.ok(['dispatch', '2']));
  commitFile(wt, 'about.txt', 'version two\n', '2: version two');
  const twinFile = path.join(e.base, 'handed', 'about-two.mjs');
  writeFile(twinFile, SAYS('version two'));
  const cards = { 2: { state: 'done', proof: 'about.txt' } };
  const twin = { replaces: 'P1', cmd: 'node {probes}/B2/about-two.mjs', files: [twinFile], at: before, why: 'the page says version two now' };
  assert.match(e.ok(['report', 'B2', '-'], { cwd: wt, input: JSON.stringify({ cards, probe_twins: [twin] }) }), /^B2 reported: waits for a review/m);
  const r = e.ok(['review', 'B2']);
  inbox(e, 'V1', { findings: [], covered: 'the twin guards what the page says', not_covered: 'nothing' });
  assert.match(e.ok(['verdict', 'V1', '--code', codeOf(r)]), /^B2 landed at /m);
  const landed = e.ok(['list', 'probes']).split('\n');
  assert.match(landed.find((l) => l.startsWith('P1 ')), /^P1 card 1 · retired · /);

  const out = e.ok(['revert', 'B2', '--why', 'not wanted']);
  assert.match(out, /^P1 guards card 1 again: its twin P2 is retired$/m);
  const probes = e.ok(['list', 'probes']).split('\n');
  assert.match(probes.find((l) => l.startsWith('P1 ')), /^P1 card 1 · standing · /);
  assert.match(probes.find((l) => l.startsWith('P2 ')), /^P2 card 1 · retired · /);
  assert.equal(e.events().filter((x) => x.do === 'probe.unretire').length, 1);
}));
