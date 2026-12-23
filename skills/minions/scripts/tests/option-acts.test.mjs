import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, probeScript, makeRepo } from './helpers.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { act, listenFree } from '../lib/server.mjs';
import { makeHub } from '../lib/hub.mjs';

const AGENT = { env: { MINIONS_BY: 'w1' } };

function ask(e, extra, { options = ['take them => they go to work', 'leave them => they wait'], waits = extra.some((x) => /^\d (accept|drop|return|tick|put away) /.test(x)) ? [] : ['--nothing-waits'] } = {}) {
  return e.run(['ask', '--scope', 'once', 'Should the invoice work come in now?', '--context', 'Two ideas about invoices wait for you.',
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
  e.ok(['decide', 'one invoice per mail', '--scope', 'worker', '--words', 'his word']);
  ask(e, ['--act', '1 accept 1,2', '--act', '2 overturn D1']);
  assert.deepEqual(lastQuestion(e).options.map((o) => o.act), [{ do: 'accept', cards: [acts(e, 'card.add')[0].id, acts(e, 'card.add')[1].id] }, { do: 'overturn', rule: acts(e, 'decision')[0].id }]);
  assert.deepEqual(acts(e, 'card.accept'), []);
  assert.match(e.ok(['owner']), /option 1: take them => they go to work · picking it accepts “The invoice page” and “The invoice mail”\n\s+option 2: leave them => they wait · picking it overturns the decision “one invoice per mail”/);
  const parts = e.json(['owner']).waiting.find((w) => w.kind === 'question').parts;
  assert.equal(parts.options[0].act.text, 'accepts “The invoice page” and “The invoice mail”');
  assert.equal(parts.options[0].act.weighty, '“The invoice page” and “The invoice mail”');
  assert.equal(parts.options[1].act.weighty, null);
  assert.match(e.ok(['show', 'Q1']), /picking it accepts “The invoice page” and “The invoice mail”/);
}));

test('the page records no pick: the owner\'s pick said to an agent records the answer and the act by him, with the words he gave', withEnv({ git: false }, async (e) => {
  board(e);
  ask(e, ['--act', '1 accept 1']);
  assert.equal((await act(e.dir, { do: 'answer', q: 'Q1', text: 'take them', words: 'take them', pick: 1 })).ok, false, 'the page answers nothing');
  assert.deepEqual(acts(e, 'answer'), []);
  assert.match(e.ok(['answer', 'Q1', 'take them', '--pick', '1', '--words', 'take them']), /^Q1 answered with option 1: “take them” · recorded as D1 · cards 1 free · option 1 accepts “The invoice page”: 1 of the 1 it named let in$/m);
  const [answer] = acts(e, 'answer');
  const [accept] = acts(e, 'card.accept');
  assert.deepEqual([answer.pick, answer.by, answer.words], [1, 'owner', 'take them']);
  assert.deepEqual([accept.by, accept.words], ['owner', 'take them']);
  assert.match(e.ok(['list', 'cards']), /^1 · invoice page .* · ready$/m);
  ask(e, ['--act', '2 drop 2']);
  assert.match(e.ok(['answer', 'Q2', 'no, the mail can go', '--pick', '2', '--words', 'no, the mail can go']), /option 2 drops “The invoice mail”/);
  assert.deepEqual([acts(e, 'card.mark')[0].words, acts(e, 'card.mark')[0].state], ['no, the mail can go', 'dropped']);
}));

test('answer --pick on the command line does the same act; an option with no act is only an answer', withEnv({ git: false }, (e) => {
  board(e);
  ask(e, ['--act', '1 accept 1 2']);
  const out = e.ok(['answer', 'Q1', '--pick', '1', '--words', 'yes, both']);
  assert.match(out, /^Q1 answered with option 1: “take them” · recorded as D1 · cards 1 2 free · option 1 accepts “The invoice page” and “The invoice mail”: 2 of the 2 it named let in$/m);
  assert.match(out, /^accepted 1 2: ready/m);
  assert.equal(acts(e, 'answer')[0].text, 'take them');
  ask(e, ['--act', '1 drop 1']);
  e.ok(['answer', 'Q2', '--pick', '2', '--words', 'leave them']);
  assert.deepEqual(acts(e, 'card.mark'), []);
  assert.doesNotMatch(e.ok(['next']), /(?<![\w-])Q2(?!\w)/);
  ask(e, []);
  e.ok(['answer', 'Q3', '--pick', '1', '--words', 'take them']);
  assert.equal(acts(e, 'answer')[2].pick, 1);
  assert.doesNotMatch(e.ok(['next']), /(?<![\w-])Q3(?!\w)/);
  assert.match(e.run(['answer', 'Q1', '--pick', '1', '--words', 'again']).all, /Q1 is answered with option 1 and has no act left to do/);
  ask(e, ['--act', '1 accept 1']);
  assert.match(e.run(['answer', 'Q4', '--pick', '3', '--words', 'x']).all, /--pick names the option picked: give one from 1 to 2/);
}));

