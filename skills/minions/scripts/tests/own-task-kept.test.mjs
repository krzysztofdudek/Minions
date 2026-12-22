import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, git } from './helpers.mjs';

const PLAIN = 'Only you reach production, so the release waits for you.';

test('a found entry carries for, needs, result and on; a takeover refuses what no worker here may carry; a card this machine cannot reach does not hold its area', withEnv({}, (e) => {
  e.ok(['init', 'g', '--intake', 'open', '--check', 'fast=node -e 0', '--words', 'go']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['add', '--tag', 'feature:work', 'a page', '--c', '[see] ok', '--area', 'pages', '--words', 'w']);
  const wt = e.ok(['dispatch', '1']).match(/^B\d+ open: .* · (.+)$/m)[1];
  fs.writeFileSync(path.join(wt, 'p.txt'), 'p\n');
  git(wt, 'add', '-A');
  git(wt, 'commit', '-q', '-m', '1: p');
  const bad = e.run(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { 1: 'done' }, found: [{ criteria: ['[see] it is settled'], breaks: { card: 1, quote: 'ok' }, title: 'x', plain: PLAIN, for: 'lead' }] }) });
  assert.match(bad.err, /found entry 1: for is owner/);
  e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { 1: 'done' }, found: [
    { criteria: ['[see] it is settled'], breaks: { card: 1, quote: 'ok' }, title: 'sign the release', plain: PLAIN, why: 'only he reaches production', kind: 'task', area: 'release', for: 'owner' },
    { criteria: ['[see] it is settled'], breaks: { card: 1, quote: 'ok' }, title: 'import on the test machine', plain: PLAIN, kind: 'task', area: 'import', needs: ['test-vm'] },
    { criteria: ['[see] it is settled'], breaks: { card: 1, quote: 'ok' }, title: 'a prototype', plain: PLAIN, kind: 'task', area: 'proto', result: 'show' },
  ] }) });
  assert.equal(e.json(['show', '2']).column, 'owner');
  assert.match(e.ok(['show', '3']), /^needs: test-vm \(this machine cannot reach it\)$/m);
  assert.match(e.ok(['show', '4']), /^result: show/m);
  e.ok(['add', '--tag', 'feature:work', 'rename the endpoint', '--area', 'import', '--c', '[see] ok', '--words', 'w']);
  assert.match(e.ok(['next']), /dispatch 5$/m);
  e.ok(['accept', '3', '4', '--words', 'take them']);
  e.ok(['reach', 'test-vm']);
  e.ok(['dispatch', '3']);
  e.ok(['reach', '--drop', 'test-vm']);
  assert.match(e.run(['takeover', 'B2', '--why', 'ended']).err, /this machine cannot reach test-vm, which B2 needs: no worker takes it over here/);
  e.ok(['dispatch', '4']);
  assert.match(e.run(['edit', '4', '--kind', 'requirement', '--words', 'agree on it']).err, /card 4 is in work in B3: it becomes a requirement only out of a batch/);
}));

test('a finding of a reviewer keeps for and needs and refuses a value a card would refuse; what an accepted card needs is changed by the console or the owner, never by an agent', withEnv({}, (e) => {
  e.ok(['init', 'g', '--check', 'fast=node -e 0', '--words', 'go']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['add', '--tag', 'feature:work', 'the import', '--c', '[see] ok', '--area', 'import', '--words', 'w']);
  const wt = e.ok(['dispatch', '1']).match(/^B\d+ open: .* · (.+)$/m)[1];
  fs.writeFileSync(path.join(wt, 'i.txt'), 'i\n');
  git(wt, 'add', '-A');
  git(wt, 'commit', '-q', '-m', '1: i');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  const code = e.ok(['review', '--debt']).match(/--code (\w+)/)[1];
  const bad = e.run(['verdict', 'V1', '--code', code, '-'], { input: JSON.stringify({ findings: [{ done: ['[see] it is settled'], breaks: { card: 1, quote: 'ok' }, title: 'x', plain: PLAIN, blocks: false, needs: ['a b'] }], covered: 'all' }) });
  assert.match(bad.err, /finding 1 \("x"\): needs is a list of names/);
  e.ok(['verdict', 'V1', '--code', code, '-'], { input: JSON.stringify({ findings: [
    { done: ['[see] it is settled'], breaks: { card: 1, quote: 'ok' }, title: 'drops rows on the test machine', plain: PLAIN, why: 'rows go missing', blocks: false, about: 1, kind: 'task', needs: ['test-vm'] },
    { done: ['[see] it is settled'], breaks: { card: 1, quote: 'ok' }, title: 'rotate the production key', plain: PLAIN, why: 'only he reaches it', blocks: false, about: 1, kind: 'task', for: 'owner' },
  ], covered: 'all' }) });
  assert.match(e.ok(['show', '2']), /^needs: test-vm \(this machine cannot reach it\)$/m);
  assert.equal(e.json(['show', '3']).column, 'owner');
  e.ok(['add', '--tag', 'feature:work', 'another', '--c', '[see] ok', '--needs', 'vpn', '--words', 'w']);
  assert.match(e.run(['edit', '4', '--needs', '', '--by', 'agentA']).err, /on an accepted card, changing what card 4 needs is the console's: this call comes from agentA/);
  e.ok(['edit', '4', '--needs', '']);
  assert.deepEqual([e.events().at(-1).by, e.events().at(-1).words], ['lead', undefined]);
}));
