import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, script, commitFile, parts, ruledByLead } from './helpers.mjs';

const wtOf = (out) => out.match(/^B\d+ open: .* · (.+)$/m)[1];

function setup(e) {
  const chk = script(e, 'check.mjs', 'process.exit(0)\n');
  e.ok(['init', 'the goal of the board', '--words', 'go', '--check', `fast=${chk}`, '--mode', 'fast']);
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
}

function family(e) {
  e.ok(['add', 'a meeting item', '--c', 'works', '--area', 'a', '--words', 'from the meeting']);
  e.ok(['add', 'analyse the item', '--from', '1', '--c', 'works', '--area', 'b', '--words', 'analyse it']);
  e.ok(['add', 'a task from the analysis', '--from', '2', '--c', 'works', '--area', 'c', '--words', 'do it']);
  e.ok(['add', 'unrelated', '--c', 'works', '--area', 'd', '--words', 'other']);
}

test("agents' rulings are in no digest; list decisions and the page keep them, and the owner overturns one in one move; briefs stop carrying it", withEnv({}, async (e) => {
  setup(e);
  family(e);
  ruledByLead(e, 'dates stay as written', ['card:1']);
  e.ok(['decide', 'keep it short', '--scope', 'lead', '--words', 'short']);
  assert.doesNotMatch(e.ok(['next']), /decided without asking|on the owner/);
  assert.doesNotMatch(e.ok(['owner']), /decided without asking|dates stay as written/);
  assert.match(e.ok(['list', 'decisions']), /dates stay as written/);
  assert.deepEqual(e.json(['owner']).decided.map((d) => [d.label, d.by, d.reach]), [['D1', 'lead', 'reaches every brief holding card 1 or a card that came from it']]);
  assert.match(e.ok(['list', 'decisions']), /^D1 \(lead\) \[card 1\]: dates stay as written {3}→ minions overturn D1 --words "…" \["<what holds instead>"\]$/m);
  assert.deepEqual(e.json(['board']).decided.map((d) => [d.label, d.by]), [['D1', 'lead']]);
  e.ok(['dispatch', '3']);
  assert.match(e.ok(['brief', 'B1']), /D1 \(lead\) \[card 1\]: dates stay as written/);
  const refused = e.run(['overturn', 'D1', 'dates as ISO', '--by', 'agentA']);
  assert.equal(refused.code, 1);
  assert.match(refused.all, /overturning D1 is the owner's: it needs his exact words/);
  const out = e.ok(['overturn', 'D1', 'dates are written as ISO', '--words', 'no, use ISO dates']);
  assert.match(out, /^D1 overturned: D3 in its place, reaches every brief holding card 1 or a card that came from it$/m);
  const brief = e.ok(['brief', 'B1']);
  assert.doesNotMatch(brief, /D1 \(/);
  assert.match(brief, /^- D3 \(owner: "no, use ISO dates"\) \[card 1\]: dates are written as ISO$/m);
  assert.match(e.ok(['show', 'D1']), /^ended · [^\n]*\nended by the later decision "dates are written as ISO"$/m);
  assert.match(e.ok(['show', 'D3']), /^overturns the earlier decision "dates stay as written"$/m);
  assert.match(e.ok(['show', '3']), /^ {2}D1 \(lead\) \[card 1\]: dates stay as written \(about card 1, which it came from\) · ended by D3$/m);
  assert.deepEqual(e.json(['board']).decided, []);
  assert.doesNotMatch(e.ok(['list', 'decisions']), /dates stay as written/);
  assert.match(e.ok(['list', 'decisions', '--all']), /^D1 \(lead\) \[card 1\]: dates stay as written \(ended\)$/m);
  assert.equal(e.run(['overturn', 'D1', '--words', 'again']).code, 1);
  ruledByLead(e, 'one per line', ['area:d']);
  assert.deepEqual(e.json(['board']).decided.map((d) => d.label), ['D4']);
  e.ok(['overturn', 'D4', '--words', 'not that']);
  const d5 = e.events().find((x) => x.do === 'decision' && x.no === 5);
  assert.deepEqual([d5.no, d5.text, d5.words, d5.scope], [5, 'D4 no longer holds', 'not that', ['area:d']]);
  ruledByLead(e, 'two per line', ['area:d']);
  assert.deepEqual(e.json(['board']).decided.map((d) => d.label), ['D6'], 'nothing marks a ruling seen: it stays listed for the day');
}));

test("the board's state lists the rulings agents made, and counts none since the last visit", withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'a card', '--c', 'works', '--words', 'w']);
  ruledByLead(e, 'keep it', ['card:1']);
  const st = e.json(['board']);
  assert.equal(st.decided[0].label, 'D1');
  assert.equal(st.since.decided, undefined);
}));

