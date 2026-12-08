import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, commitFile, git, wtOf, codeOf } from './helpers.mjs';
import { tick, of } from './engine-kit.mjs';
import { prBoard, forgeTakes } from './deliver-pr-kit.mjs';
import { fold, twinsOf } from '../lib/state.mjs';

const SAYS = (word) => `import fs from 'node:fs';\nlet t = '';\ntry { t = fs.readFileSync('about.txt', 'utf8'); } catch {}\nprocess.exit(t.includes('${word}') ? 0 : 1);\n`;

const HAS = (expr) => `import fs from 'node:fs';\nconst has = (f, w = '') => { try { return fs.readFileSync(f, 'utf8').includes(w); } catch { return false; } };\nprocess.exit(${expr} ? 0 : 1);\n`;

function writeFile(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

function inbox(e, label, data) {
  writeFile(path.join(e.dir, '.minions', 'local', 'inbox', `${label}.json`), JSON.stringify(data));
}

function standingAbout(e, cls = 'critical') {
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

  const passFile = path.join(e.base, 'handed', 'pass.mjs');
  writeFile(passFile, 'process.exit(0)\n');
  const passing = e.run(['report', 'B2', '-'], { cwd: wt, input: JSON.stringify({ cards, probe_twins: [{ ...twin, at: git(e.dir, 'rev-parse', 'HEAD'), cmd: 'node {probes}/B2/pass.mjs', files: [passFile] }] }) });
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
  e.ok(['set', 'probes.when', 'landing', '--words', 'the standing probes guard every landing']);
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

test('an owner\'s answer to a doubt about a probe replacement that a revert undid does not cover the next replacement of that probe', withEnv({}, (e) => {
  const before = standingAbout(e);
  e.ok(['set', 'review.clears', 'on', '--words', 'reviewers clear changes']);
  const wt2 = wtOf(e.ok(['dispatch', '2']));
  commitFile(wt2, 'about.txt', 'version two\n', '2: version two');
  const twoFile = path.join(e.base, 'handed', 'about-two.mjs');
  writeFile(twoFile, SAYS('version two'));
  const twin2 = { replaces: 'P1', cmd: 'node {probes}/B2/about-two.mjs', files: [twoFile], at: before, why: 'the page says version two now' };
  assert.match(e.ok(['report', 'B2', '-'], { cwd: wt2, input: JSON.stringify({ cards: { 2: { state: 'done', proof: 'about.txt' } }, probe_twins: [twin2] }) }), /^B2 reported: waits for a review/m);
  const r2 = e.ok(['review', 'B2']);
  inbox(e, r2.match(/\bV\d+\b/)[0], { findings: [], covered: 'the twin guards what the page says', not_covered: 'nothing' });
  assert.match(e.ok(['verdict', r2.match(/\bV\d+\b/)[0], '--code', codeOf(r2)]), /^B2 landed at /m);
  const atTwo = git(e.dir, 'rev-parse', 'HEAD');

  const d = e.ok(['review', '--debt']);
  const debt = d.match(/\bV\d+\b/)[0];
  inbox(e, debt, { findings: [], covered: 'all of it', not_covered: 'nothing', flags: [{ flag: 'P1', doubt: 'The twin checks a line the card does not name.' }] });
  assert.match(e.ok(['verdict', debt, '--code', codeOf(d)]), /doubts P1 to the lead \(L1\)$/m);
  e.ok(['ask', 'Keep the twin that checks the page text?', '--context', 'The first check of the page was taken out when the card changed the page.', '--option', 'keep the twin => the page is checked as it says now', '--option', 'restore the first check => a card puts it back', '--recommend', '1', '--because', 'the card changes what the page says on purpose', '--meanwhile', '1', '--act', '2 restore P1']);
  e.ok(['lead', 'L1', '--asked', 'Q1', '--note', 'the twin']);
  e.ok(['answer', 'Q1', 'keep the twin', '--words', 'keep the twin']);
  const answered = e.json(['health', 'protection']).items.find((x) => x.label === 'P1');
  assert.equal(answered.answered.question, 'Q1');

  assert.match(e.ok(['revert', 'B2', '--why', 'not wanted']), /^P1 guards card 1 again: its twin P2 is retired$/m);
  e.ok(['add', '--tag', 'feature:work', 'the about page says version three', '--c', '[run] green', '--class', 'critical', '--area', 'about', '--words', 'it says version three now']);
  const wt3 = wtOf(e.ok(['dispatch', '3']));
  commitFile(wt3, 'about.txt', 'version three\n', '3: version three');
  const threeFile = path.join(e.base, 'handed', 'about-three.mjs');
  writeFile(threeFile, SAYS('version three'));
  const twin3 = { replaces: 'P1', cmd: 'node {probes}/B3/about-three.mjs', files: [threeFile], at: atTwo, why: 'the page says version three now' };
  assert.match(e.ok(['report', 'B3', '-'], { cwd: wt3, input: JSON.stringify({ cards: { 3: { state: 'done', proof: 'about.txt' } }, probe_twins: [twin3] }) }), /^B3 reported: waits for a review/m);
  const r3 = e.ok(['review', 'B3']);
  inbox(e, r3.match(/\bV\d+\b/)[0], { findings: [], covered: 'the twin guards what the page says', not_covered: 'nothing' });
  assert.match(e.ok(['verdict', r3.match(/\bV\d+\b/)[0], '--code', codeOf(r3)]), /^B3 landed at /m);

  const item = e.json(['health', 'protection']).items.find((x) => x.label === 'P1');
  assert.equal(item.answered, null, 'the answer to the doubt about the undone replacement covers the new one');
  const again = e.ok(['review', '--debt']);
  assert.match(e.ok(['brief', again.match(/\bV\d+\b/)[0], '--code', codeOf(again)]), /\bP1\b/);
}));

test('a revert does not run the probe it brings back while that probe\'s card waits in Ready', withEnv({}, (e) => {
  const before = standingAbout(e);
  const wt = wtOf(e.ok(['dispatch', '2']));
  commitFile(wt, 'banner.txt', 'a banner\n', '2: banner');
  const twinFile = path.join(e.base, 'handed', 'about-one.mjs');
  writeFile(twinFile, SAYS('version one'));
  const cards = { 2: { state: 'done', proof: 'banner.txt' } };
  const twin = { replaces: 'P1', cmd: 'node {probes}/B2/about-one.mjs', files: [twinFile], at: before, why: 'the page still says version one' };
  assert.match(e.ok(['report', 'B2', '-'], { cwd: wt, input: JSON.stringify({ cards, probe_twins: [twin] }) }), /^B2 reported: waits for a review/m);
  const r = e.ok(['review', 'B2']);
  inbox(e, 'V1', { findings: [], covered: 'the twin guards what the page says', not_covered: 'nothing' });
  assert.match(e.ok(['verdict', 'V1', '--code', codeOf(r)]), /^B2 landed at /m);
  assert.match(e.ok(['revert', 'B1', '--why', 'not wanted']), /^B1 reverted at /m);
  assert.equal(e.json(['show', '1']).column, 'ready');

  assert.match(e.ok(['revert', 'B2', '--why', 'not wanted either']), /^P1 guards card 1 again: its twin P2 is retired$/m);
  const probes = e.ok(['list', 'probes']).split('\n');
  assert.doesNotMatch(probes.find((l) => l.startsWith('P1 ')), / · retired/);
  assert.match(probes.find((l) => l.startsWith('P2 ')), /^P2 card 1 · retired · /);
}));

test('a batch that replaces another card\'s standing probe waits for a reviewer before it lands, in the default mode too, when its own card is not critical', withEnv({}, (e) => {
  const before = standingAbout(e, 'standard');
  const wt = wtOf(e.ok(['dispatch', '2']));
  commitFile(wt, 'about.txt', 'version two\n', '2: version two');
  const twinFile = path.join(e.base, 'handed', 'about-two.mjs');
  writeFile(twinFile, SAYS('version two'));
  const twin = { replaces: 'P1', cmd: 'node {probes}/B2/about-two.mjs', files: [twinFile], at: before, why: 'the page says version two now' };
  assert.match(e.ok(['report', 'B2', '-'], { cwd: wt, input: JSON.stringify({ cards: { 2: { state: 'done', proof: 'about.txt' } }, probe_twins: [twin] }) }), /^B2 reported: waits for a review/m);
  const refused = e.run(['land', 'B2']);
  assert.equal(refused.code, 1);
  assert.match(refused.err, /B2 needs a review before it lands/);
  const r = e.ok(['review', 'B2']);
  assert.match(e.ok(['brief', 'V1']), /Probe replacements the worker reported, each to judge \(1\):/);
  inbox(e, 'V1', { findings: [], covered: 'the twin guards what the page says', not_covered: 'nothing' });
  const out = e.ok(['verdict', 'V1', '--code', codeOf(r)]);
  assert.match(out, /^B2 landed at /m);
  assert.match(out, /^P1 retired: its twin P2 guards card 1 now$/m);
}));

// the record as it was written when such a batch landed without a review: its last report names the twin, its landing no requirement
function landedBeforeTheRule(e, label, at) {
  const id = of(e, 'batch.open').find((x) => `B${x.no}` === label).id;
  const probe = of(e, 'probe.add')[0].id;
  const last = of(e, 'batch.report').filter((x) => x.batch === id).at(-1).id;
  const dir = path.join(e.dir, '.minions', 'events');
  let changed = 0;
  for (const name of fs.readdirSync(dir).filter((x) => x.endsWith('.jsonl'))) {
    const file = path.join(dir, name);
    const lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => {
      const x = JSON.parse(l);
      if (x.id === last) x.probe_twins = [{ probe, cmd: `node {probes}/${label}/about.mjs`, files: [], at, why: 'the page says more now' }];
      else if (x.do === 'batch.land' && x.batch === id) {
        assert.ok(x.req, 'a landing records its requirement');
        delete x.req;
      } else return l;
      changed++;
      return JSON.stringify(x);
    });
    fs.writeFileSync(file, `${lines.join('\n')}\n`);
  }
  assert.equal(changed, 2);
}

test('a batch that replaced another card\'s probe and landed before such a batch waited for a review keeps its requirement: covered by a debt review its card stays done, not yet reviewed it stays in the debt, and one not landed yet waits', withEnv({}, (e) => {
  const before = standingAbout(e, 'standard');
  const land = (n) => {
    const wt = wtOf(e.ok(['dispatch', String(n)]));
    commitFile(wt, `page-${n}.txt`, 'a page\n', `${n}: a page`);
    assert.match(e.ok(['report', `B${n}`, '--done', 'all'], { cwd: wt }), new RegExp(`^B${n} landed at `, 'm'));
    landedBeforeTheRule(e, `B${n}`, before);
  };
  land(2);
  const r = e.ok(['review', '--debt']);
  inbox(e, 'V1', { findings: [], covered: 'both batches', not_covered: 'nothing' });
  e.ok(['verdict', 'V1', '--code', codeOf(r)]);
  e.ok(['add', '--tag', 'feature:work', 'a third page', '--c', '[run] green', '--area', 'about', '--words', 'add it']);
  land(3);
  const b = fold(e.events());
  const batch = (n) => [...b.batches.values()].find((x) => x.no === n);
  assert.deepEqual([2, 3].map((n) => twinsOf(batch(n)).length), [1, 1]);
  assert.equal(e.json(['show', '2']).column, 'done');
  assert.equal(batch(2).coveredBy, of(e, 'review.open')[0].id);
  assert.deepEqual(b.debtBatches().map((x) => x.no), [3]);

  e.ok(['add', '--tag', 'feature:work', 'a fourth page', '--c', '[run] green', '--area', 'about', '--words', 'add it']);
  const wt = wtOf(e.ok(['dispatch', '4']));
  commitFile(wt, 'about.txt', 'version 4\n', '4: version 4');
  const twinFile = path.join(e.base, 'handed', 'about-4.mjs');
  writeFile(twinFile, SAYS('version 4'));
  const twin = { replaces: 'P1', cmd: 'node {probes}/B4/about-4.mjs', files: [twinFile], at: before, why: 'the page says version 4 now' };
  assert.match(e.ok(['report', 'B4', '-'], { cwd: wt, input: JSON.stringify({ cards: { 4: { state: 'done', proof: 'about.txt' } }, probe_twins: [twin] }) }), /^B4 reported: waits for a review/m);
  assert.match(e.run(['land', 'B4']).err, /B4 needs a review before it lands/);
}));

function faultyProbe(e, { landed = false, here = false, start = () => e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]) } = {}) {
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

function otherLands(e) {
  e.ok(['add', '--tag', 'feature:work', 'a contact page', '--c', '[run] green', '--area', 'contact', '--words', 'add a contact page']);
  const wt = wtOf(e.ok(['dispatch', '2']));
  commitFile(wt, 'other.txt', 'other\n', 'contact page');
  assert.match(e.ok(['report', 'B2', '--done', 'all'], { cwd: wt }), /^B2 landed at /m);
}

function judge(e, label, findings = []) {
  const r = e.ok(['review', 'B1']);
  const brief = e.ok(['brief', label]);
  inbox(e, label, { findings, covered: 'the replaced probe', not_covered: 'nothing' });
  return { brief, out: e.ok(['verdict', label, '--code', codeOf(r)]) };
}

test('a twin that names its script by its full path outside the board is refused, and the same script given under files is recorded with it', withEnv({}, (e) => {
  const before = standingAbout(e);
  const wt = wtOf(e.ok(['dispatch', '2']));
  commitFile(wt, 'about.txt', 'version two\n', '2: version two');
  const file = path.join(e.base, 'elsewhere', 'about-two.mjs');
  writeFile(file, SAYS('version two'));
  const report = (twin) => e.run(['report', 'B2', '-'], { cwd: wt, input: JSON.stringify({ cards: { 2: { state: 'done', proof: 'about.txt' } }, probe_twins: [{ replaces: 'P1', at: before, why: 'the page says version two now', ...twin }] }) });
  const outside = report({ cmd: `node ${file}` });
  assert.equal(outside.code, 1);
  assert.match(outside.err, /probe twin entry 1: its command names .*about-two\.mjs by its full path, outside the board's folder/);
  assert.match(outside.err, /name it as \{probes\}\/B2\/about-two\.mjs/);
  assert.equal(e.events().filter((x) => x.do === 'batch.report').length, 1);
  report({ cmd: 'node {probes}/B2/about-two.mjs', files: [file] });
  const twin = e.events().filter((x) => x.do === 'batch.report' && x.probe_twins?.length).at(-1).probe_twins[0];
  assert.deepEqual(twin.files.map((f) => f.path), ['B2/about-two.mjs']);
}));

test('a twin that names its script through the root placeholder is refused as one that names the board by its full path is, and nothing is recorded', withEnv({}, (e) => {
  const before = standingAbout(e);
  const wt = wtOf(e.ok(['dispatch', '2']));
  commitFile(wt, 'about.txt', 'version two\n', '2: version two');
  const file = path.join(e.dir, 'about-two.mjs');
  writeFile(file, SAYS('version two'));
  const report = (twin) => e.run(['report', 'B2', '-'], { cwd: wt, input: JSON.stringify({ cards: { 2: { state: 'done', proof: 'about.txt' } }, probe_twins: [{ replaces: 'P1', at: before, why: 'the page says version two now', ...twin }] }) });
  const named = report({ cmd: 'node {root}/about-two.mjs' });
  assert.equal(named.code, 1);
  assert.match(named.err, /probe twin entry 1: its command names the board's folder through \{root\}, where its file is not recorded and can change unseen: name it as \{probes\}\/B2\/<its file name>/);
  assert.equal(report({ cmd: 'node {root}/about-two.mjs', files: [file] }).code, 1);
  assert.equal(e.events().filter((x) => x.do === 'batch.report').length, 1);
  assert.equal(e.json(['show', 'B2']).state, 'open');
  assert.match(report({ cmd: 'node {probes}/B2/about-two.mjs', files: [file] }).out, /^B2 reported: waits for a review/m);
  const twin = e.events().filter((x) => x.do === 'batch.report' && x.probe_twins?.length).at(-1).probe_twins[0];
  assert.deepEqual(twin.files.map((f) => f.path), ['B2/about-two.mjs']);
}));

test('a report replaces a faulty probe of a card in its own batch when the twin is red at the named commit and green on the tip, and is refused when it is not', withEnv({}, (e) => {
  const { wt, twin, report } = faultyProbe(e);
  const early = report([twin]);
  assert.equal(early.code, 1);
  assert.match(early.err, /the twin of P1 fails on your tip \(R\d+\); nothing is recorded/);
  commitFile(wt, 'about.txt', 'about us\n', '1: about page');
  const green = report([{ ...twin, at: git(wt, 'rev-parse', 'HEAD') }]);
  assert.equal(green.code, 1);
  assert.match(green.err, /the twin of P1 passes at \w+ too \(R\d+\): it shows nothing there; nothing is recorded/);
  const stuck = report([twin], { 1: { state: 'stuck', note: 'which page is the about page?' } });
  assert.equal(stuck.code, 1);
  assert.match(stuck.err, /P1 guards card 1, which this report does not hand in as done/);
  assert.equal(e.json(['show', 'B1']).state, 'open');
  assert.match(report([twin]).out, /^B1 reported: waits for a review/m);
}));

test('a routine batch that replaces a probe of its own card lands only after a reviewer approves it, with the old probe retired for its twin and the card done', withEnv({}, (e) => {
  const { wt, twin, report } = faultyProbe(e);
  e.ok(['set', 'review.routine', 'none', '--words', 'no review of routine work']);
  commitFile(wt, 'about.txt', 'about us\n', '1: about page');
  assert.match(report([]).out, /^B1 back to you: P1 still fails/m);
  assert.match(e.ok(['brief', 'B1']), /P1 still fails \(R\d+\); when the probe itself is faulty or cannot pass as written, rule 2 says how to replace it/);
  assert.match(report([twin]).out, /^B1 reported: waits for a review/m);
  const refused = e.run(['land', 'B1']);
  assert.equal(refused.code, 1);
  assert.match(refused.err, /B1 needs a review before it lands/);
  const { out } = judge(e, 'V1');
  assert.match(out, /^B1 landed at /m);
  assert.match(out, /^P1 retired: its twin P2 guards card 1 now$/m);
  assert.match(e.events().find((x) => x.do === 'probe.retire').why, /^replaced by its twin P2 in B1: /);
  assert.equal(e.json(['show', '1']).column, 'done');
  assert.deepEqual(e.json(['health', 'probes']).items.map((p) => [p.label, p.state]), [['P2', 'green']]);
}));

test('a batch whose only change is a replaced probe of its own card is reported, reviewed and settled without a commit, and its revert leaves the target alone', withEnv({}, (e) => {
  const { wt, twin, report } = faultyProbe(e, { landed: true });
  otherLands(e);
  git(wt, 'merge', '-q', '--ff-only', 'main');
  const tip = git(e.dir, 'rev-parse', 'main');
  assert.match(report([twin]).out, /^B1 reported: waits for a review/m);
  const { brief, out } = judge(e, 'V1');
  assert.match(brief, /The batch has no commit of its own: what it changes is the probe replacement listed under What the tool saw\./);
  assert.ok(brief.includes(`git diff ${tip}..${tip}`));
  assert.match(out, /^B1 landed at /m);
  assert.match(out, /^B1 brought no commit of its own$/m);
  assert.match(out, /^P1 retired: its twin P2 guards card 1 now$/m);
  assert.equal(git(e.dir, 'rev-parse', 'main'), tip);
  assert.equal(e.json(['show', '1']).column, 'done');
  assert.match(e.ok(['revert', 'B1', '--why', 'a mistake']), /^B1 reverted in the record, since it brought no commit of its own; cards 1 back in Ready/m);
  assert.equal(git(e.dir, 'rev-parse', 'main'), tip);
  assert.ok(fs.existsSync(path.join(e.dir, 'other.txt')));
}));

test('work done in place is in the review and in the revert of a batch that replaces its own probe, whatever its commit subject says', async (t) => {
  for (const subject of ['about page', '#1: about page', 'fix: about page', 'PROJ-7: about page']) {
    await t.test(subject, withEnv({}, (e) => {
      const { before, twin, report } = faultyProbe(e, { here: true });
      const tip = commitFile(e.dir, 'about.txt', 'about us\n', subject);
      assert.match(report([twin]).out, /^B1 reported: waits for a review/m);
      const { brief, out } = judge(e, 'V1');
      assert.ok(brief.includes(`git diff ${before}..${tip}`));
      assert.doesNotMatch(brief, /no commit of its own/);
      assert.match(out, /^B1 landed at /m);
      assert.match(e.ok(['revert', 'B1', '--why', 'a mistake']), /^B1 reverted at /m);
      assert.ok(!fs.existsSync(path.join(e.dir, 'about.txt')));
    }));
  }
});

test('in place, the landings of other batches and commits of the record alone are no work of a batch that only replaces its own probe', withEnv({}, (e) => {
  const { twin, report } = faultyProbe(e, { landed: true, here: true });
  otherLands(e);
  git(e.dir, 'add', '-f', '.minions/probes/p/about.mjs');
  git(e.dir, 'commit', '-q', '-m', 'the board');
  const tip = git(e.dir, 'rev-parse', 'HEAD');
  report([twin]);
  assert.match(judge(e, 'V1').brief, /The batch has no commit of its own/);
  assert.match(e.ok(['revert', 'B1', '--why', 'a mistake']), /^B1 reverted in the record, since it brought no commit of its own/m);
  assert.equal(git(e.dir, 'rev-parse', 'main'), tip);
}));

test('a commit on the target that no batch brought is in the review of a branch that moved over it, and the revert does not undo it', withEnv({}, (e) => {
  const { wt, twin, report } = faultyProbe(e, { landed: true });
  const base = git(wt, 'rev-parse', 'HEAD');
  commitFile(e.dir, 'side.txt', 'side\n', 'side work');
  otherLands(e);
  git(wt, 'merge', '-q', '--ff-only', 'main');
  const tip = git(e.dir, 'rev-parse', 'main');
  report([twin]);
  const { brief, out } = judge(e, 'V1');
  assert.ok(brief.includes(`git diff ${base}..${tip}`));
  assert.match(out, /^B1 landed at /m);
  const r = e.run(['revert', 'B1', '--why', 'a mistake']);
  assert.equal(r.code, 1);
  assert.match(r.err, /B1 not reverted: its commits were on main before it landed, and the tool cannot tell them apart from \w+ /);
  assert.equal(git(e.dir, 'rev-parse', 'main'), tip);
}));

test('with deliver pr, work merged before the report under an issue key is in the review and in the revert', withEnv({}, (e) => {
  let forge;
  const { before, wt, twin, report } = faultyProbe(e, { start: () => { ({ forge } = prBoard(e)); } });
  const tip = commitFile(wt, 'about.txt', 'about us\n', 'PROJ-7: about page');
  forgeTakes(e, forge, git(wt, 'branch', '--show-current'));
  git(forge, 'merge', '-q', '--no-ff', '-m', 'Merge pull request #1', 'FETCH_HEAD');
  git(forge, 'push', '-q', 'origin', 'main');
  git(e.dir, 'fetch', '-q', 'origin');
  report([twin]);
  const { brief, out } = judge(e, 'V1');
  assert.ok(brief.includes(`git diff ${before}..${tip}`));
  assert.doesNotMatch(brief, /no commit of its own/);
  assert.match(out, /^B1 landed at /m);
  assert.match(e.ok(['revert', 'B1', '--why', 'a mistake']), /^B1 revert made at \w+ on branch /m);
}));

test('the worker brief says when a faulty probe of its own card may be replaced, and the reviewer brief lists the swap with both commands', withEnv({}, (e) => {
  const { wt, twin, report } = faultyProbe(e);
  const brief = e.ok(['brief', 'B1']);
  assert.match(brief, /A probe of your own cards \(P1\) must pass\. Replace one only when the probe itself is faulty or cannot pass as written, never because your work does not pass it: write its twin, one command that exits 1 at a commit before the fix it guards and green on your tip/);
  assert.match(brief, /The twin guards the same act, never less/);
  assert.match(brief, /A reviewer judges it before the batch lands, whatever the class of its cards\./);
  commitFile(wt, 'about.txt', 'about us\n', '1: about page');
  report([twin]);
  const { brief: vb } = judge(e, 'V1');
  assert.match(vb, /- P1 of card 1, a card of B1 itself: was `node \{probes\}\/p\/about\.mjs`; now `node \{probes\}\/B1\/about\.mjs`: red at \w+ \(R\d+\), green on the tip; why: the old one exits 1 whatever the page says/);
  assert.match(vb, /probe P1 +replaced by this batch: judge its twin/);
  assert.match(vb, /It is right only when the old probe is faulty or cannot pass as written, and the new one guards the same act, never less\./);
}));

test('a reviewer sends a wrong swap back without a probe, and an approval holds only for the swap it saw', withEnv({}, (e) => {
  const { wt, twin, report } = faultyProbe(e);
  e.ok(['set', 'land.auto', 'false', '--words', 'I land by hand']);
  commitFile(wt, 'about.txt', 'about us\n', '1: about page');
  const loose = { ...twin, cmd: 'node -e "process.exit(require(\'fs\').existsSync(\'about.txt\')?0:1)"', files: [] };
  report([loose]);
  assert.match(judge(e, 'V1', [{ breaks: { card: 1, quote: 'green' }, title: 'it only looks for the file', plain: 'An empty page would pass.', why: 'it guards less', blocks: true }]).out, /^V1 changes: B1 back to w1/m);
  report([twin]);
  assert.match(judge(e, 'V2').out, /^V2 approve: B1/m);
  commitFile(e.dir, 'about.txt', 'something else\n', 'the same file on main');
  assert.match(e.run(['land', 'B1']).all, /^B1 back to you: conflict/m);
  git(e.dir, 'reset', '-q', '--hard', 'HEAD~1');
  assert.match(report([loose]).out, /^B1 reported: waits for a review/m);
  assert.match(judge(e, 'V3', [{ breaks: { card: 1, quote: 'green' }, title: 'it only looks for the file again', plain: 'An empty page would pass.', why: 'it guards less', blocks: true }]).brief, /V2 approved this batch at \w+, and no reviewer has approved the probe replacement as it stands now/);
  report([twin]);
  assert.equal(e.run(['land', 'B1']).code, 1);
}));

test("a worker that replaces a reviewer's probe does not land on it: the swap and the commits since that review wait for a reviewer", withEnv({}, (e) => {
  const { wt, twin, report } = faultyProbe(e);
  commitFile(wt, 'about.txt', 'about us\n', '1: about page');
  const seen = git(wt, 'rev-parse', 'HEAD');
  report([twin]);
  writeFile(path.join(e.dir, '.minions', 'probes', 'p', 'phone.mjs'), SAYS('phone'));
  assert.match(judge(e, 'V1', [{ breaks: { card: 1, quote: 'green' }, title: 'no phone', plain: 'The page gives no phone.', why: 'nobody can call', blocks: true, probe: 'node {probes}/p/phone.mjs' }]).out, /^V1 changes: B1 back to w1/m);
  commitFile(wt, 'contact.txt', 'contact\n', '1: contact');
  const second = { ...twin, replaces: 'P2', why: 'the phone is elsewhere' };
  assert.match(report([twin, second]).out, /^B1 reported: waits for a review/m);
  const { brief, out } = judge(e, 'V2');
  assert.ok(brief.includes(`git diff ${seen}..`));
  assert.match(brief, /V1 asked for changes at \w+, and no reviewer has approved the probe replacement as it stands now/);
  assert.match(out, /^B1 landed at /m);
  assert.equal(e.json(['show', '1']).column, 'done');
}));

test('the engine lands a batch that only replaces a probe of its own card together with another batch', withEnv({}, (e) => {
  const { twin, report } = faultyProbe(e, { landed: true });
  e.ok(['set', 'runner.worker.cmd', `${script(e, 'idle.mjs', 'process.exit(0)\n')} {prompt}`, '--words', 'an idle worker']);
  e.ok(['engine', 'on', '--words', 'drive']);
  const lock = path.join(e.dir, '.minions', 'local', 'engine.lock');
  writeFile(path.join(lock, 'owner'), `${process.pid}\n${new Date().toISOString()}\nengine\n`);
  writeFile(path.join(lock, 'holder.json'), JSON.stringify({ pid: process.pid, via: 'serve', url: null, parent: null }));
  e.ok(['add', '--tag', 'feature:work', 'a contact page', '--c', '[run] green', '--area', 'contact', '--words', 'add a contact page']);
  const other = wtOf(e.ok(['dispatch', '2']));
  commitFile(other, 'contact.txt', 'contact\n', '2: contact page');
  assert.match(e.ok(['report', 'B2', '--done', 'all'], { cwd: other }), /^B2 reported: the engine lands it/m);
  assert.match(report([twin]).out, /^B1 reported: waits for a review/m);
  judge(e, 'V1');
  assert.equal(of(e, 'batch.land').length, 0);
  assert.match(tick(e), /B\d B\d landed together at /);
  assert.deepEqual(['B1', 'B2'].map((x) => e.json(['show', x]).state), ['landed', 'landed']);
  assert.deepEqual(['1', '2'].map((x) => e.json(['show', x]).column), ['done', 'done']);
  assert.deepEqual(e.json(['health', 'probes']).items.map((p) => [p.label, p.state]), [['P2', 'green']]);
}));

test('with deliver pr a batch that only replaces a probe of its own card lands after its review, without a pull request', withEnv({}, (e) => {
  const { twin, report } = faultyProbe(e, { landed: true, start: () => prBoard(e) });
  assert.match(report([twin]).out, /^B1 reported: waits for a review/m);
  const { out } = judge(e, 'V1');
  assert.match(out, /^B1 landed at /m);
  assert.match(out, /^P1 retired: its twin P2 guards card 1 now$/m);
  assert.equal(e.json(['show', '1']).column, 'done');
}));

function pageReplacedTwice(e, p1) {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['add', '--tag', 'feature:work', 'about page', '--c', '[run] green', '--area', 'about', '--words', 'add an about page']);
  writeFile(path.join(e.dir, '.minions', 'probes', 'p', 'about.mjs'), HAS(p1));
  e.ok(['probe', '1', 'node {probes}/p/about.mjs']);
  const before = git(e.dir, 'rev-parse', 'HEAD');
  const wt1 = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt1, 'about.txt', 'version one\n', '1: about page');
  assert.match(e.ok(['report', 'B1', '--done', 'all'], { cwd: wt1 }), /^B1 landed at /m);
  const replace = (no, file, replaces, expr) => {
    e.ok(['add', '--tag', 'feature:work', `work ${no}`, '--c', '[run] green', '--class', 'critical', '--area', 'about', '--words', 'do it']);
    const wt = wtOf(e.ok(['dispatch', `${no}`]));
    commitFile(wt, file, `${file}\n`, `${no}: ${file}`);
    const twinFile = path.join(e.base, 'handed', `twin-${no}.mjs`);
    writeFile(twinFile, HAS(expr));
    const twin = { replaces, cmd: `node {probes}/B${no}/twin-${no}.mjs`, files: [twinFile], at: before, why: `the page also needs ${file}` };
    const reported = e.run(['report', `B${no}`, '-'], { cwd: wt, input: JSON.stringify({ cards: { [no]: { state: 'done', proof: file } }, probe_twins: [twin] }) });
    assert.match(reported.out, new RegExp(`^B${no} reported: waits for a review`, 'm'));
    const v = e.ok(['review', `B${no}`]);
    const label = v.match(/\bV\d+\b/)[0];
    inbox(e, label, { findings: [], covered: 'the twin guards the same page', not_covered: 'nothing' });
    assert.match(e.ok(['verdict', label, '--code', codeOf(v)]), new RegExp(`^B${no} landed at `, 'm'));
  };
  replace(2, 'a.txt', 'P1', "has('about.txt', 'version one') && has('a.txt') && !has('b.txt')");
  replace(3, 'b.txt', 'P2', "has('about.txt', 'version one') && has('b.txt')");
}

function guardedAbout(e, expr) {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['set', 'review.critical', 'none', '--words', 'no review here']);
  e.ok(['add', '--tag', 'feature:work', 'about page', '--c', '[run] green', '--area', 'about', '--words', 'add an about page']);
  writeFile(path.join(e.dir, '.minions', 'probes', 'p', 'about.mjs'), HAS(expr));
  assert.match(e.ok(['probe', '1', 'node {probes}/p/about.mjs']), /^P1 guards card 1: red now/m);
  const before = git(e.dir, 'rev-parse', 'HEAD');
  const wt = wtOf(e.ok(['dispatch', '1']));
  commitFile(wt, 'about.txt', 'version one\n', '1: about page');
  assert.match(e.ok(['report', 'B1', '--done', 'all'], { cwd: wt }), /^B1 landed at /m);
  return before;
}

