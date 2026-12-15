import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, git, PROCESSES } from './helpers.mjs';
import { act } from '../lib/server.mjs';
import { testClock } from '../lib/clock.mjs';

const PLAIN = 'You would see the analysis before you decide.';
const wtOf = (out) => out.match(/^B\d+ open: .* · (.+)$/m)[1];

function ideas(e) {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'an item from the meeting', '--kind', 'idea', '--plain', PLAIN]);
  e.ok(['add', 'another item', '--kind', 'idea', '--plain', 'You would hear about it sooner.']);
}

test('consider moves an idea into Considering without the owner; --back returns it; every view shows the column', withEnv({ git: false }, (e) => {
  ideas(e);
  const shot = path.join(e.base, 'analysis.html');
  fs.writeFileSync(shot, '<p>analysis</p>');
  e.ok(['exhibit', '1', shot, '--caption', 'the analysis']);
  const out = e.ok(['consider', '1', '--note', 'analysing it this week']);
  assert.match(out, /^1 in consideration: nobody works it until the owner accepts/m);
  assert.match(out, /^next: minions accept 1 --words/m);
  const ev = e.events().find((x) => x.do === 'card.consider');
  assert.equal(ev.by, 'lead');
  assert.equal(ev.note, 'analysing it this week');
  assert.equal(e.json(['show', '1']).column, 'considering');
  assert.match(e.ok(['show', '1']), /^considered: by lead at .*: analysing it this week$/m);
  const next = e.ok(['next']);
  assert.match(next, /^cards: 1 ideas · 1 considering · 0 ready/m);
  assert.match(next, /^on the owner: 0 questions written · 1 thing to write up · 1 idea to accept or put away {5}→ minions owner$/m);
  assert.match(next, /^\d\. card 1 is in consideration: an item from the meeting: settle it, or write it up for the owner → minions ask .* --blocks 1$/m);
  assert.match(e.ok(['list', 'cards']), /^1 · an item from the meeting .* · considering$/m);
  assert.deepEqual(e.json(['list', 'cards', '--column', 'considering']).cards.map((c) => c.no), [1]);
  assert.match(e.ok(['board']), /^IDEAS \(1\)\n {2}2 · another item {3}\[idea\]\nCONSIDERING \(1\)\n {2}1 · an item from the meeting {3}\[idea\]\nREADY \(0\)/m);
  assert.match(e.ok(['owner']), /^1\. 2 {3}→ minions accept 2 --words "…"\n {3}A new idea, not agreed yet: You would hear about it sooner\.$/m);
  const b = e.json(['board']);
  assert.deepEqual(b.columns.ideas.map((c) => c.no), [2]);
  const c = b.columns.considering[0];
  assert.equal(c.no, 1);
  assert.equal(c.plain, PLAIN);
  assert.deepEqual(c.exhibits.map((x) => ({ ...x, url: x.url.replace(/\?v=[0-9a-f]{64}$/, '') })), [{ file: '1/analysis.html', caption: 'the analysis', url: 'exhibit/1/analysis.html' }]);
  assert.match(c.considered, /^considered by lead/);
  assert.deepEqual(b.waiting.map((x) => [x.kind, x.item]), [['idea', '2']]);
  assert.deepEqual(b.settle.map((x) => [x.kind, x.cards, x.console]), [['considering', [1], true]]);
  assert.match(e.ok(['consider', '1', '--back']), /^1 back: ideas$/m);
  assert.equal(e.json(['show', '1']).column, 'ideas');
  assert.doesNotMatch(e.ok(['next']), /considering/);
}));

