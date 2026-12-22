import { keepsDefault, readsDefault } from '../lib/state.mjs';
import { test } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { withEnv, script, commitFile, parts, explainFailure, ruledByLead } from './helpers.mjs';
import { act } from '../lib/server.mjs';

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

test('a ruling scoped to a card reaches the briefs of every card that came from it, and show prints who made each one', withEnv({}, (e) => {
  setup(e);
  family(e);
  assert.match(e.ok(['decide', 'items keep their meeting date', '--scope', 'card:1', '--words', 'his word']), /D1 recorded: reaches every brief holding card 1 or a card that came from it/);
  e.ok(['decide', 'the task keeps the old format', '--scope', 'card:3', '--words', 'keep the old format']);
  assert.ok(wtOf(e.ok(['dispatch', '3'])));
  e.ok(['dispatch', '4']);
  const brief3 = e.ok(['brief', 'B1']);
  const brief4 = e.ok(['brief', 'B2']);
  assert.match(brief3, /^- D1 \(owner: "his word"\) \[card 1\]: items keep their meeting date$/m);
  assert.match(brief3, /^- D2 \(owner: "keep the old format"\) \[card 3\]: the task keeps the old format$/m);
  assert.doesNotMatch(brief4, /D1 \(|D2 \(/);
  const show3 = e.ok(['show', '3']);
  assert.match(show3, /^decisions about it:$/m);
  assert.match(show3, /^ {2}D2 \(owner: "keep the old format"\) \[card 3\]: the task keeps the old format$/m);
  assert.match(show3, /^ {2}D1 \(owner: "his word"\) \[card 1\]: items keep their meeting date \(about card 1, which it came from\)$/m);
  assert.doesNotMatch(e.ok(['show', '4']), /decisions about it/);
  const j = e.json(['show', '3']);
  assert.deepEqual(j.decisions.map((d) => [d.label, d.by, d.words]), [['D1', 'owner', 'his word'], ['D2', 'owner', 'keep the old format']]);
}));

test('list decisions and show --json name a card scope by card numbers, the ones decide takes', withEnv({}, (e) => {
  setup(e);
  family(e);
  e.ok(['decide', 'items keep their meeting date', '--scope', 'card:1,3', '--words', 'his word']);
  e.ok(['decide', 'workers keep the old names', '--scope', 'worker', '--scope', 'card:2', '--words', 'his word']);
  assert.deepEqual(e.json(['list', 'decisions']).decisions.map((d) => [d.label, d.scope]), [['D1', ['card:1,3']], ['D2', ['worker', 'card:2']]]);
  assert.deepEqual(e.json(['show', 'D1']).scope, ['card:1,3']);
  assert.deepEqual(e.json(['show', 'D2']).scope, ['worker', 'card:2']);
}));

test("a ruling with no scope is refused with the scopes to choose from, the owner's words included; once and a scope still go", withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'a card', '--area', 'ui', '--tag', 'ux', '--c', 'works', '--words', 'w']);
  const r = e.run(['decide', 'keep it short', '--words', 'his word']);
  assert.equal(r.code, 1);
  assert.match(r.all, /a rule says what it is about: give --scope/);
  assert.match(r.all, /card:<cards> \(the cards it is about and every card that came from them\)/);
  assert.match(r.all, /area:<a> \(here: ui\)/);
  assert.match(r.all, /once \(recorded, reaches nobody\)/);
  assert.match(r.all, /try: minions decide "keep it short" --words "his word" --scope card:<cards>/);
  assert.equal(e.events().filter((x) => x.do === 'decision').length, 0);
  assert.match(e.ok(['decide', 'a note', '--scope', 'once', '--words', 'his word']), /D1 recorded: reaches nobody/);
  assert.match(e.ok(['decide', 'keep it short', '--scope', 'lead', '--words', 'short']), /D2 recorded: reaches the lead/);
}));

