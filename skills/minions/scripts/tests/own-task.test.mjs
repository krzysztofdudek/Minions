import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, git, Env } from './helpers.mjs';
import { PAGE_FILE } from '../lib/server.mjs';
import { HUB_PAGE } from '../lib/hub.mjs';

const PLAIN = 'Only you reach production, so the release waits for you.';

test('the owner\'s own task is never dispatched nor planned, shows under what he does himself, holds the cards after it, and his tick closes it', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--intake', 'open', '--words', 'go']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  assert.match(e.ok(['add', 'deploy to production', '--for', 'owner', '--words', 'I deploy it myself']), /^1 the owner's own task: he does it himself; his tick closes it/m);
  e.ok(['add', 'announce the release', '--after', '1', '--c', '[see] sent', '--plain', PLAIN]);
  assert.equal(e.json(['show', '1']).column, 'owner');
  const d = e.run(['dispatch', '1', '--here']);
  assert.equal(d.code, 1);
  assert.match(d.err, /card 1 is the owner's own task: he does it himself, and nobody is sent to it/);
  assert.match(d.err, /^try: minions tick 1 --words "…"$/m);
  const next = e.ok(['next']);
  assert.match(next, /^on the owner: 1 task of your own/m);
  assert.doesNotMatch(next, /dispatch 1\b/);
  const state = e.json(['board']);
  assert.ok(!state.next.some((x) => x.cards.includes(1)));
  assert.deepEqual(state.own.map((t) => [t.no, t.proposed, t.holds]), [[1, false, [2]]]);
  assert.ok(!state.waiting.some((w) => (w.cards ?? []).includes(1)));
  const owner = e.ok(['owner']);
  assert.match(owner, /^what you do yourself:\n- 1 deploy to production · holds 2 {3}→ when it is done: minions tick 1 --words "…"$/m);
  assert.match(e.ok(['show', '2']), /^blocked by: card 1$/m);
  const done = e.run(['done', '1', '--note', 'deployed']);
  assert.equal(done.code, 1);
  assert.match(done.err, /closing card 1, the owner's own task/);
  assert.match(e.ok(['tick', '1', '--words', 'deployed it']), /^ticked: 1 done: the owner closed his own task$/m);
  assert.equal(e.json(['show', '1']).column, 'done');
  assert.doesNotMatch(e.ok(['show', '2']), /blocked by/);
  assert.deepEqual(e.json(['board']).own, []);
}));

test('an agent proposes a task for the owner with its plain line and what it is about; it waits as proposed until he takes it or drops it', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--intake', 'open', '--words', 'go']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['add', '--tag', 'feature:work', 'a task', '--c', '[see] ok', '--words', 'w']);
  const bare = e.run(['add', 'ask legal', '--for', 'owner', '--plain', PLAIN]);
  assert.equal(bare.code, 1);
  assert.match(bare.err, /a task for the owner that an agent proposes says what it is about/);
  assert.equal(e.events().filter((x) => x.do === 'card.add').length, 1);
  assert.match(e.run(['add', 'ask legal', '--for', 'owner', '--related', '1']).err, /needs a plain line for the owner/);
  assert.match(e.ok(['add', 'ask legal', '--for', 'owner', '--plain', PLAIN, '--related', '1']), /^2 the owner's own task, proposed by lead: it waits for him to take it \(minions accept 2 --words "…"\) or drop it$/m);
  e.ok(['add', 'call the bank', '--for', 'owner', '--plain', PLAIN, '--why', 'the account']);
  assert.equal(e.json(['show', '2']).column, 'owner');
  assert.match(e.ok(['owner']), /^- 2 ask legal \(proposed by lead\) {3}→ take it: minions accept 2 --words "…" · not yours: minions drop 2 --why "…" --words "…"\n {2}Only you reach production/m);
  e.ok(['drop', '3', '--why', 'no']);
  assert.deepEqual([e.events().at(-1).by, e.events().at(-1).words], ['lead', undefined], 'the console drops a task it proposed without his words');
  e.ok(['accept', '2', '--words', 'I take it']);
  const t = e.json(['board']).own;
  assert.deepEqual(t.map((x) => [x.no, x.proposed, x.related]), [[2, false, [1]]]);
}));

test('a card needs what this machine reaches: the machine says so in its own local settings, dispatch refuses and the moves and the engine\'s plan name what is missing', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
  e.ok(['add', '--tag', 'feature:work', 'run on the test machine', '--needs', 'test-vm', '--needs', 'vpn', '--c', '[see] ok', '--words', 'w']);
  assert.match(e.ok(['show', '1']), /^needs: test-vm \(this machine cannot reach it\), vpn \(this machine cannot reach it\)$/m);
  const d = e.run(['dispatch', '1', '--here']);
  assert.equal(d.code, 1);
  assert.match(d.err, /this machine cannot reach test-vm, vpn: card 1 stays in Ready/);
  assert.match(d.err, /say so: minions reach test-vm vpn$/m);
  assert.match(e.ok(['next']), /card 1 stays in Ready: it needs test-vm and vpn, which this machine cannot reach +→ minions reach test-vm vpn/);
  e.ok(['set', 'runner.worker.cmd', 'node -e 0', '--words', 'a runner']);
  e.ok(['engine', 'on', '--words', 'on']);
  assert.equal(e.json(['board']).next.find((x) => x.cards.includes(1)).waits, 'a machine that reaches test-vm and vpn');
  e.ok(['engine', 'off']);
  assert.match(e.ok(['reach', 'test-vm']), /^this machine reaches: test-vm$/m);
  assert.match(e.ok(['next']), /it needs vpn, which this machine cannot reach/);
  e.ok(['reach', 'vpn']);
  assert.ok(!e.events().some((x) => x.do === 'config' && /reach/.test(x.key)));
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(e.dir, '.minions', 'local', 'reach.json'), 'utf8')).reach, ['test-vm', 'vpn']);
  assert.match(e.ok(['next']), /dispatch 1/);
  assert.match(e.ok(['dispatch', '1', '--here']), /^B1 open/m);
  e.ok(['reach', '--drop', 'vpn']);
  assert.match(e.ok(['reach']), /^this machine reaches: test-vm$/m);
  assert.match(e.run(['add', 'bad', '--needs', 'a b/c', '--words', 'w']).err, /a need is one word/);
}));

