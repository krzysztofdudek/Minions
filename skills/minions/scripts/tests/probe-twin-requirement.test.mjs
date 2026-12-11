import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { withEnv, script, probeScript, commitFile, git, wtOf, codeOf } from './helpers.mjs';
import { writeFile, inbox } from './probe-twin-kit.mjs';

const TAX = "import fs from 'node:fs';\nprocess.exit(fs.existsSync('tax.txt') && fs.readFileSync('tax.txt', 'utf8').trim() === 'ok' ? 0 : 1);\n";
const CONTACT = "import fs from 'node:fs';\nlet t = '';\ntry { t = fs.readFileSync('contact.txt', 'utf8'); } catch {}\nprocess.exit(t.includes('contact') ? 0 : 1);\n";
const FOOTER = "import fs from 'node:fs';\nlet t = '';\ntry { t = fs.readFileSync('footer.txt', 'utf8'); } catch {}\nprocess.exit(t.includes('footer') ? 0 : 1);\n";
const BOTH = "import fs from 'node:fs';\nconst has = (file, word) => { try { return fs.readFileSync(file, 'utf8').includes(word); } catch { return false; } };\nprocess.exit(has('tax.txt', 'ok') && has('contact.txt', 'contact') ? 0 : 1);\n";

// a batch is named by its own number, which is not its card's: the label comes from the dispatch, and its twin folder is named after it
function open(e, n) {
  const out = e.ok(['dispatch', String(n)]);
  return { label: out.match(/^(B\d+) open:/m)[1], wt: wtOf(out) };
}

function landPage(e, n, file, text) {
  const { label, wt } = open(e, n);
  commitFile(wt, file, text, `${n}: ${file}`);
  assert.match(e.ok(['report', label, '--done', 'all'], { cwd: wt }), new RegExp(`^${label} landed at `, 'm'));
}

function judgeAndLand(e, label) {
  const sent = e.ok(['review', label]);
  const v = sent.match(/\bV\d+\b/)[0];
  inbox(e, v, { findings: [], covered: 'the twins the batch names', not_covered: 'nothing' });
  return e.ok(['verdict', v, '--code', codeOf(sent)]);
}

function standingLabels(e) {
  return e.ok(['list', 'probes']).split('\n').filter((l) => / · standing · /.test(l)).map((l) => l.split(' ')[0]);
}

function report(e, wt, label, cards, twins) {
  return e.ok(['report', label, '-'], { cwd: wt, input: JSON.stringify({ cards, probe_twins: twins }) });
}

function cutAndFinish(e, req, card) {
  e.ok(['add', `a card of requirement ${req}`, '--from', String(req), '--c', '[see] ok', '--words', 'w']);
  e.ok(['done', String(card), '--note', 'built']);
  e.ok(['see', String(card), '--note', 'looked', '--by', 'tester']);
  e.ok(['cut', String(req), '--finished', '--note', 'all of it']);
}

function start(e) {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
}

test('a twin of a requirement\'s own test carries its criterion, so the requirement stays proven by the twin', withEnv({}, (e) => {
  start(e);
  e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--c', '[run] the tax test passes', '--words', 'agreed']);
  const before = git(e.dir, 'rev-parse', 'HEAD').trim();
  e.ok(['probe', '1', probeScript(e, 'tax.test.mjs', TAX)]);
  cutAndFinish(e, 1, 2);
  e.ok(['run', 'fast']);
  commitFile(e.dir, 'tax.txt', 'ok\n', 'the tax line');
  e.run(['gate']);
  assert.equal(e.json(['show', '1']).column, 'delivered');

  e.ok(['add', '--tag', 'feature:work', 'the release says the tax is in', '--c', '[run] green', '--area', 'tax', '--words', 'say it']);
  const { label, wt } = open(e, 3);
  commitFile(wt, 'version.txt', 'version two\n', `3: version two`);
  const check = path.join(e.base, 'handed', 'tax-twin.mjs');
  writeFile(check, TAX);
  const cmd = `node {probes}/${label}/tax-twin.mjs`;
  assert.match(report(e, wt, label, { 3: { state: 'done', proof: 'version.txt' } }, [{ replaces: 'P1', cmd, files: [check], at: before, why: 'the tax test reads the same file' }]), new RegExp(`^${label} reported: waits for a review`, 'm'));
  const out = judgeAndLand(e, label);
  assert.match(out, new RegExp(`^${label} landed at `, 'm'));
  const twin = out.match(/^P1 retired: its twin P(\d+) guards card 1 now$/m);
  assert.ok(twin, out);
  e.run(['gate']);

  const show = e.json(['show', '1']);
  assert.equal(show.column, 'delivered', 'the requirement stays proven by its twin');
  assert.deepEqual(show.delivery.tests, [{ criterion: 1, tests: [`P${twin[1]}`], proven: true, wholeSuiteOnly: false }]);
  assert.equal(e.events().find((x) => x.do === 'probe.add' && x.cmd === cmd)?.criterion, 0);
}));