function landBatch(e, batch, opts) {
  const out = e.ok(['report', batch, '-'], opts);
  if (!/waits for a review/.test(out)) {
    assert.match(out, new RegExp(`^${batch} landed at `, 'm'));
    return;
  }
  const r = e.ok(['review', batch]);
  const label = r.match(/\bV\d+\b/)[0];
  inbox(e, label, { findings: [], covered: 'the twin guards what the page says', not_covered: 'nothing' });
  assert.match(e.ok(['verdict', label, '--code', codeOf(r)]), new RegExp(`^${batch} landed at `, 'm'));
}

function replaceWithoutCommit(e, no, before) {
  e.ok(['add', '--tag', 'feature:work', `work ${no}`, '--c', '[run] green', '--area', 'about', '--words', 'do it']);
  const wt = wtOf(e.ok(['dispatch', `${no}`]));
  const twinFile = path.join(e.base, 'handed', `twin-B${no}.mjs`);
  writeFile(twinFile, HAS("has('about.txt', 'version one')"));
  const twin = { replaces: 'P1', cmd: `node {probes}/B${no}/twin-B${no}.mjs`, files: [twinFile], at: before, why: 'the page only has to say version one' };
  landBatch(e, `B${no}`, { cwd: wt, input: JSON.stringify({ cards: { [no]: { state: 'done', proof: 'the files' } }, probe_twins: [twin] }) });
}