test('a batch records the rulings and defaults it was built under; an answer against a default or an overturn holds the batches not yet out and lists those out', withEnv({}, (e) => {
  setup(e);
  e.ok(['add', 'first', '--c', 'works', '--area', 'a', '--words', 'w']);
  e.ok(['add', 'second', '--c', 'works', '--area', 'b', '--from', '1', '--words', 'w']);
  e.ok(['add', 'third', '--c', 'works', '--area', 'c', '--from', '1', '--words', 'w']);
  ruledByLead(e, 'card 1 keeps the old names', ['worker']);
  e.ok(['ask', 'which colour?', ...parts({ meanwhile: 'gold' }), '--blocks', '1']);
  e.ok(['ask', 'about the third?', ...parts({ meanwhile: 'leave it' }), '--blocks', '3']);
  const w1 = wtOf(e.ok(['dispatch', '1']));
  assert.match(e.ok(['show', 'B1']), /^built under: D1 Q1$/m);
  assert.deepEqual(e.events().find((x) => x.do === 'batch.open').built.defaults.length, 1);
  const w2 = wtOf(e.ok(['dispatch', '2']));
  commitFile(w2, 'b.txt', 'b\n', '2: b');
  e.ok(['report', 'B2', '--done', 'all'], { cwd: w2 });
  e.ok(['land', 'B2']);
  e.ok(['dispatch', '3']);
  assert.match(e.ok(['show', 'B3']), /^built under: D1 Q1 Q2$/m);
  const ans = e.ok(['answer', 'Q1', 'no, blue', '--pick', 'none', '--words', 'no, blue']);
  assert.match(ans, /the default was in force since/);
  assert.match(ans, /^B1 \(cards 1\) was built under it: held, back to its worker$/m);
  assert.match(ans, /^B2 \(cards 2\) was built under it and has landed: file what must be undone \(minions add … --kind defect --from B2\)$/m);
  assert.match(ans, /^B3 \(cards 3\) was built under it: held, back to its worker$/m);
  assert.match(e.ok(['show', 'B1']), /^B1 back: Q1 was answered against the default it was built under/m);
  assert.match(e.ok(['brief', 'B1']), /## What came back\n- Q1 was answered against the default it was built under: the rules below say what holds now/);
  assert.match(e.ok(['show', 'Q1']), /^built under its default: B1 \(back\) B2 \(landed\) B3 \(back\)$/m);
  const yes = e.ok(['answer', 'Q2', 'yes, leave it', '--pick', '1', '--words', 'yes, leave it']);
  assert.doesNotMatch(yes, /built under/);
  commitFile(w1, 'a.txt', 'a\n', '1: a');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: w1 });
  const st = e.json(['board']);
  const rule = st.rules.find((d) => d.label === 'D1');
  assert.equal(rule.now.batches, 2, 'D1 reaches the open B1 and B3');
  assert.equal(rule.holds, 1, 'an overturn holds only B1: B3 is back already and B2 has landed');
  assert.equal(st.decided.find((d) => d.label === 'D1').holds, 1);
  const over = e.ok(['overturn', 'D1', 'workers use the new names', '--words', 'new names']);
  assert.match(over, /^B1 \(cards 1\) was built under it: held, back to its worker$/m);
  assert.match(over, /^B2 \(cards 2\) was built under it and has landed/m);
  assert.match(over, /^B3 \(cards 3\) was built under it and is back already: its brief carries what holds now$/m);
  assert.match(e.ok(['show', 'B1']), /^B1 back: D1, which it was built under, was overturned/m);
  assert.equal(e.run(['land', 'B1']).code, 1);
  assert.match(e.ok(['show', 'D1']), /^built under it: B1 \(back\) B2 \(landed\) B3 \(back\)$/m);
}));

test('work sent back by an overturn is not taken again as it was: a new commit or a word on why it holds', withEnv({}, (e) => {
  setup(e);
  e.ok(['add', 'price on the bundle page', '--c', 'works', '--area', 'a', '--words', 'w']);
  e.ok(['add', 'price on the cart', '--c', 'works', '--area', 'b', '--words', 'w']);
  e.ok(['decide', 'cards 1 and 2 show the list price', '--scope', 'worker', '--by', 'lead', '--words', 'his word']);
  const w1 = wtOf(e.ok(['dispatch', '1']));
  const w2 = wtOf(e.ok(['dispatch', '2']));
  commitFile(w1, 'a.txt', 'list\n', '1: list price');
  commitFile(w2, 'b.txt', 'list\n', '2: list price');
  e.ok(['report', 'B2', '--done', 'all'], { cwd: w2 });
  e.ok(['overturn', 'D1', 'prices show the discount', '--words', 'the discount']);
  for (const [n, wt] of [['B1', w1], ['B2', w2]]) {
    const again = e.run(['report', n, '--done', 'all'], { cwd: wt });
    assert.equal(again.code, 1, again.all);
    assert.match(again.all, new RegExp(`${n} came back because D1, which it was built under, was overturned, and [0-9a-f]+ is the work it came back with`));
    assert.equal(e.json(['show', n]).state, 'back');
  }
  assert.match(e.ok(['brief', 'B1']), /say why under "ruling"/);
  commitFile(w1, 'a.txt', 'discount\n', '1: discount');
  assert.match(e.ok(['report', 'B1', '--done', 'all'], { cwd: w1 }), /B1 reported/);
  const input = JSON.stringify({ cards: { 2: 'done' }, ruling: 'the cart shows no price of its own: it takes the one the bundle page gives' });
  assert.match(e.ok(['report', 'B2', '-'], { cwd: w2, input }), /B2 reported/);
  assert.match(e.events().filter((x) => x.do === 'batch.report').at(-1).ruling, /takes the one the bundle page gives/);
}));