test('a twin of a requirement\'s own test does not join a probe that stands for something else: the criterion moves to the one probe that stands', withEnv({}, (e) => {
  start(e);
  const before = git(e.dir, 'rev-parse', 'HEAD').trim();
  e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--c', '[run] the tax test passes', '--words', 'agreed']);
  e.ok(['add', '--tag', 'feature:work', 'the contact page', '--c', '[run] green', '--area', 'contact', '--words', 'add a contact page']);
  assert.match(e.ok(['probe', '2', probeScript(e, 'contact.test.mjs', CONTACT)]), /^P1 guards card 2: red now/m);
  landPage(e, 2, 'contact.txt', 'contact\n');
  e.ok(['probe', '1', probeScript(e, 'tax.test.mjs', TAX)]);
  cutAndFinish(e, 1, 3);
  e.ok(['run', 'fast']);
  commitFile(e.dir, 'tax.txt', 'ok\n', 'the tax line');
  e.run(['gate']);
  assert.equal(e.json(['show', '1']).column, 'delivered');

  e.ok(['add', '--tag', 'feature:work', 'the release says both lines', '--c', '[run] green', '--area', 'release', '--words', 'say it']);
  const { label, wt } = open(e, 4);
  commitFile(wt, 'version.txt', 'version two\n', '4: version two');
  const check = path.join(e.base, 'handed', 'both.mjs');
  writeFile(check, BOTH);
  const cmd = `node {probes}/${label}/both.mjs`;
  const twins = [
    { replaces: 'P1', cmd, files: [check], at: before, why: 'the contact line and the tax line say it' },
    { replaces: 'P2', cmd, files: [check], at: before, why: 'the tax line says it' },
  ];
  assert.match(report(e, wt, label, { 4: { state: 'done', proof: 'version.txt' } }, twins), new RegExp(`^${label} reported: waits for a review`, 'm'));
  const out = judgeAndLand(e, label);
  assert.match(out, new RegExp(`^${label} landed at `, 'm'));
  assert.match(out, /^P1 retired: its twin P3 guards card 2 now$/m);
  const twin = out.match(/^P2 retired: its twin P(\d+) guards card 1 now$/m);
  assert.ok(twin, out);
  assert.deepEqual(standingLabels(e), [`P${twin[1]}`]);
  e.run(['gate']);

  const show = e.json(['show', '1']);
  assert.equal(show.column, 'delivered', 'the criterion moved to the one probe that stands');
  assert.deepEqual(show.delivery.tests, [{ criterion: 1, tests: [`P${twin[1]}`], proven: true, wholeSuiteOnly: false }]);
}));

test('a twin folded into a probe that stands for the same command leaves a requirement\'s own test standing, with its criterion', withEnv({}, (e) => {
  start(e);
  const before = git(e.dir, 'rev-parse', 'HEAD').trim();
  e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--c', '[run] the tax test passes', '--words', 'agreed']);
  e.ok(['add', '--tag', 'feature:work', 'the contact page', '--c', '[run] green', '--area', 'contact', '--words', 'add a contact page']);
  e.ok(['add', '--tag', 'feature:work', 'the footer', '--c', '[run] green', '--area', 'footer', '--words', 'add a footer']);
  e.ok(['add', '--tag', 'feature:work', 'the release says the tax and the contact', '--c', '[run] green', '--area', 'release', '--words', 'say it']);
  // the release is the third batch: its twin folder is named before it opens
  const cmd = 'node {probes}/B3/both.mjs';
  writeFile(path.join(e.dir, '.minions', 'probes', 'B3', 'both.mjs'), BOTH);
  assert.match(e.ok(['probe', '2', cmd]), /^P1 guards card 2: red now/m);
  commitFile(e.dir, 'tax.txt', 'ok\n', 'the tax line');
  landPage(e, 2, 'contact.txt', 'contact\n');
  assert.match(e.ok(['probe', '1', cmd]), /^P2 is the test of \[run\] 1 of requirement 1: green on the target now/m);
  assert.match(e.ok(['probe', '3', probeScript(e, 'footer.test.mjs', FOOTER)]), /^P3 guards card 3: red now/m);
  landPage(e, 3, 'footer.txt', 'footer\n');
  cutAndFinish(e, 1, 5);
  e.ok(['run', 'fast']);
  e.run(['gate']);
  assert.equal(e.json(['show', '1']).column, 'delivered');

  const { label, wt } = open(e, 4);
  assert.equal(label, 'B3', 'the release is the third batch, so its twin folder is the one the probe names');
  commitFile(wt, 'version.txt', 'version two\n', '4: version two');
  const check = path.join(e.base, 'handed', 'both.mjs');
  writeFile(check, BOTH);
  assert.match(report(e, wt, label, { 4: { state: 'done', proof: 'version.txt' } }, [{ replaces: 'P3', cmd, files: [check], at: before, why: 'the footer check says the same' }]), new RegExp(`^${label} reported: waits for a review`, 'm'));
  const out = judgeAndLand(e, label);
  assert.match(out, new RegExp(`^${label} landed at `, 'm'));
  assert.match(out, /^P3 retired: its twin P1 guards card 3 now$/m);
  assert.deepEqual(standingLabels(e), ['P1', 'P2']);
  e.run(['gate']);

  const show = e.json(['show', '1']);
  assert.equal(show.column, 'delivered', 'a requirement test that is not the one kept keeps its proof');
  assert.deepEqual(show.delivery.tests, [{ criterion: 1, tests: ['P2'], proven: true, wholeSuiteOnly: false }]);
}));
