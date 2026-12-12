import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, commitFile, wtOf, codeOf } from './helpers.mjs';
import { readBoard } from '../lib/boards.mjs';
import { tamperedFile } from '../lib/probes.mjs';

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

function inbox(e, label, data) {
  const dir = path.join(e.dir, '.minions', 'local', 'inbox');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${label}.json`), JSON.stringify(data));
}

function tampered(e) {
  const [p] = [...readBoard(e.dir).probes.values()];
  return tamperedFile(e.dir, p);
}

function reportInPlace(e, text) {
  writeFile(probeFile(e), SAYS(text));
  const wt = wtOf(e.ok(['dispatch', '2']));
  commitFile(wt, 'about.txt', `${text}\n`, `2: ${text}`);
  const cards = { 2: { state: 'done', proof: 'about.txt' } };
  assert.match(e.ok(['report', 'B2', '-'], { cwd: wt, input: JSON.stringify({ cards }) }), /^B2 reported: waits for a review/m);
}

test('a change in place that the review of its batch clears is registered as the probe\'s text: the probe reads as unchanged, and a change after that reads as changed', withEnv({}, (e) => {
  standingAbout(e);
  e.ok(['set', 'review.clears', 'true', '--words', 'reviewers may clear what they looked at']);
  reportInPlace(e, 'version two');
  const d = e.ok(['review', 'B2']);
  assert.match(e.ok(['brief', 'V1']), /^Changes to what protects, not cleared \(1\); you judge each one:$/m);
  assert.match(e.ok(['brief', 'V1']), /^- P1: changed in place by B2, file p\/about\.mjs: recorded ".*version one.*"; now ".*version two.*"$/m);
  assert.equal(tampered(e), 'p/about.mjs');
  inbox(e, 'V1', { findings: [], flags: [] });
  const refused = e.run(['verdict', 'V1', '--code', codeOf(d)]);
  assert.equal(refused.code, 1, refused.all);
  assert.match(refused.err, /V1 leaves 1 change to what protects unjudged \(P1\); nothing is recorded/);
  inbox(e, 'V1', { findings: [], flags: [{ flag: 'P1', clear: 'the page says version two now, and the probe checks that' }] });
  e.ok(['verdict', 'V1', '--code', codeOf(d)]);
  assert.equal(tampered(e), null);
  writeFile(probeFile(e), SAYS('version three'));
  assert.equal(tampered(e), 'p/about.mjs');
}));

test('the owner\'s fine on a standing probe changed in place registers the change: the probe reads as unchanged, and a change after that reads as changed', withEnv({}, (e) => {
  standingAbout(e);
  reportInPlace(e, 'version two');
  assert.match(e.ok(['fine', 'P1', '--words', 'the probe checks version two now, that is right']), /^P1: the protection change is fine; the flag clears$/m);
  assert.equal(tampered(e), null);
  assert.equal(e.run(['fine', 'P1', '--words', 'again']).code, 1);
  writeFile(probeFile(e), SAYS('version three'));
  assert.equal(tampered(e), 'p/about.mjs');
}));

test('a change in place that the review doubts is not registered: it still reads as changed, and the doubt goes to the lead', withEnv({}, (e) => {
  standingAbout(e);
  e.ok(['set', 'review.clears', 'true', '--words', 'reviewers may clear what they looked at']);
  reportInPlace(e, 'version two');
  const d = e.ok(['review', 'B2']);
  inbox(e, 'V1', { findings: [], flags: [{ flag: 'P1', doubt: 'The probe now checks a sentence the page does not show.' }] });
  assert.match(e.ok(['verdict', 'V1', '--code', codeOf(d)]), /· doubts P1 to the lead \(L1\)$/m);
  assert.equal(tampered(e), 'p/about.mjs');
}));

function doubtedAndAsked(e) {
  standingAbout(e);
  e.ok(['set', 'review.clears', 'true', '--words', 'reviewers may clear what they looked at']);
  reportInPlace(e, 'version two');
  const d = e.ok(['review', 'B2']);
  inbox(e, 'V1', { findings: [], flags: [{ flag: 'P1', doubt: 'The probe now checks a sentence the page does not show.' }] });
  e.ok(['verdict', 'V1', '--code', codeOf(d)]);
  e.ok(['ask', 'The check of the about page was changed in place: keep that?', '--context', 'A check that guards the about page was rewritten while other work was done.', '--option', 'keep the change => the check stays as it was rewritten', '--option', 'restore what protected => a card puts the first check back', '--recommend', '1', '--because', 'the page says version two now', '--meanwhile', '1', '--act', '2 restore P1']);
  e.ok(['lead', 'L1', '--asked', 'Q1', '--note', 'his check']);
}

test('the owner keeps a change in place that the review doubted: his answer marks it fine, so the probe reads as unchanged, and a change after that reads as changed', withEnv({}, (e) => {
  doubtedAndAsked(e);
  assert.equal(tampered(e), 'p/about.mjs');
  const kept = e.run(['answer', 'Q1', '--pick', '1', '--words', 'keep it, the check is right']);
  assert.equal(kept.code, 0, kept.all);
  assert.match(kept.all, /^P1: the protection change is fine; the flag clears$/m);
  assert.equal(tampered(e), null);
  writeFile(probeFile(e), SAYS('version three'));
  assert.equal(tampered(e), 'p/about.mjs');
}));

test('the owner asks for a change in place to be put back: the card that does it asks for the recorded text, not for a retired probe to return', withEnv({}, (e) => {
  doubtedAndAsked(e);
  const restored = e.run(['answer', 'Q1', '--pick', '2', '--words', 'put the first check back']);
  assert.equal(restored.code, 0, restored.all);
  const titles = [...readBoard(e.dir).cards.values()].map((c) => c.title);
  assert.ok(titles.includes('Put back the recorded text of a check that was changed in place'), titles.join(' | '));
  assert.equal(tampered(e), 'p/about.mjs');
}));

test('a change in place that no batch review judged is listed for the next debt review, and a clearance there registers it', withEnv({}, (e) => {
  standingAbout(e);
  reportInPlace(e, 'version two');
  const d2 = e.ok(['review', 'B2']);
  inbox(e, 'V1', { findings: [], flags: [] });
  e.ok(['verdict', 'V1', '--code', codeOf(d2)]);
  assert.equal(tampered(e), 'p/about.mjs');
  e.ok(['set', 'review.clears', 'true', '--words', 'reviewers may clear what they looked at']);
  const debt = e.ok(['review', '--debt']);
  assert.match(e.ok(['brief', 'V2']), /^- P1: changed in place by B2, file p\/about\.mjs/m);
  inbox(e, 'V2', { findings: [], flags: [{ flag: 'P1', clear: 'the page says version two now, and the probe checks that' }] });
  e.ok(['verdict', 'V2', '--code', codeOf(debt)]);
  assert.equal(tampered(e), null);
}));

test('a change in place that a review cleared does not settle a later retirement of the probe: the retirement still goes to the debt review', withEnv({}, (e) => {
  standingAbout(e);
  e.ok(['set', 'review.clears', 'true', '--words', 'reviewers may clear what they looked at']);
  reportInPlace(e, 'version two');
  const d = e.ok(['review', 'B2']);
  inbox(e, 'V1', { findings: [], flags: [{ flag: 'P1', clear: 'the page says version two now, and the probe checks that' }] });
  e.ok(['verdict', 'V1', '--code', codeOf(d)]);
  e.ok(['probe', 'retire', 'P1', '--why', 'the about page is gone', '--words', 'retire it']);
  e.ok(['review', '--debt']);
  assert.match(e.ok(['brief', 'V2']), /^- P1: retired/m);
}));

test('after the owner answered a doubt about a probe, a later change to that probe reaches the batch review and is judged there: the answer covers the change it was about', withEnv({}, (e) => {
  doubtedAndAsked(e);
  const kept = e.run(['answer', 'Q1', '--pick', '1', '--words', 'keep it, the check is right']);
  assert.equal(kept.code, 0, kept.all);
  assert.equal(tampered(e), null);
  e.ok(['add', '--tag', 'feature:work', 'the about page says version three', '--c', '[run] green', '--class', 'critical', '--area', 'about', '--words', 'it says version three now']);
  writeFile(probeFile(e), SAYS('version three'));
  const wt = wtOf(e.ok(['dispatch', '3']));
  commitFile(wt, 'about.txt', 'version three\n', '3: version three');
  const cards = { 3: { state: 'done', proof: 'about.txt' } };
  assert.match(e.ok(['report', 'B3', '-'], { cwd: wt, input: JSON.stringify({ cards }) }), /^B3 reported: waits for a review/m);
  const d = e.ok(['review', 'B3']);
  assert.match(d, /^V2 open: batch B3/m);
  const shown = e.ok(['brief', 'V2']);
  assert.match(shown, /^Changes to what protects, not cleared \(1\); you judge each one:$/m);
  assert.match(shown, /^- P1: changed in place by B3, file p\/about\.mjs: recorded ".*version two.*"; now ".*version three.*"$/m);
  inbox(e, 'V2', { findings: [], flags: [] });
  const refused = e.run(['verdict', 'V2', '--code', codeOf(d)]);
  assert.equal(refused.code, 1, refused.all);
  assert.match(refused.err, /V2 leaves 1 change to what protects unjudged \(P1\); nothing is recorded/);
  inbox(e, 'V2', { findings: [], flags: [{ flag: 'P1', clear: 'the page says version three now, and the probe checks that' }] });
  e.ok(['verdict', 'V2', '--code', codeOf(d)]);
  assert.equal(tampered(e), null);
}));
