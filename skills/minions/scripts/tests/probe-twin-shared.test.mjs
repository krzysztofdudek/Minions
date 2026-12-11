import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { withEnv, script, commitFile, git, wtOf, codeOf } from './helpers.mjs';
import { writeFile, inbox } from './probe-twin-kit.mjs';

const says = (name, word) => `import fs from 'node:fs';\nlet t = '';\ntry { t = fs.readFileSync('${name}', 'utf8'); } catch {}\nprocess.exit(t.includes('${word}') ? 0 : 1);\n`;

function landPage(e, n, file, text) {
  const wt = wtOf(e.ok(['dispatch', String(n)]));
  commitFile(wt, file, text, `${n}: ${file}`);
  assert.match(e.ok(['report', `B${n}`, '--done', 'all'], { cwd: wt }), new RegExp(`^B${n} landed at `, 'm'));
}

// two pages, each guarded by a standing probe of its own
function twoPages(e) {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['add', '--tag', 'feature:work', 'about page', '--c', '[run] green', '--area', 'about', '--words', 'add an about page']);
  e.ok(['add', '--tag', 'feature:work', 'contact page', '--c', '[run] green', '--area', 'contact', '--words', 'add a contact page']);
  writeFile(path.join(e.dir, '.minions', 'probes', 'p', 'about.mjs'), says('about.txt', 'version one'));
  writeFile(path.join(e.dir, '.minions', 'probes', 'p', 'contact.mjs'), says('contact.txt', 'contact'));
  assert.match(e.ok(['probe', '1', 'node {probes}/p/about.mjs']), /^P1 guards card 1: red now/m);
  assert.match(e.ok(['probe', '2', 'node {probes}/p/contact.mjs']), /^P2 guards card 2: red now/m);
  landPage(e, 1, 'about.txt', 'version one\n');
  landPage(e, 2, 'contact.txt', 'contact\n');
}

function judgeAndLand(e, label) {
  const sent = e.ok(['review', label]);
  inbox(e, sent.match(/\bV\d+\b/)[0], { findings: [], covered: 'the twins the batch names', not_covered: 'nothing' });
  return e.ok(['verdict', sent.match(/\bV\d+\b/)[0], '--code', codeOf(sent)]);
}

function standingLabels(e) {
  return e.ok(['list', 'probes']).split('\n').filter((l) => / · standing · /.test(l)).map((l) => l.split(' ')[0]);
}

function report(e, wt, label, cards, twins) {
  return e.ok(['report', label, '-'], { cwd: wt, input: JSON.stringify({ cards, probe_twins: twins }) });
}

test('a twin command for two old probes lands as one standing probe that guards both cards', withEnv({}, (e) => {
  twoPages(e);
  e.ok(['add', '--tag', 'feature:work', 'the pages say version two', '--c', '[run] green', '--area', 'about', '--words', 'they say version two now']);
  const before = git(e.dir, 'rev-parse', 'HEAD');
  const wt = wtOf(e.ok(['dispatch', '3']));
  commitFile(wt, 'version.txt', 'version two\n', '3: version two');
  const check = path.join(e.base, 'handed', 'version.mjs');
  writeFile(check, says('version.txt', 'version two'));
  const cmd = 'node {probes}/B3/version.mjs';
  const twins = [1, 2].map((n) => ({ replaces: `P${n}`, cmd, files: [check], at: before, why: 'the pages say version two now' }));
  assert.match(report(e, wt, 'B3', { 3: { state: 'done', proof: 'version.txt' } }, twins), /^B3 reported: waits for a review/m);
  const out = judgeAndLand(e, 'B3');
  assert.match(out, /^B3 landed at /m);
  assert.match(out, /^P1 retired: its twin P3 guards card 1 now$/m);
  assert.match(out, /^P2 retired: its twin P3 guards card 2 now$/m);

  const events = e.events();
  const added = events.filter((x) => x.do === 'probe.add' && x.cmd === cmd);
  assert.equal(added.length, 1);
  const contact = events.find((x) => x.do === 'probe.add' && x.cmd === 'node {probes}/p/contact.mjs');
  assert.deepEqual(events.filter((x) => x.do === 'probe.attach').map((x) => [x.probe, x.cards]), [[added[0].id, [contact.card]]]);
  assert.deepEqual(standingLabels(e), ['P3']);
}));