function landFile(e, no, file, text) {
  e.ok(['add', '--tag', 'feature:work', `work ${no}`, '--c', '[run] green', '--area', 'about', '--words', 'do it']);
  const wt = wtOf(e.ok(['dispatch', `${no}`]));
  commitFile(wt, file, text, `${no}: ${file}`);
  landBatch(e, `B${no}`, { cwd: wt, input: JSON.stringify({ cards: { [no]: { state: 'done', proof: file } }, probe_twins: [] }) });
}

test('a revert of a batch that brought no commit is refused, and records nothing, when a probe it brings back fails on the target', withEnv({}, (e) => {
  const before = guardedAbout(e, "has('about.txt', 'version one') && !has('banner.txt')");
  e.ok(['set', 'probes.when', 'landing', '--words', 'the standing probes guard every landing']);
  replaceWithoutCommit(e, 2, before);
  landFile(e, 3, 'banner.txt', 'a banner\n');

  const refused = e.run(['revert', 'B2', '--why', 'not wanted']);
  assert.notEqual(refused.code, 0);
  assert.match(refused.all, /B2 not reverted: P1 \(card 1: about page\) fails on the target; nothing was recorded/);
  assert.equal(e.events().filter((x) => x.do === 'batch.revert').length, 0);
  assert.ok(!git(e.dir, 'worktree', 'list').includes('B2-revert'));
  const probes = e.ok(['list', 'probes']).split('\n');
  assert.match(probes.find((l) => l.startsWith('P1 ')), /^P1 card 1 · retired · /);
  assert.match(probes.find((l) => l.startsWith('P2 ')), /^P2 card 1 · standing · /);
}));