test('an act refused at the pick still records the answer, says plainly what was not done, and leaves a move until it holds', withEnv({ git: false }, async (e) => {
  board(e);
  ask(e, ['--act', '1 put away 1']);
  e.ok(['accept', '1', '--words', 'yes']);
  e.ok(['defer', '1', '--why', 'later', '--words', 'later']);
  assert.match(e.ok(['answer', 'Q1', 'take them', '--pick', '1', '--words', 'take them']), /^Q1 answered with option 1: “take them” · recorded as D1 · cards 1 free · not done: putting away “The invoice page”, because “The invoice page” is put away already$/m);
  assert.deepEqual(acts(e, 'answer.act').map((x) => [x.pick, x.refused]), [[1, '“The invoice page” is put away already']]);
  assert.doesNotMatch(e.ok(['next']), /(?<![\w-])Q1(?!\w)/);
  ask(e, ['--act', '1 accept 2', '--blocks', '1']);
  e.ok(['drop', '2', '--why', 'not needed']);
  const out = e.ok(['answer', 'Q2', '--pick', '1', '--words', 'take it']);
  assert.match(out, /^Q2 answered with option 1: “take them” · recorded as D2 · cards 1 free · not done: accepting “The invoice mail”, because .+$/m);
  assert.match(out, /^the answer stands; what it asked for is left for the console/m);
  assert.match(e.ok(['next']), /Q2 was answered with option 1, and accepting “The invoice mail” was not done: .*→ minions answer Q2 --pick 1\|none --words "take it"/);
  e.ok(['answer', 'Q2', '--pick', 'none', '--words', 'take it']);
  assert.doesNotMatch(e.ok(['next']), /(?<![\w-])Q2(?!\w)/);
}));

test('an answer in words to a question whose options carry acts records only the answer, and next lists it until the console settles it', withEnv({ git: false }, (e) => {
  board(e);
  ask(e, ['--act', '1 accept 1', '--act', '2 drop 1 2']);
  const out = e.ok(['answer', 'Q1', 'only the page, not the mail', '--words', 'only the page, not the mail']);
  assert.match(out, /its options carry acts, and no option was picked/);
  assert.deepEqual(acts(e, 'card.accept'), []);
  assert.match(e.ok(['next']), /Q1 was answered in his own words, and its options carry acts: an answer to act on \("only the page, not the mail"; option 1 accepts “The invoice page”, option 2 drops “The invoice page” and “The invoice mail”\) → minions answer Q1 --pick <n>\|none --words "only the page, not the mail"/);
  assert.match(e.ok(['answer', 'Q1', '--pick', '1', '--words', 'only the page, not the mail']), /^Q1: option 1 “take them” accepts “The invoice page”: 1 of the 1 it named let in$/m);
  assert.equal(acts(e, 'card.accept')[0].words, 'only the page, not the mail');
  assert.doesNotMatch(e.ok(['next']), /(?<![\w-])Q1(?!\w)/);
  ask(e, ['--act', '1 accept 2']);
  e.ok(['answer', 'Q2', 'let me think', '--words', 'let me think']);
  e.ok(['accept', '2', '--words', 'fine, take it']);
  assert.doesNotMatch(e.ok(['next']), /(?<![\w-])Q2(?!\w)/, 'once every act of its options holds, nothing is left to act on');
}));

test('an answer in words stays listed while an act of its options does not hold, and, when one held before he answered, until the console settles it', withEnv({ git: false }, (e) => {
  board(e);
  const words = (q, text) => e.ok(['answer', q, text, '--words', text]);
  ask(e, ['--act', '1 accept 1', '--act', '2 drop 2']);
  words('Q1', 'the second, I think');
  e.ok(['accept', '1', '--words', 'take it']);
  assert.match(e.ok(['next']), /Q1 was answered in his own words/, 'the other option\'s act has not come to hold');
  e.ok(['drop', '2', '--why', 'not needed']);
  assert.doesNotMatch(e.ok(['next']), /(?<![\w-])Q1(?!\w)/);
  ask(e, ['--act', '1 accept 1', '--act', '2 drop 1']);
  words('Q2', 'drop it');
  assert.match(e.ok(['next']), /Q2 was answered in his own words/, 'an act that already held does not answer for him');
  e.ok(['drop', '1', '--why', 'not needed', '--words', 'drop it']);
  assert.match(e.ok(['next']), /Q2 was answered in his own words/);
  e.ok(['answer', 'Q2', '--pick', 'none', '--words', 'drop it']);
  assert.doesNotMatch(e.ok(['next']), /(?<![\w-])Q2(?!\w)/);
}));