test('a card leaves Considering by accept, defer or drop as an idea does', withEnv({ git: false }, (e) => {
  ideas(e);
  e.ok(['add', 'a third item', '--kind', 'idea', '--plain', PLAIN]);
  e.ok(['consider', '1-3']);
  const r = e.run(['accept', '1']);
  assert.equal(r.code, 1);
  assert.match(r.err, /taking in the idea 1 is the owner's: it needs his exact words/);
  assert.match(e.ok(['accept', '1', '--words', 'take it']), /accepted 1: ready/);
  e.ok(['defer', '2', '--why', 'later']);
  e.ok(['drop', '3', '--why', 'not now']);
  assert.deepEqual([1, 2, 3].map((n) => e.json(['show', String(n)]).column), ['ready', 'parked', 'dropped']);
  e.ok(['reopen', '2', '--why', 'now']);
  assert.equal(e.json(['show', '2']).column, 'considering');
  const again = e.run(['consider', '2']);
  assert.match(again.err, /card 2 is in consideration already/);
  assert.match(e.ok(['consider', '1', '--note', 'a card in Ready too']), /^1 out of Ready while it is analysed: nobody works it until it is back in Ready$/m);
  assert.equal(e.json(['show', '1']).column, 'considering');
  assert.match(e.run(['consider', '1']).err, /card 1 is in consideration already/);
  assert.match(e.run(['consider', '3']).err, /card 3 is dropped: bring it back first/);
  assert.match(e.run(['dispatch', '2']).err, /card 2 waits in considering: only accepted cards are worked\ntry: minions accept 2 --words "<the owner's exact words>"$/m);
}));

test('a refused dispatch names the owner\'s words only for a card that needs them: a task the console filed is accepted without them', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'a task', '--plain', PLAIN]);
  assert.equal(e.json(['show', '1']).column, 'ideas');
  assert.match(e.run(['dispatch', '1']).err, /card 1 waits in ideas: only accepted cards are worked\ntry: minions accept 1$/m);
}));

test('an idea shows as considered while a card that came from it is in work, and the view says which card', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'an item from the meeting', '--kind', 'idea', '--plain', PLAIN]);
  e.ok(['add', 'analyse the item', '--from', '1', '--c', '[see] analysed', '--words', 'analyse it']);
  assert.equal(e.json(['show', '1']).column, 'ideas');
  const wt = wtOf(e.ok(['dispatch', '2']));
  assert.equal(e.json(['show', '1']).column, 'considering');
  assert.match(e.ok(['show', '1']), /^considered: while card 2 \(analyse the item\) is in work, with nobody moving it$/m);
  const c = e.json(['board']).columns.considering[0];
  assert.equal(c.considered, 'considered while card 2 (analyse the item) is in work, with nobody moving it');
  assert.equal(e.events().filter((x) => x.do === 'card.consider').length, 0);
  const back = e.run(['consider', '1', '--back']);
  assert.equal(back.code, 1);
  assert.match(back.err, /card 1 is in consideration while card 2 is in work, and nobody moved it there/);
  git(wt, 'commit', '-q', '--allow-empty', '-m', '2: analysis');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  assert.equal(e.json(['show', '1']).column, 'ideas');
}));

test('an idea goes into consideration by the command, a card in Ready goes out of Ready for analysis, a second try is refused, and the board page has no such act', withEnv({ git: false }, async (e) => {
  ideas(e);
  e.ok(['add', 'a ready card', '--c', '[see] ok', '--words', 'w']);
  assert.equal((await act(e.dir, { do: 'consider', cards: '1' })).ok, false, 'the page takes nothing into consideration');
  assert.equal(e.json(['show', '1']).column, 'ideas');
  assert.match(e.ok(['consider', '1', '--words', 'take it in']), /^1 in consideration: nobody works it until the owner accepts/m);
  const ev = e.events().find((x) => x.do === 'card.consider');
  assert.equal(ev.by, 'owner');
  assert.equal(ev.words, 'take it in');
  assert.equal(e.json(['show', '1']).column, 'considering');
  const again = e.run(['consider', '1', '--words', 'again']);
  assert.equal(again.code, 1);
  assert.match(again.all, /card 1 is in consideration already/);
  assert.match(e.ok(['consider', '3', '--words', 'that one']), /^3 out of Ready while it is analysed: nobody works it until it is back in Ready$/m);
  assert.equal(e.json(['show', '3']).column, 'considering');
}));

test('consider takes a card in Ready out of Ready for analysis: dispatch leaves it alone, next names it, accept puts it back in Ready', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'a ready card', '--c', '[see] ok', '--words', 'w']);
  assert.equal(e.json(['show', '1']).column, 'ready');
  const out = e.ok(['consider', '1', '--note', 'analysing it with him']);
  assert.match(out, /^1 out of Ready while it is analysed: nobody works it until it is back in Ready$/m);
  assert.match(out, /^next: minions accept 1 --words/m);
  assert.equal(e.events().find((x) => x.do === 'card.consider').by, 'lead');
  assert.equal(e.json(['show', '1']).column, 'considering');
  assert.match(e.run(['dispatch', '1']).err, /card 1 is out of Ready while it is analysed: nobody works it until it is back in Ready/);
  assert.match(e.ok(['next']), /^out of Ready while it is analysed, so nobody works it: card 1 \(a ready card\), held by the session lead/m);
  assert.match(e.ok(['show', '1']), /^held by: the session lead, which plans it with the owner, until it has left it alone for 30 min$/m);
  assert.match(e.ok(['accept', '1', '--words', 'go on with it']), /^back in Ready: 1 · /m);
  assert.equal(e.json(['show', '1']).column, 'ready');
}));