test('a revert of a batch that brought no commit runs the probe it brings back on the target, and is recorded when that probe passes', withEnv({}, (e) => {
  const before = guardedAbout(e, "has('about.txt', 'version one') && !has('banner.txt')");
  replaceWithoutCommit(e, 2, before);

  assert.match(e.ok(['revert', 'B2', '--why', 'not wanted']), /^P1 guards card 1 again: its twin P2 is retired$/m);
  assert.equal(e.events().filter((x) => x.do === 'batch.revert').length, 1);
  assert.ok(!git(e.dir, 'worktree', 'list').includes('B2-revert'));
  const probes = e.ok(['list', 'probes']).split('\n');
  assert.match(probes.find((l) => l.startsWith('P1 ')), /^P1 card 1 · standing · /);
  assert.match(probes.find((l) => l.startsWith('P2 ')), /^P2 card 1 · retired · /);
}));

test('with deliver pr, recording a merged revert runs the probe it brings back on the target, and a red one is charged to the undo, never to a landing made while it was retired', withEnv({}, (e) => {
  const { forge } = prBoard(e);
  e.ok(['set', 'review.critical', 'none', '--words', 'no review here']);
  const merge = (branch, n) => {
    forgeTakes(e, forge, branch);
    git(forge, 'merge', '--no-ff', '-q', '-m', `Merge pull request #${n}`, 'FETCH_HEAD');
    git(forge, 'push', '-q', 'origin', 'main');
  };
  const land = (no, card, file, twins = []) => {
    const wt = wtOf(e.ok(['dispatch', `${card}`]));
    const branch = git(wt, 'branch', '--show-current');
    commitFile(wt, file[0], file[1], `${card}: ${file[0]}`);
    const r = e.ok(['report', `B${no}`, '-'], { cwd: wt, input: JSON.stringify({ cards: { [card]: { state: 'done', proof: 'x' } }, probe_twins: twins }) });
    if (/waits for a review/.test(r)) {
      const v = e.ok(['review', `B${no}`]);
      const label = v.match(/\bV\d+\b/)[0];
      inbox(e, label, { findings: [], covered: 'all', not_covered: 'nothing' });
      e.ok(['verdict', label, '--code', codeOf(v)]);
    }
    merge(branch, no);
    const out = e.ok(['land', `B${no}`]);
    assert.match(out, new RegExp(`^B${no} landed at `, 'm'));
    return out;
  };
  e.ok(['add', '--tag', 'feature:work', 'about page', '--c', '[run] green', '--area', 'about', '--words', 'add it']);
  writeFile(path.join(e.dir, '.minions', 'probes', 'p', 'about.mjs'), HAS("has('about.txt', 'version one') && !has('banner.txt')"));
  e.ok(['probe', '1', 'node {probes}/p/about.mjs']);
  const at = git(e.dir, 'rev-parse', 'HEAD');
  land(1, 1, ['about.txt', 'version one\n']);
  e.ok(['add', '--tag', 'feature:work', 'version two', '--c', '[run] green', '--area', 'about', '--words', 'do it']);
  const twin = path.join(e.base, 'handed', 'two.mjs');
  writeFile(twin, HAS("has('about.txt', 'version')"));
  land(2, 2, ['about.txt', 'version two\n'], [{ replaces: 'P1', cmd: 'node {probes}/B2/two.mjs', files: [twin], at, why: 'two now' }]);
  const branch = e.ok(['revert', 'B2', '--why', 'not wanted']).match(/on branch (\S+),/)[1];
  e.ok(['add', '--tag', 'feature:work', 'banner', '--c', '[run] green', '--area', 'about', '--words', 'add a banner']);
  land(3, 3, ['banner.txt', 'a banner\n']);
  merge(branch, 9);

  const rec = e.ok(['revert', 'B2']);
  assert.match(rec, /^P1 guards card 1 again: its twin P2 is retired$/m);
  const said = rec.match(/^P1 \(card 1: about page\) fails on origin\/main at \w+ after the undo of B2 \(R\d+\); filed (\d+) ready .*; it charges no landing until it is green on main again$/m);
  assert.ok(said, rec);
  const filed = e.json(['show', said[1]]);
  assert.match(filed.title, /P1 \(card 1: about page\) fails on main after the undo of B2/);
  assert.ok(!git(e.dir, 'worktree', 'list').includes('B2-revert'));

  e.ok(['add', '--tag', 'feature:work', 'work 5', '--c', '[run] green', '--area', 'about', '--words', 'do it']);
  const next = land(4, 5, ['unrelated.txt', 'x\n']);
  assert.match(next, new RegExp(`^known and being fixed: P1 by card ${said[1]}$`, 'm'));
  assert.doesNotMatch(next, /landed and broke P1/);
  assert.ok(e.events().filter((x) => x.do === 'gate').every((x) => !(x.broke ?? []).length));
}));