test('a twin for a probe another twin already replaced adds no probe', withEnv({}, (e) => {
  twoPages(e);
  e.ok(['add', '--tag', 'feature:work', 'the pages say version two', '--c', '[run] green', '--area', 'about', '--words', 'they say version two now']);
  e.ok(['add', '--tag', 'feature:work', 'the about page says version four', '--c', '[run] green', '--area', 'versions', '--words', 'it says version four now']);
  const before = git(e.dir, 'rev-parse', 'HEAD');
  const two = wtOf(e.ok(['dispatch', '3']));
  commitFile(two, 'version.txt', 'version two\n', '3: version two');
  const four = wtOf(e.ok(['dispatch', '4']));
  commitFile(four, 'four.txt', 'version four\n', '4: version four');
  const checkTwo = path.join(e.base, 'handed', 'version.mjs');
  writeFile(checkTwo, says('version.txt', 'version two'));
  const checkFour = path.join(e.base, 'handed', 'four.mjs');
  writeFile(checkFour, says('four.txt', 'version four'));
  assert.match(report(e, two, 'B3', { 3: { state: 'done', proof: 'version.txt' } }, [{ replaces: 'P1', cmd: 'node {probes}/B3/version.mjs', files: [checkTwo], at: before, why: 'the pages say version two now' }]), /^B3 reported: waits for a review/m);
  assert.match(report(e, four, 'B4', { 4: { state: 'done', proof: 'four.txt' } }, [{ replaces: 'P1', cmd: 'node {probes}/B4/four.mjs', files: [checkFour], at: before, why: 'the about page says version four now' }]), /^B4 reported: waits for a review/m);
  assert.match(judgeAndLand(e, 'B3'), /^B3 landed at /m);
  const out = judgeAndLand(e, 'B4');
  assert.match(out, /^B4 landed at /m);
  assert.match(out, /^P1 was retired already, for its twin P3: no twin is added$/m);

  const events = e.events();
  assert.equal(events.filter((x) => x.do === 'probe.add' && x.cmd === 'node {probes}/B4/four.mjs').length, 0);
  assert.deepEqual(standingLabels(e), ['P2', 'P3']);
}));

test('reverting the batch that joined two pages to one probe brings both old probes back and takes the second page off that probe', withEnv({}, (e) => {
  twoPages(e);
  e.ok(['add', '--tag', 'feature:work', 'the pages say version two', '--c', '[run] green', '--area', 'about', '--words', 'they say version two now']);
  const before = git(e.dir, 'rev-parse', 'HEAD');
  const wt = wtOf(e.ok(['dispatch', '3']));
  commitFile(wt, 'version.txt', 'version two\n', '3: version two');
  const check = path.join(e.base, 'handed', 'version.mjs');
  writeFile(check, says('version.txt', 'version two'));
  const twins = [1, 2].map((n) => ({ replaces: `P${n}`, cmd: 'node {probes}/B3/version.mjs', files: [check], at: before, why: 'the pages say version two now' }));
  report(e, wt, 'B3', { 3: { state: 'done', proof: 'version.txt' } }, twins);
  assert.match(judgeAndLand(e, 'B3'), /^B3 landed at /m);
  assert.deepEqual(standingLabels(e), ['P3']);

  const out = e.ok(['revert', 'B3', '--why', 'not wanted']);
  assert.match(out, /^P1 guards card 1 again: its twin P3 is retired$/m);
  assert.match(out, /^P2 guards card 2 again: card 2 leaves P3$/m);
  assert.deepEqual(standingLabels(e), ['P1', 'P2']);
  assert.equal(e.events().filter((x) => x.do === 'probe.detach').length, 1);
}));

test('reverting a batch that joined a page to a probe an earlier batch made takes the page off that probe and leaves the probe for its own page', withEnv({}, (e) => {
  twoPages(e);
  e.ok(['add', '--tag', 'feature:work', 'the pages say version two', '--c', '[run] green', '--area', 'about', '--words', 'they say version two now']);
  e.ok(['add', '--tag', 'feature:work', 'the contact page says version two', '--c', '[run] green', '--area', 'contact', '--words', 'it says version two now']);
  const before = git(e.dir, 'rev-parse', 'HEAD');
  const first = wtOf(e.ok(['dispatch', '3']));
  commitFile(first, 'version.txt', 'version two\n', '3: version two');
  const check = path.join(e.base, 'handed', 'version.mjs');
  writeFile(check, says('version.txt', 'version two'));
  report(e, first, 'B3', { 3: { state: 'done', proof: 'version.txt' } }, [{ replaces: 'P1', cmd: 'node {probes}/B3/version.mjs', files: [check], at: before, why: 'the pages say version two now' }]);
  assert.match(judgeAndLand(e, 'B3'), /^B3 landed at /m);

  const second = wtOf(e.ok(['dispatch', '4']));
  commitFile(second, 'contact.txt', 'version two\n', '4: contact version two');
  assert.match(report(e, second, 'B4', { 4: { state: 'done', proof: 'contact.txt' } }, [{ replaces: 'P2', cmd: 'node {probes}/B3/version.mjs', files: [], at: before, why: 'the contact page says version two now' }]), /^B4 reported: waits for a review/m);
  const out = judgeAndLand(e, 'B4');
  assert.match(out, /^B4 landed at /m);
  assert.match(out, /^P2 retired: its twin P3 guards card 2 now$/m);
  assert.deepEqual(standingLabels(e), ['P3']);

  const reverted = e.ok(['revert', 'B4', '--why', 'not wanted']);
  assert.match(reverted, /^P2 guards card 2 again: card 2 leaves P3$/m);
  assert.deepEqual(standingLabels(e), ['P2', 'P3']);
}));