test('show names the session that analyses a card taken out of Ready, and consider --back returns it without words', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'a ready card', '--c', '[see] ok', '--words', 'w']);
  assert.match(e.ok(['consider', '1', '--note', 'analysing it'], { env: { MINIONS_BY: 'analyst-7' } }), /^1 out of Ready while it is analysed/m);
  assert.equal(e.events().find((x) => x.do === 'card.consider').by, 'analyst-7');
  assert.match(e.ok(['show', '1']), /^held by: the session analyst-7, which plans it with the owner, until it has left it alone for 30 min$/m);
  assert.match(e.ok(['consider', '1', '--back']), /^1 back: ready$/m);
  assert.equal(e.json(['show', '1']).column, 'ready');
  assert.match(e.run(['consider', '1', '--back']).err, /card 1 is not in consideration: it is ready/);
}));

test('no lead call takes a card out of Ready while it is analysed, not even after the stale time', { skip: PROCESSES && 'the clock lives in the memory of the test process' }, withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'a ready card', '--c', '[see] ok', '--words', 'w']);
  e.ok(['consider', '1', '--note', 'analysing it']);
  assert.deepEqual(e.json(['board']).settle.filter((x) => x.kind === 'considering'), []);
  testClock.shift(31 * 60000);
  assert.deepEqual(e.json(['board']).settle.filter((x) => x.kind === 'considering'), []);
  assert.equal(e.json(['show', '1']).column, 'considering');
  assert.doesNotMatch(e.ok(['show', '1']), /^held by: the session/m);
}));

test('a worker report leaves a card taken out of Ready where it is: dispatch refuses it until it is back in Ready', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'the card of the batch', '--c', '[see] ok', '--words', 'w']);
  e.ok(['add', 'a card under analysis', '--c', '[see] ok', '--words', 'w']);
  e.ok(['consider', '2']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  git(wt, 'commit', '-q', '--allow-empty', '-m', '1: work');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  assert.equal(e.json(['show', '2']).column, 'considering');
  assert.match(e.run(['dispatch', '2']).err, /card 2 is out of Ready while it is analysed: nobody works it until it is back in Ready/);
  assert.match(e.ok(['consider', '2', '--back']), /^2 back: ready$/m);
  assert.equal(e.json(['show', '2']).column, 'ready');
}));

test('an agent of the board is refused when it takes a card in Ready out for analysis, with nothing recorded and a question for the owner; the console and a session beside the board still take it out without words', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'the card of the batch', '--c', '[see] ok', '--words', 'w']);
  e.ok(['add', 'a ready card', '--c', '[see] ok', '--words', 'w']);
  e.ok(['add', 'another ready card', '--c', '[see] ok', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  const writer = e.events()[0].id.split('.')[0];
  const before = e.events().length;
  const refusal = (opts) => {
    const r = e.run(['consider', '2', '--note', 'analysing it'], opts);
    assert.equal(r.code, 1, r.all);
    assert.match(r.err, /card 2 is in Ready: taking it out for analysis needs the owner's say-so, and this call comes from \S+, an agent of this board; nothing is recorded$/m);
    assert.match(r.err, /^do: ask him whether card 2 goes out of Ready to be looked into: .* ask "<one question>\?" .* --blocks 2; his question holds it until he answers$/m);
    assert.equal(e.events().length, before, 'nothing is recorded');
  };
  refusal({ cwd: wt });
  refusal({ env: { MINIONS_AGENT: `${writer}-A7`, MINIONS_BY: 'lead', MINIONS_ROOT: e.dir } });
  assert.equal(e.json(['show', '2']).column, 'ready');
  assert.match(e.ok(['consider', '2', '--note', 'analysing it with him']), /^2 out of Ready while it is analysed: nobody works it until it is back in Ready$/m);
  assert.equal(e.events().filter((x) => x.do === 'card.consider').at(-1).by, 'lead');
  assert.match(e.ok(['consider', '3'], { env: { MINIONS_BY: 'analyst-8' } }), /^3 out of Ready while it is analysed/m);
  assert.equal(e.events().filter((x) => x.do === 'card.consider').at(-1).by, 'analyst-8');
}));