test('a revert takes back the probe replacements of its batch, whichever of two batches that replaced the same probe is undone first', async (t) => {
  for (const order of [['B2', 'B3'], ['B3', 'B2']]) {
    await t.test(`reverted ${order.join(' then ')}`, withEnv({}, (e) => {
      pageReplacedTwice(e, "has('about.txt', 'version one') && !has('a.txt')");
      const outcomes = order[0] === 'B2'
        ? [['P1 stays retired: its twin P2 was replaced by P3, which stands'], ['P2 stays retired: B2 was reverted too; its twin P3 is retired', 'P1 guards card 1 again: its twin P2 is retired']]
        : [['P2 guards card 1 again: its twin P3 is retired'], ['P1 guards card 1 again: its twin P2 is retired']];
      for (const [i, x] of order.entries()) {
        const out = e.ok(['revert', x, '--why', 'not wanted']);
        assert.match(out, new RegExp(`^${x} reverted at `, 'm'));
        for (const line of outcomes[i]) assert.ok(out.split('\n').includes(line), out);
      }
      const guards = e.ok(['list', 'probes']);
      assert.match(guards, /^P1 card 1 · standing/m);
      assert.match(guards, /^P2 card 1 · retired/m);
      assert.match(guards, /^P3 card 1 · retired/m);
      e.ok(['add', '--tag', 'feature:work', 'work 4', '--c', '[run] green', '--area', 'about', '--words', 'do it']);
      const wt4 = wtOf(e.ok(['dispatch', '4']));
      commitFile(wt4, 'unrelated.txt', 'x\n', '4: unrelated.txt');
      assert.match(e.ok(['report', 'B4', '--done', 'all'], { cwd: wt4 }), /^B4 landed at /m);
    }));
  }
});