test("a rule without the owner's words is refused to the lead, a session and an agent of the board with nothing recorded, and replacing one without them only proposes the change", withEnv({}, (e) => {
  setup(e);
  e.ok(['add', 'a card', '--area', 'ui', '--c', 'works', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  const callers = [[{}, /a rule of the board is the owner's: it needs his exact words\ntry: .*--words "<the owner's exact words>"/], [{ env: { MINIONS_BY: 'analyst-7' } }, /a rule of the board is the owner's: it needs his exact words/], [{ cwd: wt }, /a rule of the board is the owner's: this call comes from w1, an agent of this board/]];
  for (const extra of [['--scope', 'worker'], [], ['--scope', 'all', '--boundary'], ['--scope', 'lead', '--accepts', 'kind:defect'], ['--scope', 'once']]) {
    for (const [opts, why] of callers) {
      const before = e.events().length;
      const r = e.run(['decide', 'keep it short', ...extra], opts);
      assert.equal(r.code, 1, r.all);
      assert.match(r.err, why);
      assert.equal(e.events().length, before, 'nothing is recorded');
    }
  }
  e.ok(['decide', 'answers stay short', '--scope', 'worker', '--words', 'krótko']);
  e.ok(['decide', 'reviews name the file', '--scope', 'reviewer', '--words', 'nazwa pliku']);
  for (const [i, [opts]] of callers.entries()) {
    assert.match(e.ok(['decide', `answers stay long, ${i}`, '--scope', 'worker', '--replaces', 'D1'], opts), new RegExp(`^C${i + 1} proposed: replace D1 with "answers stay long, ${i}"\\. Nothing of it holds`, 'm'));
  }
  assert.deepEqual(e.json(['list', 'decisions']).decisions.map((d) => [d.label, d.text]), [['D1', 'answers stay short'], ['D2', 'reviews name the file']]);
  assert.match(e.ok(['brief', 'B1']), /answers stay short/);
  assert.match(e.ok(['decide', 'answers stay short', '--scope', 'worker', '--scope', 'area:ui', '--replaces', 'D1']), /^C4 proposed: replace D1 with "answers stay short"\. Nothing of it holds/m, 'the same rule with a smaller reach is a proposal too');
  assert.notEqual(e.run(['narrow', 'D1', '--scope', 'worker', '--scope', 'area:ui']).code, 0, 'nothing gives a rule a smaller reach at once');
  assert.deepEqual(e.json(['show', 'D1']).scope, ['worker']);
  const apart = e.ok(['decide', 'reviews name the line', '--scope', 'reviewer', '--replaces', 'D2']);
  assert.match(apart, /^next: it is the owner's: one question to him with what it touches, applied on his yes: /m, 'a proposal on another rule does not wait for these');
  const alone = e.run(['change', 'apply', 'C5']);
  assert.equal(alone.code, 1, alone.all);
  assert.match(alone.err, /C5 is the owner's: it changes a rule, which only his words change/);
  const told = e.json(['owner']).waiting.find((x) => x.name === 'C5').told.join(' ');
  assert.match(told, /A change to a rule you set, with your words: "nazwa pliku"/);
  assert.match(told, /It would say instead: reviews name the line/);
  e.ok(['change', 'apply', 'C5', '--words', 'tak, z linią']);
  assert.deepEqual(e.json(['list', 'decisions']).decisions.map((d) => [d.label, d.text]), [['D1', 'answers stay short'], ['D3', 'reviews name the line']]);
  assert.match(e.ok(['show', 'D3']), /^D3 \(owner: "tak, z linią"\): reviews name the line$/m);
  const late = e.run(['decide', 'reviews name both', '--scope', 'reviewer', '--replaces', 'D2']);
  assert.equal(late.code, 1, late.all);
  assert.match(late.err, /D2 is no longer in force: D3 holds now in its place: "reviews name the line", by the owner \("tak, z linią"\); nothing is recorded/);
}));

test("only the owner's words end a rule of his: an agent is refused with nothing recorded, the session that leads the board only proposes it, and his words end it and record what holds instead", withEnv({}, (e) => {
  setup(e);
  e.ok(['add', 'a card', '--area', 'ui', '--c', 'works', '--words', 'w']);
  e.ok(['add', 'totals are right', '--kind', 'requirement', '--plain', 'A total adds up.', '--tag', 'feature:x', '--words', 'agreed']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  e.ok(['decide', 'answers stay short', '--scope', 'worker', '--words', 'krótko']);
  e.ok(['decide', 'totals round once', '--scope', 'tag:feature:x', '--words', 'raz']);
  for (const label of ['D1', 'D2']) {
    for (const [opts, why] of [[{ cwd: wt }, /is the owner's: this call comes from w1, an agent of this board/], [{ env: { MINIONS_BY: 'analyst-7' } }, /is the owner's: it needs his exact words/]]) {
      const before = e.events().length;
      const r = e.run(['overturn', label, 'something else'], opts);
      assert.equal(r.code, 1, r.all);
      assert.match(r.err, why);
      assert.equal(e.events().length, before, 'nothing is recorded');
    }
  }
  assert.match(e.ok(['overturn', 'D1', 'answers may be long']), /^C1 proposed: overturn D1, with "answers may be long" in its place\. Nothing of it holds/m);
  assert.match(e.ok(['overturn', 'D2']), /^C2 proposed: overturn D2\. Nothing of it holds/m);
  assert.deepEqual(e.json(['list', 'decisions']).decisions.map((d) => d.label), ['D1', 'D2']);
  assert.match(e.run(['change', 'apply', 'C1']).err, /C1 is the owner's: it changes a rule, which only his words change/);
  assert.match(e.ok(['overturn', 'D1', 'answers may be long', '--words', 'mogą być długie']), /^D1 overturned: D3 in its place, reaches workers$/m);
  assert.match(e.ok(['show', 'D3']), /^D3 \(owner: "mogą być długie"\): answers may be long$/m);
  e.ok(['change', 'apply', 'C2', '--words', 'tak']);
  assert.deepEqual(e.json(['list', 'decisions']).decisions.map((d) => d.label), ['D3']);
}));

test("the owner's words need a scope too: with none nothing is recorded, and the refusal lists the open tags as a tree, the areas and how to say everywhere", withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'a card', '--area', 'ui', '--tag', 'release:0.4.0', '--tag', 'feature:x', '--c', 'works', '--words', 'w']);
  e.ok(['tag', 'feature:x', '--parent', 'release:0.4.0', '--words', 'w']);
  const before = e.events().length;
  const r = e.run(['decide', 'keep it short', '--words', 'short']);
  assert.equal(r.code, 1);
  assert.equal(e.events().length, before);
  assert.match(r.all, /a rule says what it is about: give --scope/);
  assert.match(r.all, /^ {4}release:0\.4\.0$/m);
  assert.match(r.all, /^ {6}feature:x$/m);
  assert.match(r.all, /area:<a> \(here: ui\)/);
  assert.match(r.all, /^ {2}all \(everywhere, every brief: say it outright with --scope all\)$/m);
  assert.match(r.all, /try: minions decide "keep it short" .*--scope card:<cards>/);
  assert.match(e.ok(['decide', 'keep it short', '--scope', 'all', '--words', 'short']), /D1 recorded: reaches every brief/);
}));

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

test('the board page lists the rulings agents made in the board sheet, where nothing offers to overturn them, and names none in its header', withEnv({ git: false }, async (e) => {
  const fs = await import('node:fs');
  const { PAGE_FILE } = await import('../lib/server.mjs');
  const html = fs.readFileSync(PAGE_FILE, 'utf8');
  assert.match(html, /data-k="decided-h">Ruled by agents<span>' \+ decided\.length/);
  assert.match(html, /engineHtml\(L\) \+ healthHtml\(L, part\) \+ landingsHtml\(L\) \+ feedHtml\(L\) \+ rulesHtml\(L\) \+ wordsHtml\(L\)/, 'the rulings sit in the board sheet');
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'a card', '--c', 'works', '--words', 'w']);
  ruledByLead(e, 'keep it', ['card:1']);
  const st = e.json(['board']);
  assert.equal(st.decided[0].label, 'D1');
  assert.equal(st.since.decided, undefined);
  assert.doesNotMatch(html, /function sinceLine\(/, 'the header gives no account since the last visit, so it names no rulings');
  assert.doesNotMatch(html, /function openRuleSheet\(|data-dlg="rsoverturn"|Overturn…|do: 'overturn'/, 'nothing offers an overturn: the owner tells an agent');
}));

test('a batch records the rulings and defaults it was built under; an answer against a default or an overturn holds the batches not yet out and lists those out', withEnv({}, (e) => {
  setup(e);
  e.ok(['add', 'first', '--c', 'works', '--area', 'a', '--words', 'w']);
  e.ok(['add', 'second', '--c', 'works', '--area', 'b', '--from', '1', '--words', 'w']);
  e.ok(['add', 'third', '--c', 'works', '--area', 'c', '--from', '1', '--words', 'w']);
  ruledByLead(e, 'card 1 keeps the old names', ['worker']);
  e.ok(['ask', 'which colour?', ...parts({ meanwhile: 'gold' }), '--card', '1']);
  e.ok(['ask', 'about the third?', ...parts({ meanwhile: 'leave it' }), '--card', '3']);
  const w1 = wtOf(e.ok(['dispatch', '1']));
  assert.match(e.ok(['show', 'B1']), /^built under: D1 Q1$/m);
  assert.deepEqual(e.events().find((x) => x.do === 'batch.open').built.defaults.length, 1);
  const w2 = wtOf(e.ok(['dispatch', '2']));
  commitFile(w2, 'b.txt', 'b\n', '2: b');
  e.ok(['report', 'B2', '--done', 'all'], { cwd: w2 });
  e.ok(['land', 'B2']);
  e.ok(['dispatch', '3']);
  assert.match(e.ok(['show', 'B3']), /^built under: D1 Q1 Q2$/m);
  const ans = e.ok(['answer', 'Q1', 'no, blue', '--words', 'no, blue']);
  assert.match(ans, /the default was in force since/);
  assert.match(ans, /^B1 \(cards 1\) was built under it: held, back to its worker$/m);
  assert.match(ans, /^B2 \(cards 2\) was built under it and has landed: file what must be undone \(minions add … --kind defect --from B2\)$/m);
  assert.match(ans, /^B3 \(cards 3\) was built under it: held, back to its worker$/m);
  assert.match(e.ok(['show', 'B1']), /^B1 back: Q1 was answered against the default it was built under/m);
  assert.match(e.ok(['brief', 'B1']), /## What came back\n- Q1 was answered against the default it was built under: the rules below say what holds now/);
  assert.match(e.ok(['show', 'Q1']), /^built under its default: B1 \(back\) B2 \(landed\) B3 \(back\)$/m);
  const yes = e.ok(['answer', 'Q2', 'yes, leave it', '--words', 'yes, leave it']);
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

test('replacing or ending a rule holds no batch built under it: the work is kept', withEnv({}, async (e) => {
  setup(e);
  e.ok(['add', 'first', '--c', 'works', '--area', 'a', '--words', 'w']);
  e.ok(['add', 'second', '--c', 'works', '--area', 'b', '--words', 'w']);
  e.ok(['decide', 'workers keep the old names', '--scope', 'worker', '--words', 'old names']);
  e.ok(['decide', 'workers write short messages', '--scope', 'worker', '--words', 'short']);
  const w1 = wtOf(e.ok(['dispatch', '1']));
  e.ok(['dispatch', '2']);
  commitFile(w1, 'a.txt', 'a\n', '1: a');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: w1 });
  assert.match(e.ok(['show', 'B2']), /^built under: D1 D2$/m);
  const replaced = e.ok(['decide', 'workers use the new names', '--scope', 'worker', '--replaces', 'D1', '--words', 'new names']);
  assert.doesNotMatch(replaced, /built under|held/);
  const ended = e.ok(['decide', 'Ended D2: workers write short messages', '--scope', 'once', '--replaces', 'D2', '--words', 'end it']);
  assert.doesNotMatch(ended, /built under|held/);
  assert.deepEqual(e.events().filter((x) => x.do === 'batch.fail'), []);
  assert.equal(e.json(['show', 'B1']).state, 'reported');
  assert.equal(e.json(['show', 'B2']).state, 'open');
  const { PAGE_FILE } = await import('../lib/server.mjs');
  const html = fs.readFileSync(PAGE_FILE, 'utf8');
  assert.doesNotMatch(html, /do: 'end', rule:|it stays in the record as ended\.|ends and the new one takes its place\./, 'the page ends and replaces no rule: an agent does, and the work built under it is kept as above');
}));

test('an answer that keeps the default in other words, picking its option, holds nothing; a yes that changes it holds what was built under it', withEnv({}, (e) => {
  setup(e);
  e.ok(['add', 'first', '--c', 'works', '--area', 'a', '--words', 'w']);
  e.ok(['add', 'second', '--c', 'works', '--area', 'b', '--words', 'w']);
  e.ok(['ask', 'the list of changes was rewritten too: keep it?', ...parts({ meanwhile: 'leave it' }), '--card', '1']);
  e.ok(['ask', 'which colour?', ...parts({ meanwhile: 'gold' }), '--card', '2']);
  e.ok(['dispatch', '1']);
  e.ok(['dispatch', '2']);
  assert.doesNotMatch(e.ok(['answer', 'Q1', 'lass es so', '--pick', '1', '--words', 'lass es so']), /built under|the default was in force/);
  assert.equal(e.json(['show', 'B1']).state, 'open');
  const but = e.ok(['answer', 'Q2', 'yes, but in blue', '--words', 'yes, but in blue']);
  assert.match(but, /^B2 \(cards 2\) was built under it: held, back to its worker$/m);
  assert.equal(e.json(['show', 'B2']).state, 'back');
  assert.doesNotMatch(e.ok(['next']), /answered against its default/, 'an answer against a default is no move that waits: the batch it held is told instead');
}));

test('a pick keeps the default exactly when it picks the default option, in any language; words in another language keep it only word for word', () => {
  assert.equal(keepsDefault('alles so lassen', 'ja, lass es so', 'alles so lassen'), true);
  assert.equal(keepsDefault('alles so lassen', 'ja', 'die Farbe ändern'), false);
  assert.equal(keepsDefault('leave it', 'no, change it', 'leave it'), true, 'the pick says it, whatever the words around it');
  assert.equal(keepsDefault('alles so lassen', 'alles so lassen'), true);
  assert.equal(keepsDefault('alles so lassen', 'alles so lassen: it works'), true);
  assert.equal(keepsDefault('alles so lassen', 'alles so lassen: passt'), false, 'what follows the default in another language may change it, so it is read');
  assert.equal(keepsDefault('alles so lassen', 'lass es so'), false, 'the tool reads no other language than English; such an answer is read by whoever leads the board');
});

test('a default that leaves things as they are is kept by the same in other words, but not by an answer that asks for something else', () => {
  for (const answer of ['leave it as is', 'keep it as is', 'leave it as it is']) assert.equal(keepsDefault('leave it', answer), true, answer);
  for (const answer of ['leave it as it was', 'keep the old footer', 'leave it, fix the footer', 'keep it as is, but in blue']) assert.equal(keepsDefault('leave it', answer), false, answer);
  assert.equal(keepsDefault('gold', 'gold'), true);
  assert.equal(keepsDefault('gold', 'blue'), false);
});

test('an answer that the English words do not settle is read by whoever leads the board: until then the default stays in force and nothing is sent back', withEnv({}, explainFailure((e) => {
  setup(e);
  e.ok(['add', 'first', '--c', 'works', '--area', 'a', '--words', 'w']);
  e.ok(['add', 'second', '--c', 'works', '--area', 'b', '--words', 'w']);
  e.ok(['ask', 'the footer changed without a request: keep it?', ...parts({ meanwhile: 'zostawić jak jest' }), '--card', '1']);
  e.ok(['ask', 'which colour?', ...parts({ meanwhile: 'gold' }), '--card', '2']);
  const w1 = wtOf(e.ok(['dispatch', '1']));
  e.ok(['dispatch', '2']);
  const kept = e.ok(['answer', 'Q1', 'niech tak zostanie', '--words', 'niech tak zostanie']);
  assert.match(kept, /^whether these words keep the default \("zostawić jak jest"\) is for whoever leads the board to read: until then the default stays in force and nothing is sent back \(minions answer Q1 --read keeps\|against --note "<how his words say it>"\)$/m);
  assert.doesNotMatch(kept, /built under|the default was in force/);
  e.ok(['answer', 'Q2', 'lieber blau', '--words', 'lieber blau']);
  assert.deepEqual(['B1', 'B2'].map((x) => e.json(['show', x]).state), ['open', 'open']);
  let next = e.ok(['next']);
  assert.doesNotMatch(next, /answered against its default/);
  assert.match(next, /Q1 was answered in words the tool does not read against its default \("niech tak zostanie" to "zostawić jak jest"\): read whether they keep it; until then it stays in force → minions answer Q1 --read keeps\|against --note "…"/);
  assert.equal(e.run(['answer', 'Q1', '--read', 'keeps', '--note', 'he keeps it'], { cwd: w1 }).code, 1, 'a worker does not read the owner\'s words');
  assert.match(e.run(['answer', 'Q1', '--read', 'keeps']).all, /say in --note how his words/);
  assert.match(e.ok(['answer', 'Q1', '--read', 'keeps', '--note', 'niech tak zostanie means leave it as it is']), /^Q1: "niech tak zostanie" keeps its default \("zostawić jak jest"\): nothing is sent back$/m);
  assert.equal(e.json(['show', 'B1']).state, 'open');
  assert.match(e.run(['answer', 'Q1', '--read', 'against', '--note', 'x']).all, /Q1's answer is read already: it keeps its default/);
  const against = e.ok(['answer', 'Q2', '--read', 'against', '--note', 'lieber blau asks for blue']);
  assert.match(against, /^the default was in force since .+: file what must be undone \(minions add … --kind defect --from Q2\)$/m);
  assert.match(against, /^B2 \(cards 2\) was built under it: held, back to its worker$/m);
  next = e.ok(['next']);
  assert.doesNotMatch(next, /answered against its default|does not read against its default/);
})));

test('an answer is read against its default in English words, by another option word for word, or not at all', () => {
  const others = ['change course'];
  assert.equal(readsDefault('leave it', 'leave it as is', null, others), 'keeps');
  assert.equal(readsDefault('leave it', 'change course', null, others), 'against');
  assert.equal(readsDefault('blue', 'no, red', null, others), 'against');
  assert.equal(readsDefault('blue', 'yes, but in red', null, others), 'against');
  assert.equal(readsDefault('blue', 'keep the old one', null, others), 'against');
  for (const answer of ['red', 'niech tak zostanie', 'zostawmy to', 'lass es so']) assert.equal(readsDefault('zostawić jak jest', answer, null, others), null, answer);
  assert.equal(readsDefault('zostawić jak jest', 'zmień to', 'zostawić jak jest', others), 'keeps', 'a pick settles it in any language');
  assert.equal(readsDefault('zostawić jak jest', 'zostaw', 'change course', others), 'against');
});

test('words that English shares with another language, and English words to a default in another language, settle nothing', () => {
  const unread = (fallback, other, answers) => answers.forEach((x) => assert.equal(readsDefault(fallback, x, null, [other]), null, `"${x}" to "${fallback}"`));
  unread('zostawić jak jest', 'zmienić', ['leave it as it is', 'do not change it', 'no, leave it', 'no dobra, niech zostanie', 'ok, zmienić', 'zostawić jak jest, ale popraw stopkę']);
  unread('usunąć', 'zostawić', ['remove it', 'yes, remove it']);
  unread('złoty', 'niebieski', ['ok, ale zmień na niebieski', 'ok, to do poprawy']);
  unread('Gold', 'Blau', ['ok, aber lieber blau', 'was soll das']);
  unread('dejarlo como está', 'cambiarlo', ['no', 'no cambies nada']);
  unread('leave it', 'take it out', ['no, zostaw', 'no to zostaw', 'ne change rien', 'leave it, ale popraw', 'leave it ale popraw stopkę']);
  for (const answer of ['ok', 'ok, zostawić jak jest', 'zostawić jak jest.', 'ok, sounds good']) assert.equal(readsDefault('zostawić jak jest', answer, null, ['zmienić']), 'keeps', answer);
  assert.equal(readsDefault('zostawić jak jest', 'Zmienić!', null, ['zmienić']), 'against', 'another option word for word settles it in any language');
});

test('an English answer to an English default is still settled by its words', () => {
  for (const answer of ['as is', 'don’t change it', 'leave the footer as it is', 'yes, go ahead', 'ok, do it']) assert.equal(readsDefault('leave it', answer, null, ['take it out']), 'keeps', answer);
  for (const answer of ['no', 'change it', 'leave it, fix the footer']) assert.equal(readsDefault('leave it', answer, null, ['take it out']), 'against', answer);
  for (const answer of ['no, blue', 'make it blue', 'yes, but in blue']) assert.equal(readsDefault('gold', answer, null, ['change course']), 'against', answer);
  for (const answer of ['no, leave it', 'no, don’t change it']) assert.equal(readsDefault('leave it', answer, null, ['take it out']), 'keeps', answer);
  for (const answer of ['ok, blue', 'yes, blue', 'ok blue']) assert.equal(readsDefault('gold', answer, null, ['blue']), null, answer);
  assert.equal(keepsDefault('leave it', 'leave it, blue', null, ['blue']), false, 'an answer that names another option asks for it');
  for (const answer of ['yes, remove it', 'ok, remove it', 'no, remove it']) assert.equal(readsDefault('remove it', answer, null, ['leave it']), 'keeps', answer);
  assert.equal(readsDefault('keep the old price', 'no, keep the old price', null, ['use the new price']), 'keeps');
  for (const answer of ['ok, use blue', 'ok, the blue one', 'ok, blue please', 'ok, I prefer blue']) assert.equal(readsDefault('gold', answer, null, ['blue']), null, answer);
  assert.equal(keepsDefault('gold', 'ok, use blue', null, ['blue']), false, 'an answer that holds another option\'s words is not a keep');
  assert.equal(readsDefault('zostawić jak jest', 'no, zostawić jak jest', null, ['zmienić']), 'keeps', 'the default repeated after no keeps it, in any language');
});

test('a question that runs on its default holds nothing, and an answer against the default holds the batch built under it, back to its worker', withEnv({}, (e) => {
  setup(e);
  e.ok(['add', 'first', '--c', 'works', '--area', 'a', '--words', 'w']);
  e.ok(['ask', 'Which colour should the page use?', ...parts({ meanwhile: 'gold', options: ['gold', 'bone'] }), '--card', '1']);
  e.ok(['dispatch', '1']);
  assert.match(e.ok(['show', 'B1']), /^built under: Q1$/m);
  assert.match(e.ok(['show', 'Q1']), /^built under its default: B1 \(open\)$/m);
  assert.equal(e.json(['show', 'B1']).state, 'open', 'no batch is held or sent back');
  assert.doesNotMatch(e.ok(['next']), /answered against its default/);
  const ans = e.ok(['answer', 'Q1', 'bone', '--pick', '2', '--words', 'bone']);
  assert.match(ans, new RegExp(`the default was in force since ${e.events().find((x) => x.do === 'question').at.replace(/[.]/g, '\\.')}`), 'it was in force since the question was asked');
  assert.match(ans, /^B1 \(cards 1\) was built under it: held, back to its worker$/m);
}));

test('a default that names no card is built under by no batch: an answer against it sends no work back', withEnv({}, (e) => {
  setup(e);
  e.ok(['add', 'first', '--c', 'works', '--area', 'a', '--words', 'w']);
  e.ok(['ask', '--scope', 'once', 'the list of changes was rewritten too, though nothing asked for it: keep it?', ...parts({ meanwhile: 'leave it' })]);
  e.ok(['dispatch', '1']);
  assert.doesNotMatch(e.ok(['show', 'B1']), /^built under:.*Q1/m);
  const out = e.ok(['answer', 'Q1', 'no, put it back', '--words', 'no, put it back']);
  assert.match(out, /the default was in force since/);
  assert.doesNotMatch(out, /(?<![\w-])B1(?!\w)/);
  assert.equal(e.json(['show', 'B1']).state, 'open');
}));

test('an answer to a question about a card that holds nothing reaches the worker of that card: its brief says what was answered, and no other card reads it', withEnv({}, (e) => {
  setup(e);
  e.ok(['add', 'first', '--c', 'works', '--area', 'a', '--words', 'w']);
  e.ok(['add', 'second', '--c', 'works', '--area', 'b', '--words', 'w']);
  e.ok(['ask', 'which colour?', ...parts({ meanwhile: 'gold' }), '--card', '1']);
  e.ok(['dispatch', '1']);
  e.ok(['dispatch', '2']);
  assert.match(e.ok(['answer', 'Q1', 'no, blue', '--words', 'no, blue']), /^B1 \(cards 1\) was built under it: held, back to its worker$/m);
  assert.match(e.ok(['brief', 'B1']), /which colour\? Answer: no, blue/);
  assert.doesNotMatch(e.ok(['brief', 'B2']), /no, blue/);
}));

test('a ruling or a default that comes while a batch is in work is recorded as built under; one that comes while it waits for landing is not', withEnv({}, (e) => {
  setup(e);
  e.ok(['add', 'first', '--c', 'works', '--area', 'a', '--words', 'w']);
  e.ok(['add', 'second', '--c', 'works', '--area', 'b', '--words', 'w']);
  e.ok(['dispatch', '1']);
  const w2 = wtOf(e.ok(['dispatch', '2']));
  e.ok(['decide', 'the bundle shows the list price', '--scope', 'card:1', '--by', 'lead', '--words', 'his word']);
  e.ok(['ask', 'which colour?', ...parts({ meanwhile: 'gold' }), '--card', '1']);
  assert.match(e.ok(['show', 'B1']), /^built under: D1 Q1$/m);
  commitFile(w2, 'b.txt', 'b\n', '2: b');
  e.ok(['report', 'B2', '--done', 'all'], { cwd: w2 });
  e.ok(['decide', 'the second keeps its old name', '--scope', 'card:2', '--by', 'lead', '--words', 'his word']);
  assert.doesNotMatch(e.ok(['show', 'B2']), /^built under:.*D2/m);
  e.ok(['decide', 'workers write short commit messages', '--scope', 'worker', '--by', 'lead', '--words', 'his word']);
  const over = e.ok(['overturn', 'D1', 'the bundle shows the discount', '--words', 'the discount']);
  assert.match(over, /^B1 \(cards 1\) was built under it: held, back to its worker$/m);
  assert.doesNotMatch(over, /(?<![\w-])B2(?!\w)/);
  assert.match(e.ok(['show', 'B1']), /^built under: D1 D3 D4 Q1$/m);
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

test('an overturn of a rule on the whole board holds only the batches whose cards its words name; a rule on one card holds its own batch', withEnv({}, (e) => {
  setup(e);
  e.ok(['add', 'first', '--c', 'works', '--area', 'a', '--words', 'w']);
  e.ok(['add', 'second', '--c', 'works', '--area', 'b', '--words', 'w']);
  e.ok(['add', 'third', '--c', 'works', '--area', 'c', '--words', 'w']);
  e.ok(['decide', 'workers keep the old names', '--scope', 'worker', '--words', 'his word']);
  e.ok(['decide', 'area b keeps the old names', '--scope', 'worker', '--words', 'his word']);
  e.ok(['decide', 'the third keeps its old name', '--scope', 'card:3', '--words', 'his word']);
  e.ok(['dispatch', '1']);
  e.ok(['dispatch', '2']);
  e.ok(['dispatch', '3']);
  const st = e.json(['board']);
  assert.equal(st.rules.find((d) => d.label === 'D1').holds, 0, 'D1 names none of the cards of B1, B2 or B3');
  assert.equal(st.rules.find((d) => d.label === 'D2').holds, 1, 'D2 names area b, so only B2');
  assert.equal(st.rules.find((d) => d.label === 'D3').holds, 1, 'D3 is scoped to card 3, so B3');
  const over = e.ok(['overturn', 'D1', 'workers use the new names', '--words', 'new names']);
  assert.doesNotMatch(over, /B1 \(cards 1\)/);
  assert.equal(e.json(['show', 'B1']).state, 'open');
  assert.deepEqual(e.events().filter((x) => x.do === 'batch.fail'), []);
  assert.match(e.ok(['overturn', 'D2', 'area b uses the new names', '--words', 'new names']), /^B2 \(cards 2\) was built under it: held, back to its worker$/m);
  assert.match(e.ok(['overturn', 'D3', 'card 3 uses the new name', '--words', 'new name']), /^B3 \(cards 3\) was built under it: held, back to its worker$/m);
  assert.equal(e.json(['show', 'B2']).state, 'back');
  assert.equal(e.json(['show', 'B3']).state, 'back');
  assert.equal(e.json(['show', 'B1']).state, 'open');
}));

test('a new ruling prints the rulings in force that overlap its scope', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'ui card', '--area', 'ui', '--tag', 'ux', '--c', 'works', '--words', 'w']);
  e.ok(['add', 'api card', '--area', 'api', '--c', 'works', '--words', 'w']);
  assert.doesNotMatch(e.ok(['decide', 'workers write tests first', '--scope', 'worker', '--words', 'his word']), /same ground/);
  const second = e.ok(['decide', 'ui uses the gold palette', '--scope', 'area:ui', '--words', 'his word']);
  assert.match(second, /^in force over the same ground:\n- D1 \(owner: "his word"\): workers write tests first$/m);
  assert.doesNotMatch(e.ok(['decide', 'reviewers read the diff twice', '--scope', 'reviewer', '--scope', 'area:api', '--words', 'his word']), /same ground/);
  const third = e.ok(['decide', 'ux cards keep the old icons', '--scope', 'tag:ux', '--scope', 'worker', '--words', 'his word']);
  assert.match(third, /- D1 \(owner: "his word"\)/);
  assert.match(third, /- D2 \(owner: "his word"\)/);
  assert.doesNotMatch(third, /- D3 \(/);
  assert.doesNotMatch(e.ok(['decide', 'a note', '--scope', 'once', '--words', 'his word']), /same ground/);
  const over = e.ok(['overturn', 'D2', 'ui uses the blue palette', '--words', 'blue']);
  assert.doesNotMatch(over, /- D2 \(/);
  assert.match(over, /- D4 \(owner: "his word"\) \[tag ux\]: ux cards keep the old icons/);
}));

test('a decision until a date reaches briefs before that day and nobody from its start, and keeps what it let in before', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  const refused = (day) => e.run(['decide', 'no releases', '--until', day, '--scope', 'lead', '--words', 'w']);
  assert.match(refused('2999-02-30').all, /is no date of the calendar/);
  assert.match(refused('2020-01-01').all, /would never be in force/);
  assert.match(e.ok(['decide', 'take defects', '--accepts', 'kind:defect', '--until', '2999-01-01', '--scope', 'lead', '--words', 'w']), /D1 recorded: reaches the lead, until 2999-01-01/);
  assert.equal(e.json(['show', 'D1']).inForce, true);
  e.ok(['add', 'it breaks', '--kind', 'defect', '--c', 'works', '--plain', 'The page breaks when you open it.']);
  assert.equal(e.json(['show', '1']).column, 'ready');

  const dir = path.join(e.dir, '.minions', 'events');
  for (const name of fs.readdirSync(dir)) {
    const file = path.join(dir, name);
    const text = fs.readFileSync(file, 'utf8').replace(/"at":"\d{4}/g, '"at":"2020').replace('date:2999-01-01', 'date:2021-01-01');
    fs.writeFileSync(file, text);
  }
  assert.equal(e.json(['show', 'D1']).inForce, false);
  assert.match(e.ok(['show', 'D1']), /^ended · reaches nobody \(ended at the start of 2021-01-01\)/m);
  assert.equal(e.json(['show', '1']).column, 'ready');
  assert.match(e.run(['overturn', 'D1', '--words', 'w2']).all, /D1 is not in force: it ended at the start of 2021-01-01/);
}));
