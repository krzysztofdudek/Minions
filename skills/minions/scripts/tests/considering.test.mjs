import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, git } from './helpers.mjs';
import { act } from '../lib/server.mjs';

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
  assert.match(next, /^on the owner: 1 idea · 1 in consideration/m);
  assert.match(e.ok(['list', 'cards']), /^1 · an item from the meeting .* · considering$/m);
  assert.deepEqual(e.json(['list', 'cards', '--column', 'considering']).cards.map((c) => c.no), [1]);
  assert.match(e.ok(['board']), /^IDEAS \(1\)\n {2}2 · another item {3}\[idea\]\nCONSIDERING \(1\)\n {2}1 · an item from the meeting {3}\[idea\]\nREADY \(0\)/m);
  const owner = e.ok(['owner']);
  assert.match(owner, /\d\. 1 card in consideration: 1 an item from the meeting {3}→ minions accept <cards> --words "…"\n {3}1 an item from the meeting: You would see the analysis before you decide\.\n {6}exhibits: 1\/analysis\.html \(the analysis\)\n {6}considered by lead at .*: analysing it this week/);
  const b = e.json(['board']);
  assert.deepEqual(b.columns.ideas.map((c) => c.no), [2]);
  const c = b.columns.considering[0];
  assert.equal(c.no, 1);
  assert.equal(c.plain, PLAIN);
  assert.deepEqual(c.exhibits.map((x) => ({ ...x, url: x.url.replace(/\?v=[0-9a-f]{64}$/, '') })), [{ file: '1/analysis.html', caption: 'the analysis', url: 'exhibit/1/analysis.html' }]);
  assert.match(c.considered, /^considered by lead/);
  const w = b.waiting.find((x) => x.kind === 'considering');
  assert.deepEqual(w.cards, [1]);
  assert.equal(w.plains['1'], PLAIN);
  assert.equal(w.exhibitsOf['1'][0].caption, 'the analysis');
  assert.match(w.considered['1'], /analysing it this week/);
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
  assert.match(r.err, /accepting cards is the owner's/);
  assert.match(e.ok(['accept', '1', '--words', 'take it']), /accepted 1: ready/);
  e.ok(['defer', '2', '--why', 'later']);
  e.ok(['drop', '3', '--why', 'not now']);
  assert.deepEqual([1, 2, 3].map((n) => e.json(['show', String(n)]).column), ['ready', 'parked', 'dropped']);
  e.ok(['reopen', '2', '--why', 'now']);
  assert.equal(e.json(['show', '2']).column, 'considering');
  const again = e.run(['consider', '2']);
  assert.match(again.err, /card 2 is in consideration already/);
  const ready = e.run(['consider', '1']);
  assert.equal(ready.code, 1);
  assert.match(ready.err, /card 1 is accepted already \(ready\): only an idea is taken into consideration/);
  assert.match(e.run(['consider', '3']).err, /card 3 is dropped: bring it back first/);
  assert.match(e.run(['dispatch', '2']).err, /card 2 waits in considering: only accepted cards are worked/);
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

test('the board takes an idea into consideration as its button does: an idea goes in, a card that is ready does not, and a second try is refused', withEnv({ git: false }, async (e) => {
  ideas(e);
  e.ok(['add', 'a ready card', '--c', '[see] ok', '--words', 'w']);
  const put = await act(e.dir, { do: 'consider', cards: '1' });
  assert.equal(put.ok, true, put.said);
  assert.match(put.said, /^1 in consideration: nobody works it until the owner accepts/);
  const ev = e.events().find((x) => x.do === 'card.consider');
  assert.equal(ev.by, 'owner');
  assert.equal(ev.via, 'board');
  assert.equal(ev.words, 'Take into consideration');
  assert.equal(e.json(['show', '1']).column, 'considering');
  const again = await act(e.dir, { do: 'consider', cards: '1' });
  assert.equal(again.ok, false);
  assert.equal(again.said, 'card 1 is in consideration already');
  const ready = await act(e.dir, { do: 'consider', cards: '3' });
  assert.equal(ready.ok, false);
  assert.equal(ready.said, 'card 3 is accepted already (ready): only an idea is taken into consideration');
  assert.equal(e.json(['show', '3']).column, 'ready');
}));