test('the hub shows the owner\'s own tasks as items of its first list, each with what it is, why, what waits for it and what he tells an agent, and the board page lists them with what waits on him; neither offers take, drop or done', () => {
  const wall = fs.readFileSync(PAGE_FILE, 'utf8');
  assert.match(wall, /M\.queue = \(st\.waiting \|\| \[\]\)\.filter\(\(w\) => w\.kind !== 'openpr'\)\.concat\(\(st\.own \|\| \[\]\)\.map\(ownItem\), stopItems\(M\)\);/);
  assert.match(wall, /if \(w\.kind === 'task'\) return w\.plain \|\| w\.title;/);
  assert.doesNotMatch(wall, /data-act="taskdone"|data-act="tasknotmine"|owndone|'Take it'|dropcard/);
  const page = fs.readFileSync(HUB_PAGE, 'utf8');
  assert.match(page, /function ownItem\(t\) \{ return \{ kind: 'task', id: 'task-' \+ t\.no,/);
  assert.match(page, /\? ownItem\(\{ no: w\.card, title: w\.title, plain: w\.plain, why: w\.why,/);
  assert.match(page, /if \(w\.kind === 'task'\) return w\.plain \|\| w\.title;/);
  assert.match(page, /if \(w\.kind === 'task'\) return '<section class="sec"><h3 class="lbl">Why<\/h3><p data-k="task-why">/);
  assert.match(page, /name: t\.name \|\| String\(t\.no\), say: t\.say \|\| \[\]/);
  assert.doesNotMatch(page, /data-act="taskdone"|data-act="tasknotmine"/, 'the hub records nothing; the agent records what he says');
  assert.doesNotMatch(page, /owndone|'Take it'|dropcard/, 'nothing on the hub takes or drops a task');
});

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

test('cards handed to another board keep for, needs, result and on, both ways; work in place, edits of cards in work and an agent filing an owner\'s task done are refused', withEnv({ git: false }, (a) => {
  const b = new Env({ git: false });
  try {
    const file = path.join(a.base, 'handed.json');
    a.ok(['init', 'the product', '--words', 'go']);
    a.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
    b.ok(['init', 'the test machine', '--words', 'go']);
    b.ok(['set', 'engine.tags', 'feature:work', '--words', 'the work is on']);
    a.ok(['add', '--tag', 'feature:work', 'sign the release', '--for', 'owner', '--c', '[see] signed', '--words', 'I do it']);
    a.ok(['add', '--tag', 'feature:work', 'import on the test machine', '--needs', 'test-vm', '--c', '[see] ok', '--words', 'w']);
    a.ok(['add', '--tag', 'feature:work', 'analyse the import', '--result', 'record', '--on', 'main', '--c', '[see] ok', '--words', 'w']);
    a.ok(['send', '1', '2', '3', '--to', file]);
    const sent = JSON.parse(fs.readFileSync(file, 'utf8')).cards;
    assert.deepEqual(sent.map((c) => [c.for, c.needs, c.result, c.on]), [['owner', [], 'merge', null], [null, ['test-vm'], 'merge', null], [null, [], 'record', 'main']]);
    b.ok(['take', file, '--words', 'work these']);
    assert.equal(b.json(['show', '1']).column, 'owner');
    assert.match(b.run(['dispatch', '2', '--here']).err, /this machine cannot reach test-vm/);
    assert.match(b.ok(['show', '3']), /^result: record from main$/m);
    const bad = JSON.parse(fs.readFileSync(file, 'utf8'));
    bad.cards[1].needs = ['a b'];
    fs.writeFileSync(file, JSON.stringify(bad));
    assert.match(b.run(['take', file, '--words', 'again']).err, /card 2 of the file: a need is one word/);
    assert.match(a.run(['land', '--here', '2']).err, /this machine cannot reach test-vm: card 2 is not landed here/);
    a.ok(['add', '--tag', 'feature:work', 'a page', '--c', '[see] ok', '--words', 'w']);
    a.ok(['dispatch', '4', '--here']);
    assert.match(a.run(['edit', '4', '--needs', 'test-vm', '--words', 'w']).err, /card 4 is in work in B1: what it needs changes only out of a batch/);
    assert.match(a.run(['edit', '4', '--result', 'record', '--words', 'w']).err, /card 4 is in work in B1: where its result goes changes only out of a batch/);
    assert.match(a.run(['add', 'call the bank', '--for', 'owner', '--plain', PLAIN, '--why', 'the account', '--done']).err, /a task for the owner is closed only by his words/);
  } finally {
    fs.rmSync(b.base, { recursive: true, force: true });
  }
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
