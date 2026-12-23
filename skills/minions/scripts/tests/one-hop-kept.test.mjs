import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, git, commitFile, codeOf, probeScript, inlineScript, handedIn } from './helpers.mjs';

const wtOf = (out) => out.match(/^B\d+ open: .* · (.+)$/m)[1];
const col = (e, no) => e.json(['show', String(no)]).column;
const cls = (e, no) => e.json(['show', String(no)]).class;
const added = (e, no) => e.events().find((x) => x.do === 'card.add' && x.no === no);

function inbox(e, label, data) {
  const dir = path.join(e.dir, '.minions', 'local', 'inbox');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${label}.json`), JSON.stringify(data));
}

const until = (file) => `import fs from 'node:fs';\nprocess.exit(fs.existsSync(${JSON.stringify(file)}) ? 0 : 1);\n`;

function work(e, no, batch, input) {
  const wt = wtOf(e.ok(['dispatch', String(no)]));
  commitFile(wt, `card-${no}.txt`, 'x\n', `${no}: work`);
  if (input) return e.ok(['report', batch, '-'], { cwd: wt, input: JSON.stringify(input) });
  return e.ok(['report', batch, '-'], { cwd: wt, input: handedIn([no], `card-${no}.txt`) });
}

function ownerCardFixed(e, { see = false } = {}) {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['add', '--tag', 'feature:work', 'owner card', '--c', '[see] reads well', '--area', 'a', '--words', 'make it']);
  work(e, 1, 'B1');
  const d = e.ok(['review', '--debt']);
  inbox(e, 'V1', { findings: [], covered: 'all' });
  e.ok(['verdict', 'V1', '--code', codeOf(d)]);
  const probe = inlineScript(until('card-2.txt'));
  assert.match(e.ok(['add', '--plain', 'The owner would lose time.', 'one misses a case', '--kind', 'defect', '--caused-by', '1', '--probe', probe, ...(see ? ['--c', '[see] the case reads right'] : [])]), /^2 ready \(defect caused by 1\)/m);
}

test('one hop: a proven defect in the owner\'s card goes to Ready as routine and its landing adds nothing to the debt under balanced', withEnv({}, (e) => {
  ownerCardFixed(e);
  assert.equal(col(e, 2), 'ready');
  assert.equal(cls(e, 2), 'routine');
  assert.match(e.ok(['health']), /debt: 0 cards/);
  assert.match(work(e, 2, 'B2'), /B2 landed at/);
  assert.equal(col(e, 2), 'done');
  assert.match(e.ok(['health']), /debt: 0 cards/);
  assert.doesNotMatch(e.ok(['next']), /review --debt/);
}));

test('one hop: a proven defect found in the fix of a defect waits in ideas, by caused_by and by the scope of the batch or review it comes from', withEnv({}, (e) => {
  ownerCardFixed(e, { see: true });
  const fail = probeScript(e, 'fail.mjs', 'process.exit(1)\n');
  const r = work(e, 2, 'B2', { cards: { 2: { state: 'done', no_test: 'no test of the suite can show this fault' } }, found: [{ breaks: { card: 1, quote: 'reads well' }, plain: 'The owner would lose time.', title: 'the fix leaks', kind: 'defect', probe: fail }] });
  assert.match(r, /filed 3 ideas/);
  assert.equal(col(e, 3), 'ideas');
  assert.deepEqual(added(e, 3).caused_by, []);
  assert.match(e.ok(['add', '--plain', 'The owner would lose time.', 'the fix broke the list', '--kind', 'defect', '--caused-by', '2', '--probe', fail]), /^4 ideas/m);
  const d = e.ok(['review', '--debt']);
  assert.match(d, /V2 open: the debt of 1 batch \(1 card/);
  const probe = inlineScript(until('more.txt'));
  inbox(e, 'V2', { findings: [{ breaks: { card: 1, quote: 'reads well' }, plain: 'The owner would lose time.', title: 'charged to nobody', why: 'x', blocks: false, probe }, { breaks: { card: 1, quote: 'reads well' }, plain: 'The owner would lose time.', title: 'charged to the fix', why: 'y', blocks: false, probe, about: 2 }] });
  assert.match(e.ok(['verdict', 'V2', '--code', codeOf(d)]), /V2 findings: 1 batch leaves the debt · 2 cards filed \(5 6\)/);
  assert.deepEqual([col(e, 5), col(e, 6)], ['ideas', 'ideas']);
  assert.deepEqual(added(e, 5).caused_by, []);
  assert.deepEqual(added(e, 6).caused_by, [added(e, 2).id]);
}));

test('one hop: a defect charged to a critical card is critical', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['add', '--tag', 'feature:work', 'secure it', '--c', '[see] it is safe', '--class', 'critical', '--area', 'auth', '--words', 'make it safe']);
  assert.match(work(e, 1, 'B1'), /waits for a review/);
  const rv = e.ok(['review', 'B1']);
  const probe = inlineScript(until('card-2.txt'));
  inbox(e, 'V1', { findings: [{ done: ['[see] it is settled'], beyond: true, plain: 'The owner would lose time.', title: 'a side door', why: 'anyone gets in', blocks: false, probe, about: 1 }] });
  assert.match(e.ok(['verdict', 'V1', '--code', codeOf(rv)]), /V1 approve: B1 · 1 card filed \(2\)/);
  assert.equal(col(e, 2), 'ideas', 'a finding that does not block waits as an idea, even with a probe that fails');
  assert.match(e.ok(['add', '--plain', 'The owner would lose time.', 'a back door', '--kind', 'defect', '--caused-by', '1', '--probe', probe]), /^3 ready/m);
  assert.equal(cls(e, 3), 'critical');
}));

test('one hop: a decision that accepts defects lets a defect found in a fix in', withEnv({}, (e) => {
  ownerCardFixed(e);
  work(e, 2, 'B2');
  const fail = probeScript(e, 'fail.mjs', 'process.exit(1)\n');
  e.ok(['decide', 'fix every defect', '--scope', 'lead', '--accepts', 'kind:defect', '--words', 'every defect is worked']);
  assert.match(e.ok(['add', '--plain', 'The owner would lose time.', 'the fix broke the footer', '--kind', 'defect', '--caused-by', '2', '--probe', fail]), /^3 ready \(rule D1\)/m);
  assert.match(e.ok(['add', '--plain', 'The owner would lose time.', 'the fix looks off', '--kind', 'defect', '--caused-by', '2']), /^4 ready \(rule D1\)/m);
}));