test('an answer in words whose option asks for an act that already holds is settled by its pick: the act counts as done and nothing is left to do', withEnv({ git: false }, (e) => {
  board(e);
  ask(e, ['--act', '1 accept 1', '--act', '2 drop 1']);
  e.ok(['answer', 'Q1', 'drop it', '--words', 'drop it']);
  e.ok(['drop', '1', '--why', 'not needed']);
  assert.match(e.ok(['next']), /Q1 was answered in his own words/);
  assert.match(e.ok(['answer', 'Q1', '--pick', '2', '--words', 'drop it']), /^Q1: option 2 “leave them” drops “The invoice page”: “The invoice page” is dropped already$/m);
  assert.deepEqual(acts(e, 'answer.act').map((x) => [x.pick, x.refused ?? null]), [[2, null]]);
  assert.doesNotMatch(e.ok(['next']), /(?<![\w-])Q1(?!\w)/);
}));

test('the page keeps no default: picking the option the work goes on with through an agent does its act; weighty acts are flagged', withEnv({ git: false }, async (e) => {
  board(e);
  e.ok(['set', 'runner.worker.cmd', 'true {prompt}', '--words', 'w']);
  ask(e, ['--act', '2 accept 1'], { waits: ['--meanwhile', '2', '--allowed-by', 'go on with what you recommend'] });
  assert.equal((await act(e.dir, { do: 'keep', q: 'Q1' })).ok, false, 'the page keeps nothing');
  assert.match(e.ok(['answer', 'Q1', 'keep it', '--pick', '2', '--words', 'keep it']), /option 2 accepts “The invoice page”/);
  e.ok(['add', 'invoice list', '--plain', 'The invoice list.', '--c', '[see] it lists them', '--tag', 'invoices', '--words', 'a tag for invoices']);
  assert.equal(ask(e, ['--act', '1 engine on', '--act', '2 put away tag:invoices']).code, 0);
  assert.equal(ask(e, ['--act', '1 accept 2']).code, 0);
  const parts = e.json(['owner']).waiting.filter((w) => w.kind === 'question').map((w) => w.parts.options.map((o) => o.act?.weighty ?? null));
  assert.deepEqual(parts.slice(-2), [['the engine', 'the whole tag invoices'], [null, null]]);
}));

test('hub: an option shows its act as text, and nothing sent to the hub does it', withEnv({}, async (e) => {
  const dir = path.join(e.base, 'boards', 'alpha');
  const at = { cwd: dir };
  makeRepo(dir);
  e.ok(['init', 'g', '--words', 'go'], at);
  e.ok(['add', 'invoice page', '--plain', 'The invoice page.', '--c', '[see] it has a colour'], { ...at, ...AGENT });
  e.ok(['ask', '--scope', 'once', 'Should the invoice work come in now?', '--context', 'One idea about invoices waits for you.', '--option', 'take it => it goes to work', '--option', 'leave it => it waits',
    '--recommend', '1', '--because', 'customers asked for it', '--act', '1 accept 1'], { ...at, ...AGENT });
  e.ok(['hub', 'find', 'add', path.join(e.base, 'boards', '*')], { cwd: e.base });
  const hub = makeHub({ env: e.env(), syncEvery: 0 });
  const url = `http://127.0.0.1:${await listenFree(hub.server, '127.0.0.1', 0)}/`;
  try {
    const d = await (await fetch(new URL('state', url))).json();
    const q = d.items.find((i) => i.kind === 'question');
    assert.match(q.parts.options[0].act.text, /invoice page/);
    const before = fs.readdirSync(path.join(dir, '.minions', 'events')).map((f) => fs.readFileSync(path.join(dir, '.minions', 'events', f), 'utf8')).join('');
    for (const path_ of ['act', `b/${d.boards[0].key}/act`]) {
      const r = await fetch(new URL(path_, url), { method: 'POST', headers: { 'content-type': 'application/json', 'x-minions-token': hub.token, origin: new URL(url).origin }, body: JSON.stringify({ do: 'answer', board: d.boards[0].key, question: 'Q1', pick: 1 }) });
      assert.notEqual(r.status, 200, path_);
    }
    assert.equal(fs.readdirSync(path.join(dir, '.minions', 'events')).map((f) => fs.readFileSync(path.join(dir, '.minions', 'events', f), 'utf8')).join(''), before);
  } finally {
    hub.server.closeAllConnections();
    await new Promise((r) => hub.server.close(r));
  }
}));