test('the next batch lands after the older of two batches that replaced the same probe is undone while the newer one stands', withEnv({}, (e) => {
  pageReplacedTwice(e, "has('about.txt', 'version one') && !has('b.txt')");
  const out = e.ok(['revert', 'B2', '--why', 'not wanted']);
  assert.match(out, /^B2 reverted at /m);
  assert.match(out, /^P1 stays retired: its twin P2 was replaced by P3, which stands$/m);
  assert.match(e.ok(['list', 'probes']), /^P1 card 1 · retired/m);
  e.ok(['add', '--tag', 'feature:work', 'work 4', '--c', '[run] green', '--area', 'about', '--words', 'do it']);
  const wt4 = wtOf(e.ok(['dispatch', '4']));
  commitFile(wt4, 'unrelated.txt', 'x\n', '4: unrelated.txt');
  assert.match(e.ok(['report', 'B4', '--done', 'all'], { cwd: wt4 }), /^B4 landed at /m);
}));

test('a replacement that gives a file its command does not reach is refused, and nothing is recorded', withEnv({}, (e) => {
  const { wt, twin, report } = faultyProbe(e);
  commitFile(wt, 'about.txt', 'about us\n', '1: about page');
  const stray = path.join(e.dir, '.minions', 'probes', 'B1', 'stray.mjs');
  writeFile(stray, SAYS('about us'));
  const refused = report([{ ...twin, files: [...twin.files, stray] }]);
  assert.equal(refused.code, 1);
  assert.match(refused.err, /the twin of P1: its file stray\.mjs is not reached by its command; nothing is recorded/);
  assert.equal(e.json(['show', 'B1']).state, 'open');
}));

test('a twin that fails at its commit for another reason than the fault it guards is refused', withEnv({}, (e) => {
  const before = standingAbout(e);
  const wt = wtOf(e.ok(['dispatch', '2']));
  commitFile(wt, 'about.txt', 'version two\n', '2: version two');
  const twinFile = path.join(e.base, 'handed', 'about-two.mjs');
  writeFile(twinFile, `import fs from 'node:fs';\nif (!fs.existsSync('about.txt')) process.exit(2);\nprocess.exit(fs.readFileSync('about.txt', 'utf8').includes('version two') ? 0 : 1);\n`);
  const twin = { replaces: 'P1', cmd: 'node {probes}/B2/about-two.mjs', files: [twinFile], at: before, why: 'the page says version two now' };
  const r = e.run(['report', 'B2', '-'], { cwd: wt, input: JSON.stringify({ cards: { 2: { state: 'done', proof: 'about.txt' } }, probe_twins: [twin] }) });
  assert.equal(r.code, 1);
  assert.match(r.err, /the twin of P1 shows nothing at \w+ \(R\d+\): it exits 2, not 1: a probe exits 1 to show its fault, and any other failure says it could not run; nothing is recorded/);
  assert.equal(e.json(['show', 'B2']).state, 'open');
}));
