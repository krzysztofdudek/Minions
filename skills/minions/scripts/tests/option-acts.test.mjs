import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from './helpers.mjs';
import fs from 'node:fs';
import { act, PAGE_FILE } from '../lib/server.mjs';

const AGENT = { env: { MINIONS_BY: 'w1' } };

function ask(e, extra, { options = ['take them => they go to work', 'leave them => they wait'], waits = ['--nothing-waits'] } = {}) {
  return e.run(['ask', 'Should the invoice work come in now?', '--context', 'Two ideas about invoices wait for you.',
    ...options.flatMap((o) => ['--option', o]), '--recommend', '1', '--because', 'customers asked for it', ...waits, ...extra], AGENT);
}

function board(e) {
  e.ok(['init', 'g', '--words', 'make the invoices nice']);
  e.ok(['add', 'invoice page', '--plain', 'The invoice page.', '--c', '[see] it has a colour'], AGENT);
  e.ok(['add', 'invoice mail', '--plain', 'The invoice mail.', '--c', '[see] it is sent'], AGENT);
}

const lastQuestion = (e) => e.events().filter((x) => x.do === 'question').at(-1);
const acts = (e, d) => e.events().filter((x) => x.do === d);

test('ask refuses an act that is not one of the owner\'s acts or acts on nothing that exists, naming the option, and records nothing', withEnv({ git: false }, (e) => {
  board(e);
  const before = e.events().length;
  for (const [spec, said] of [
    ['1 accept 9', /the act of option 1 does not stand: there is no card 9/],
    ['2 fly 1', /the act of option 2 does not stand: "fly" is not one of the acts/],
    ['3 accept 1', /names option 3, and there are 2 options/],
    ['1 overturn D7', /the act of option 1 does not stand: .*D7/],
    ['1 put away tag:nothere', /the act of option 1 does not stand: no card carries the tag nothere/],
    ['1 done 1', /the act of option 1 does not stand: card 1 is not the owner's own task/],
    ['1 fine B4', /the act of option 1 does not stand: .*B4/],
    ['1 tick 1 1', /the act of option 1 does not stand: criterion 1 of card 1 is not an \[owner\] criterion/],
    ['1 engine on now', /the act of option 1 does not stand: engine on names nothing more/],
    ['accept 1', /does not name its option/],
  ]) {
    const r = ask(e, ['--act', spec]);
    assert.equal(r.code, 1, spec);
    assert.match(r.all, said, spec);
  }
  assert.equal(ask(e, ['--act', '1 accept 1', '--act', '1 drop 2']).code, 1);
  assert.match(e.run(['ask', 'Which one?', '--to', 'lead', '--option', 'a', '--option', 'b', '--act', '1 accept 1']).all, /--act lets the owner's pick do an act of his: this question is to the lead/);
  assert.equal(e.events().length, before);
}));

test('an agent only proposes the act: asking records nothing of it, and the owner sees what picking the option does', withEnv({ git: false }, (e) => {
  board(e);
  e.ok(['decide', 'one invoice per mail', '--scope', 'worker']);
  ask(e, ['--act', '1 accept 1,2', '--act', '2 overturn D1']);
  assert.deepEqual(lastQuestion(e).options.map((o) => o.act), [{ do: 'accept', cards: [acts(e, 'card.add')[0].id, acts(e, 'card.add')[1].id] }, { do: 'overturn', rule: acts(e, 'decision')[0].id }]);
  assert.deepEqual(acts(e, 'card.accept'), []);
  assert.match(e.ok(['owner']), /option 1: take them => they go to work · picking it accepts cards 1 2\n\s+option 2: leave them => they wait · picking it overturns D1/);
  const parts = e.json(['owner']).waiting.find((w) => w.kind === 'question').parts;
  assert.equal(parts.options[0].act.text, 'accepts cards 1 2');
  assert.equal(parts.options[0].act.weighty, 'cards 1 2');
  assert.equal(parts.options[1].act.weighty, null);
  assert.match(e.ok(['show', 'Q1']), /picking it accepts cards 1 2/);
}));

test('the owner\'s pick on the page records the answer and the act by him, via the board, with the words he gave', withEnv({ git: false }, async (e) => {
  board(e);
  ask(e, ['--act', '1 accept 1']);
  const r = await act(e.dir, { do: 'answer', q: 'Q1', text: 'take them', words: 'take them', pick: 1 });
  assert.equal(r.ok, true, r.said);
  assert.equal(r.said, 'Q1 answered with option 1: recorded as D1 · option 1 accepts card 1: 1 of the 1 it named let in');
  const [answer] = acts(e, 'answer');
  const [accept] = acts(e, 'card.accept');
  assert.deepEqual([answer.pick, answer.by, answer.via, answer.words], [1, 'owner', 'board', 'take them']);
  assert.deepEqual([accept.by, accept.via, accept.words], ['owner', 'board', 'take them']);
  assert.match(e.ok(['list', 'cards']), /^1 · invoice page .* · ready$/m);
  ask(e, ['--act', '2 drop 2']);
  const typed = await act(e.dir, { do: 'answer', q: 'Q2', text: 'no, the mail can go', words: 'no, the mail can go', pick: 2 });
  assert.match(typed.said, /option 2 drops card 2/);
  assert.deepEqual([acts(e, 'card.mark')[0].words, acts(e, 'card.mark')[0].state], ['no, the mail can go', 'dropped']);
}));

test('answer --pick on the command line does the same act; an option with no act is only an answer', withEnv({ git: false }, (e) => {
  board(e);
  ask(e, ['--act', '1 accept 1 2']);
  const out = e.ok(['answer', 'Q1', '--pick', '1', '--words', 'yes, both']);
  assert.match(out, /^Q1 answered with option 1: recorded as D1 · option 1 accepts cards 1 2: 2 of the 2 it named let in$/m);
  assert.match(out, /^accepted 1 2: ready/m);
  assert.equal(acts(e, 'answer')[0].text, 'take them');
  ask(e, ['--act', '1 drop 1']);
  e.ok(['answer', 'Q2', '--pick', '2', '--words', 'leave them']);
  assert.deepEqual(acts(e, 'card.mark'), []);
  assert.doesNotMatch(e.ok(['next']), /Q2/);
  ask(e, []);
  e.ok(['answer', 'Q3', '--pick', '1', '--words', 'take them']);
  assert.equal(acts(e, 'answer')[2].pick, 1);
  assert.doesNotMatch(e.ok(['next']), /Q3/);
  assert.match(e.run(['answer', 'Q1', '--pick', '1', '--words', 'again']).all, /Q1 is answered with option 1 and has no act left to do/);
  ask(e, ['--act', '1 accept 1']);
  assert.match(e.run(['answer', 'Q4', '--pick', '3', '--words', 'x']).all, /--pick names the option the owner picked: give one from 1 to 2/);
}));

test('an act refused at the pick still records the answer, says plainly what was not done, and leaves a move until it holds', withEnv({ git: false }, async (e) => {
  board(e);
  ask(e, ['--act', '1 put away 1']);
  e.ok(['accept', '1', '--words', 'yes']);
  e.ok(['defer', '1', '--why', 'later', '--words', 'later']);
  const r = await act(e.dir, { do: 'answer', q: 'Q1', text: 'take them', words: 'take them', pick: 1 });
  assert.equal(r.ok, true);
  assert.equal(r.said, 'Q1 answered with option 1: recorded as D1 · not done: putting away card 1, because card 1 is put away already');
  assert.deepEqual(acts(e, 'answer.act').map((x) => [x.pick, x.refused]), [[1, 'card 1 is put away already']]);
  assert.doesNotMatch(e.ok(['next']), /Q1/);
  ask(e, ['--act', '1 accept 2']);
  e.ok(['drop', '2', '--why', 'not needed']);
  const out = e.ok(['answer', 'Q2', '--pick', '1', '--words', 'take it']);
  assert.match(out, /^Q2 answered with option 1: recorded as D2 · not done: accepting card 2, because .+$/m);
  assert.match(out, /^the answer stands; what it asked for is left for the console/m);
  assert.match(e.ok(['next']), /Q2 was answered with option 1, and accepting card 2 was not done: .*→ minions answer Q2 --pick 1\|none --words "take it"/);
  e.ok(['answer', 'Q2', '--pick', 'none', '--words', 'take it']);
  assert.doesNotMatch(e.ok(['next']), /Q2/);
}));

test('an answer in words to a question whose options carry acts records only the answer, and next lists it until the console settles it', withEnv({ git: false }, (e) => {
  board(e);
  ask(e, ['--act', '1 accept 1', '--act', '2 drop 1 2']);
  const out = e.ok(['answer', 'Q1', 'only the page, not the mail', '--words', 'only the page, not the mail']);
  assert.match(out, /its options carry acts, and no option was picked/);
  assert.deepEqual(acts(e, 'card.accept'), []);
  assert.match(e.ok(['next']), /Q1 was answered in his own words, and its options carry acts: an answer to act on \("only the page, not the mail"; option 1 accepts card 1, option 2 drops cards 1 2\) → minions answer Q1 --pick <n>\|none --words "only the page, not the mail"/);
  assert.match(e.ok(['answer', 'Q1', '--pick', '1', '--words', 'only the page, not the mail']), /^Q1: option 1 accepts card 1: 1 of the 1 it named let in$/m);
  assert.equal(acts(e, 'card.accept')[0].words, 'only the page, not the mail');
  assert.doesNotMatch(e.ok(['next']), /Q1/);
  ask(e, ['--act', '1 accept 2']);
  e.ok(['answer', 'Q2', 'let me think', '--words', 'let me think']);
  e.ok(['accept', '2', '--words', 'fine, take it']);
  assert.doesNotMatch(e.ok(['next']), /Q2/, 'once every act of its options holds, nothing is left to act on');
}));

test('an answer in words stays listed while an act of its options does not hold, and, when one held before he answered, until the console settles it', withEnv({ git: false }, (e) => {
  board(e);
  const words = (q, text) => e.ok(['answer', q, text, '--words', text]);
  ask(e, ['--act', '1 accept 1', '--act', '2 drop 2']);
  words('Q1', 'the second, I think');
  e.ok(['accept', '1', '--words', 'take it']);
  assert.match(e.ok(['next']), /Q1 was answered in his own words/, 'the other option\'s act has not come to hold');
  e.ok(['drop', '2', '--why', 'not needed']);
  assert.doesNotMatch(e.ok(['next']), /Q1/);
  ask(e, ['--act', '1 accept 1', '--act', '2 drop 1']);
  words('Q2', 'drop it');
  assert.match(e.ok(['next']), /Q2 was answered in his own words/, 'an act that already held does not answer for him');
  e.ok(['drop', '1', '--why', 'not needed', '--words', 'drop it']);
  assert.match(e.ok(['next']), /Q2 was answered in his own words/);
  e.ok(['answer', 'Q2', '--pick', 'none', '--words', 'drop it']);
  assert.doesNotMatch(e.ok(['next']), /Q2/);
}));

test('an answer in words whose option asks for an act that already holds is settled by its pick: the act counts as done and nothing is left to do', withEnv({ git: false }, (e) => {
  board(e);
  ask(e, ['--act', '1 accept 1', '--act', '2 drop 1']);
  e.ok(['answer', 'Q1', 'drop it', '--words', 'drop it']);
  e.ok(['drop', '1', '--why', 'not needed']);
  assert.match(e.ok(['next']), /Q1 was answered in his own words/);
  assert.match(e.ok(['answer', 'Q1', '--pick', '2', '--words', 'drop it']), /^Q1: option 2 drops card 1: card 1 is dropped already$/m);
  assert.deepEqual(acts(e, 'answer.act').map((x) => [x.pick, x.refused ?? null]), [[2, null]]);
  assert.doesNotMatch(e.ok(['next']), /Q1/);
}));

test('keep on the page picks the option the work goes on with, and its act; weighty acts are flagged for the page to ask first', withEnv({ git: false }, async (e) => {
  board(e);
  e.ok(['set', 'runner.worker.cmd', 'true {prompt}', '--words', 'w']);
  ask(e, ['--act', '2 accept 1'], { waits: ['--meanwhile', '2'] });
  const kept = await act(e.dir, { do: 'keep', q: 'Q1' });
  assert.equal(kept.ok, true, kept.said);
  assert.match(kept.said, /option 2 accepts card 1/);
  e.ok(['add', 'invoice list', '--plain', 'The invoice list.', '--c', '[see] it lists them', '--tag', 'invoices', '--words', 'a tag for invoices']);
  assert.equal(ask(e, ['--act', '1 engine on', '--act', '2 put away tag:invoices']).code, 0);
  assert.equal(ask(e, ['--act', '1 accept 2']).code, 0);
  const parts = e.json(['owner']).waiting.filter((w) => w.kind === 'question').map((w) => w.parts.options.map((o) => o.act?.weighty ?? null));
  assert.deepEqual(parts.slice(-2), [['the engine', 'the whole tag invoices'], [null, null]]);
}));

test('page: an option shows its act; a weighty act asks first with its own Undo; an act not done is said in plain words, with no command line', () => {
  const html = fs.readFileSync(PAGE_FILE, 'utf8');
  const code = (name) => {
    const lines = html.split('\n');
    const at = lines.findIndex((l) => l.startsWith(`function ${name}(`));
    assert.ok(at >= 0, `the page has no ${name}`);
    return lines.slice(at, lines.findIndex((l, i) => i > at && l === '}') + 1).join('\n');
  };
  const h = new Function(`const calls = []; const toggleEngine = () => calls.push('engine'); const askParkTag = (t) => calls.push('series ' + t); const askBringBack = (c) => calls.push('back ' + c.join(','));
    ${['plain', 'whyNot', 'actUndo', 'notDoneText', 'answeredText', 'askedAgain'].map(code).join('\n')}
    return { actUndo, notDoneText, answeredText, askedAgain, calls };`)();
  const engine = h.actUndo({ do: 'engine' });
  engine.ask();
  assert.deepEqual(engine.body, { do: 'engine', on: true });
  assert.equal(h.askedAgain({ do: 'answer', q: 'Q1', undoAs: engine.body }), true, 'the done list offers the engine\'s own Undo for an answer that turned it on');
  h.actUndo({ do: 'park', tag: 'ux' }).ask();
  h.actUndo({ do: 'drop', cards: [3, 4] }).ask();
  assert.deepEqual(h.calls, ['engine', 'series ux', 'back 3,4']);
  assert.equal(h.actUndo({ do: 'accept', cards: [3, 4] }).ask, null, 'accepting several cards has no Undo on the page today, and none here');
  const said = 'Q2 answered with option 1: recorded as D2 · not done: accepting card 2, because card 2 is dropped; run node "/x/minions.mjs" reopen 2';
  const t = h.notDoneText({ do: 'answer', q: 'Q2' }, { said });
  assert.equal(t, 'Answered Q2, and the board did not do what the option asks: accepting card 2, because card 2 is dropped. It is left for your console.');
  assert.doesNotMatch(t, /minions |--|`/);
  assert.equal(h.notDoneText({ do: 'answer', q: 'Q2' }, { said: 'Q2 answered: recorded as D2' }), null);
  assert.equal(h.answeredText({ do: 'answer', q: 'Q1' }, { text: 'accepts cards 1 2', past: 'accepted cards 1 2' }, { said: 'Q1 answered with option 1: recorded as D1 · option 1 accepts cards 1 2' }), 'Answered Q1, and the board accepted cards 1 2 in your name.');
  assert.equal(h.answeredText({ do: 'answer', q: 'Q1' }, { text: 'accepts cards 1 2 3', past: 'accepted cards 1 2 3' }, { said: 'Q1 answered with option 1: recorded as D1 · option 1 accepts cards 1 2 3: 2 of the 3 it named let in, 1 accepted already' }), 'Answered Q1, and the board accepted cards 1 2 3 in your name (2 of the 3 it named let in, 1 accepted already).');
  const stage = code('stQuestion');
  assert.match(stage, /Picking it ' \+ esc\(optAct\(i\)\.text\)/, 'each option shows the act it carries');
  assert.match(html, /if \(oa && oa\.weighty\) \{\n\s+const own = actUndo\(oa\);\n\s+confirmAct\(/, 'a weighty act asks first');
});