test('an option that holds a card until another is done records that wait at his pick: the card stays out of every dispatch until the other card is done or dropped, and no question about it is left open', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['set', 'engine.tags', 'feature:work', '--words', 'go']);
  e.ok(['add', 'first piece', '--plain', 'The first piece.', '--c', '[run] green', '--tag', 'feature:work', '--words', 'go']);
  e.ok(['add', 'second piece', '--plain', 'The second piece.', '--c', '[run] green', '--tag', 'feature:work', '--words', 'go']);
  const dispatched = () => [...new Set((e.ok(['next', '--json']).match(/dispatch [0-9 ]*/g) ?? []).join(' ').split(/\s+/).filter((x) => /^\d+$/.test(x)))];
  const holdIt = ['--option', 'Hold it until that piece is finished => it waits', '--option', 'Go on with it now => it goes ahead', '--recommend', '1', '--because', 'it needs that piece first'];
  assert.match(e.run(['ask', 'Should it wait until the piece it depends on is finished?', '--context', 'It depends on another piece of work.', ...holdIt, '--nothing-waits', '--act', '1 wait for 2']).all, /wait for makes the cards the question holds wait, and it holds none/);
  assert.match(e.run(['ask', 'Should it wait until the piece it depends on is finished?', '--context', 'It depends on another piece of work.', ...holdIt, '--blocks', '1', '--act', '1 wait for 1']).all, /card 1 cannot wait for itself/);
  e.ok(['ask', 'Should it wait until the piece it depends on is finished?', '--context', 'It depends on another piece of work.', ...holdIt, '--blocks', '1', '--act', '1 wait for 2']);
  assert.match(e.ok(['show', 'Q1']), /picking it makes “The first piece” wait for “The second piece” to be done/);
  assert.deepEqual(dispatched(), ['2']);
  const out = e.ok(['answer', 'Q1', '--pick', '1', '--words', 'Hold it until that piece is finished']);
  assert.match(out, /option 1 makes “The first piece” wait for “The second piece” to be done/);
  assert.doesNotMatch(out, /cards 1 free/);
  assert.deepEqual(dispatched(), ['2']);
  assert.deepEqual(e.json(['owner']).waiting.filter((w) => w.kind === 'question'), []);
  assert.match(e.ok(['show', '1']), /^blocked by: card 2$/m);
  e.ok(['drop', '2', '--why', 'not needed after all', '--words', 'go']);
  assert.deepEqual(dispatched(), ['1']);
}));

test('an option names the cards it acts on by their own lines, never by their numbers: in the owner\'s view, in its data and in the answer line', withEnv({ git: false }, (e) => {
  board(e);
  e.ok(['add', 'invoice note', '--c', '[see] it is printed', '--words', 'the note']);
  ask(e, ['--act', '1 accept 1,2', '--act', '2 drop 3']);
  const owner = e.ok(['owner']);
  assert.match(owner, /picking it accepts “The invoice page” and “The invoice mail”/);
  assert.match(owner, /picking it drops a card with no description yet/);
  assert.doesNotMatch(owner.split('\n').filter((l) => /^ +option \d/.test(l)).join('\n'), /\bcards? [0-9]/);
  const parts = e.json(['owner']).waiting.find((w) => w.kind === 'question').parts;
  assert.deepEqual(parts.options.map((o) => o.act.text), ['accepts “The invoice page” and “The invoice mail”', 'drops a card with no description yet']);
  assert.match(e.ok(['answer', 'Q1', '--pick', '1', '--words', 'take them']), /^Q1 answered with option 1: “take them” · recorded as D1 · cards 1 2 3 free · option 1 accepts “The invoice page” and “The invoice mail”: 2 of the 2 it named let in$/m);
}));

test('an option names a check by the card it guards, a change by the cards it changes and a decision by its text, never by a label', withEnv({ git: false }, (e) => {
  board(e);
  e.ok(['decide', 'one invoice per mail', '--scope', 'worker', '--words', 'his word']);
  const fail = probeScript(e, 'fail1.mjs', 'process.exit(1)\n');
  e.ok(['add', 'invoice total check', '--plain', 'The invoice total.', '--kind', 'defect', '--probe', fail]);
  assert.equal(ask(e, ['--act', '1 retire P1', '--act', '2 fine P1', '--act', '3 restore P1', '--act', '4 overturn D1'], { options: ['keep it => the check stays', 'fine it => the change is accepted', 'put it back => a card restores the checks', 'drop the decision => the rule ends'] }).code, 0);
  const shown = e.ok(['show', 'Q1']);
  assert.match(shown, /^option 1: keep it => the check stays · picking it retires the check on “The invoice total”$/m);
  assert.match(shown, /^option 2: fine it => the change is accepted · picking it marks the change in the check on “The invoice total” as fine$/m);
  assert.match(shown, /^option 3: put it back => a card restores the checks · picking it files the card that restores what the change in the check on “The invoice total” removed from what protects$/m);
  assert.match(shown, /^option 4: drop the decision => the rule ends · picking it overturns the decision “one invoice per mail”$/m);
  assert.doesNotMatch(shown.split('\n').filter((l) => l.startsWith('option ')).join('\n'), /[A-Z][0-9]/);
}));
