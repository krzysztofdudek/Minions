import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, commitFile, git, wtOf, codeOf } from './helpers.mjs';
import { of } from './engine-kit.mjs';
import { SAYS, writeFile, inbox, standingAbout } from './probe-twin-kit.mjs';
import { fold, twinsOf } from '../lib/state.mjs';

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

test('a second report that names no twin keeps the replacement of the first one: the review judges it, and the landing retires the old probe', withEnv({}, (e) => {
  const before = standingAbout(e);
  const wt = wtOf(e.ok(['dispatch', '2']));
  commitFile(wt, 'about.txt', 'version two\n', '2: version two');
  const twinFile = path.join(e.base, 'handed', 'about-two.mjs');
  writeFile(twinFile, SAYS('version two'));
  const cards = { 2: { state: 'done', proof: 'about.txt' } };
  const twin = { replaces: 'P1', cmd: 'node {probes}/B2/about-two.mjs', files: [twinFile], at: before, why: 'the page says version two now' };
  assert.match(e.ok(['report', 'B2', '-'], { cwd: wt, input: JSON.stringify({ cards, probe_twins: [twin] }) }), /^B2 reported: waits for a review/m);
  const sent = e.ok(['review', 'B2']);
  const first = sent.match(/\bV\d+\b/)[0];
  inbox(e, first, { findings: [{ done: ['[see] it is settled'], breaks: { card: 2, quote: 'green' }, title: 'the page is not checked', plain: 'The page could say anything.', why: 'it guards less', blocks: true }], covered: 'the twin guards what the page says', not_covered: 'nothing' });
  assert.match(e.ok(['verdict', first, '--code', codeOf(sent)]), new RegExp(`^${first} changes: B2 back to`, 'm'));

  assert.match(e.ok(['report', 'B2', '-'], { cwd: wt, input: JSON.stringify({ cards }) }), /^B2 reported: waits for a review/m);
  const second = e.events().filter((x) => x.do === 'batch.report').at(-1);
  assert.equal(second.probe_twins.length, 1);
  assert.equal(second.probe_twins[0].cmd, twin.cmd);
  assert.equal(second.probe_twins[0].at, before);

  const again = e.ok(['review', 'B2']);
  const label = again.match(/\bV\d+\b/)[0];
  assert.match(e.ok(['brief', label]), /Probe replacements the worker reported, each to judge \(1\):\n- P1 \(card 1: about page\) `node \{probes\}\/p\/about\.mjs` retired for its twin `node \{probes\}\/B2\/about-two\.mjs` \(B2\)/);
  inbox(e, label, { findings: [], covered: 'the twin guards what the page says', not_covered: 'nothing' });
  const out = e.ok(['verdict', label, '--code', codeOf(again)]);
  assert.match(out, /^B2 landed at /m);
  assert.match(out, /^P1 retired: its twin P2 guards card 1 now$/m);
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
