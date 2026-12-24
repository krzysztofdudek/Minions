import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { commitFile, withEnv, wtOf } from '../board.mjs';
import { parseArgs } from '../../lib/args.mjs';
import { Ctx } from '../../lib/context.mjs';
import { makeLeadSender } from '../../lib/leadthread.mjs';
import { watchEvents } from '../../lib/watch.mjs';
import { ON_TRIAL, sharedBoard } from '../Shared present kit.mjs';
import { AT, PERSON, asked, boardOn, inProcess, rulesOf, say, shared, told } from '../Say kit.mjs';

const WORDS = 'leave them out, but keep the last month';
const inWords = (q, words, { pick, at = AT } = {}) => ['say', q.item, '--print', q.print, ...(pick ? ['--pick', String(pick)] : []), '--words', words, '--person', PERSON, '--at', at, '--json'];
const saying = (m, q, words, more) => told(m.run(inWords(q, words, more)));
const read = (m, q, how, ...more) => m.ok(['answer', q.item, '--read', String(how), '--at', AT, ...more]);
const waits = (m) => m.json(['owner']).waits;
const card = (m, no) => m.json(['show', String(no)]);
const refused = (e, m, args, why) => {
  let r;
  assert.equal(e.wrote(() => { r = m.run(args); }), false, args.join(' '));
  assert.ok(r.code > 0, `${args.join(' ')}\n${r.all}`);
  assert.match(r.all, why);
  return r.all;
};
const nothingYet = (m, q) => {
  assert.deepEqual([waits(m), rulesOf(m, q), card(m, q.slow).column, !!card(m, q.page).blocked], [[], [], 'ready', true]);
};
const board = (e) => {
  e.board('g');
  return boardOn(e);
};
// a text that goes out from a matter, and a task of his, as his list shows them
const text = (m, matter, words) => {
  const item = m.ok(['duty', 'add', String(matter), words, '--place', 'e-mail', '--to', 'alice']).match(/O\d+/)[0];
  return waits(m).find((w) => w.item === item);
};
const task = (m) => {
  const item = m.ok(['add', 'Pay the bill', '--for', 'owner', '--plain', 'The bill is paid.', '--words', 'mine']).match(/^(\d+) /m)[1];
  return waits(m).find((w) => w.item === item);
};
const idea = (m, ...more) => {
  const item = m.ok(['add', 'Tidy the shelf', '--plain', 'The shelf is tidy.', '--c', '[see] ok', '--again', ...more]).match(/^(?:filed )?(\d+) /m)[1];
  return waits(m).find((w) => w.item === item);
};
const matter = (m) => idea(m, '--result', 'record');
const optionOf = (w, code) => w.shown.options.findIndex((o) => o.code === code) + 1;

for (const [where, pick, tell] of [
  ['alone, in another program', null, (m, q) => saying(m, q, WORDS)],
  ['beside an option, in another program', 2, (m, q) => saying(m, q, WORDS, { pick: 2 })],
  ['alone, in a chat', null, (m, q) => ({ exit: m.run(['answer', q.item, WORDS, '--words', WORDS]).code })],
]) {
  test(`words of his, ${where}, make no rule, run no act and free no card until a lead has recorded which option they mean`, withEnv({ git: false }, (e) => {
    const m = board(e);
    const q = asked(m);
    const first = tell(m, q);
    assert.equal(first.exit, 0, JSON.stringify(first));
    nothingYet(m, q);
    const again = saying(m, q, 'something else');
    assert.deepEqual([again.code, again.said.words, again.said.pick, again.said.read, again.said.done], ['answered', WORDS, pick, null, null]);
    if (first.said) assert.deepEqual({ ...again.said, taken: null }, first.said);
    nothingYet(m, q);
    for (const args of [['answer', q.item, '--pick', '1', '--words', 'yes'], ['answer', q.item, 'yes', '--words', 'yes'], ['withdraw', q.item, '--why', 'x', '--words', 'x']]) refused(e, m, args, /in his own words.*which no lead has read/);

    m.ok(['answer', q.item, '--read', '1', '--at', again.said.at]);
    assert.deepEqual([card(m, q.slow).column, !!card(m, q.page).blocked], ['dropped', false]);
    const [rule, ...more] = rulesOf(m, q);
    assert.deepEqual([more.length, rule.words], [0, WORDS]);
    assert.match(rule.text, /Leave them out$/);
    const { said } = saying(m, q, WORDS);
    assert.deepEqual([said.words, said.pick, said.read, !!said.done], [WORDS, pick, 1, true]);
  }));
}

test('words of his read as a rule hold in his exact words where the lead says they hold, and run the act of no option', withEnv({ git: false }, (e) => {
  const m = board(e);
  const q = asked(m);
  saying(m, q, WORDS, { pick: 1 });
  read(m, q, 'rule', '--scope', 'worker');
  const [rule, ...more] = rulesOf(m, q);
  assert.deepEqual([more.length, rule.scope, rule.words], [0, ['worker'], WORDS]);
  assert.ok(rule.text.endsWith(`Leave them out, and in his words: ${WORDS}`), rule.text);
  assert.deepEqual([card(m, q.slow).column, !!card(m, q.page).blocked], ['ready', false]);
  assert.deepEqual(saying(m, q, WORDS).said.read, [rule.label]);

  const other = asked(m, 'Should the mail leave out old orders?');
  refused(e, m, ['answer', other.item, 'the last month stays', '--read', 'rule', '--words', WORDS], /in his exact words/);
  m.ok(['answer', other.item, '--read', 'rule', '--words', WORDS]);
  assert.ok(rulesOf(m, { text: 'Should the mail' })[0].text.endsWith(`Answer: ${WORDS}`));
}));

test('words of his that ask something back are answered by asking anew, which names their moment, and the old question goes with no rule', withEnv({ git: false }, (e) => {
  const m = board(e);
  const q = asked(m);
  saying(m, q, 'which orders are old?');
  const anew = ['ask', 'Should the export drop the orders older than a year?', '--instead', q.item];
  refused(e, m, ['answer', q.item, '--read', 'anew', '--at', AT], /asked anew with its new wording/);
  refused(e, m, anew, /which no lead has read|that no lead has read/);
  const out = m.ok([...anew, '--at', AT]);
  assert.match(out, /“which orders are old\?” are read as a question back/);
  assert.deepEqual(waits(m).map((w) => [w.item, w.instead]), [[out.match(/^Q\d+/)[0], q.item]]);
  assert.deepEqual([rulesOf(m, q), !!card(m, q.page).blocked], [[], true]);
  refused(e, m, ['answer', q.item, '--read', '1', '--at', AT], /asked anew/);
}));

test('a text, a matter, a proposed requirement or a task he answered in his own words leaves his list, and is shown to him anew only once it reads otherwise, as a new request', withEnv({}, (e) => {
  const m = board(e);
  const letter = e.matter('write to alice');
  const top = e.leaf('The shop is tidy', '[see] ok');
  const reworded = (w) => ['edit', w.item, '--plain', 'Every shelf is tidy.', '--words', 'which one?'];
  for (const [make, change] of [[() => matter(m), reworded], [() => idea(m, '--kind', 'requirement', '--from', String(top)), reworded], [() => text(m, letter, 'We open at 9.'), (w) => ['duty', 'edit', w.item, 'We open at 10.']], [() => task(m), (w) => ['edit', w.item, '--plain', 'The bill of May is paid.', '--words', 'which one?']]]) {
    const w = make();
    const said = saying(m, w, 'which one?');
    assert.deepEqual([said.exit, said.said.read, waits(m)], [0, null, []], w.item);
    const anew = ['answer', w.item, '--read', 'anew', '--at', AT];
    refused(e, m, anew, /still reads as he was shown it/);
    refused(e, m, ['answer', w.item, '--read', 'rule', '--at', AT], /takes no rule out of his words/);
    m.ok(change(w));
    assert.deepEqual(waits(m), [], 'a change alone reads nothing');
    refused(e, m, ['answer', w.item, '--read', '1', '--at', AT], w.item.startsWith('O') ? /goes out only when he picks that/ : /reads otherwise than he was shown it/);
    m.ok(anew);
    const [now, ...rest] = waits(m);
    assert.deepEqual([rest.length, now.item, now.print === w.print, told(m.run(['say', w.item, '--print', w.print, '--pick', '1', '--json'])).code], [0, w.item, false, 'changed']);
    assert.deepEqual([say(m, now, 1).exit, waits(m)], [0, []]);
  }
}));

test('words of his on a task of his own, a matter or a proposed requirement are read as an option, which does what that option does with his words', withEnv({}, (e) => {
  const m = board(e);
  const top = e.leaf('The shop is tidy', '[see] ok');
  for (const [make, code, column, ends] of [[() => matter(m), 'take', 'ready', true], [() => matter(m), 'put_away', 'parked', false], [() => idea(m, '--kind', 'requirement', '--from', String(top)), 'approve', 'agreed', true]]) {
    const it = make();
    const first = saying(m, it, 'go on, before May');
    assert.deepEqual([first.said.read, first.said.done, first.said.ends, card(m, it.item).column], [null, null, true, 'ideas']);
    for (const args of [['accept', it.item, '--words', 'x'], ['defer', it.item, '--why', 'x', '--words', 'x'], ['drop', it.item, '--why', 'x', '--words', 'x']]) refused(e, m, args, /which no lead has read/);
    read(m, it, optionOf(it, code));
    const { said } = saying(m, it, 'go on, before May');
    assert.deepEqual([card(m, it.item).column, said.words, said.pick, said.read, said.ends, !!said.done], [column, 'go on, before May', null, optionOf(it, code), ends, true]);
  }
  const w = task(m);
  saying(m, w, 'I paid it on Monday');
  for (const args of [['tick', w.item, '--words', 'x'], ['drop', w.item, '--why', 'x', '--words', 'x'], ['done', w.item, '--words', 'x']]) refused(e, m, args, /which no lead has read/);
  read(m, w, optionOf(w, 'done'));
  assert.equal(card(m, w.item).column, 'done');
  const { said } = saying(m, w, 'I paid it on Monday');
  assert.deepEqual([said.person, said.at, said.words, said.read], [PERSON, AT, 'I paid it on Monday', optionOf(w, 'done')]);
}));

test('a reading names the moment of the words it is of, and is refused for another moment, for words already read and for none', withEnv({ git: false }, (e) => {
  const m = board(e);
  const q = asked(m);
  const reading = (at, how = '2') => ['answer', q.item, '--read', how, ...(at ? ['--at', at] : [])];
  refused(e, m, reading(AT), /has no words of his that wait for a reader/);
  saying(m, q, WORDS);
  refused(e, m, reading('2026-01-02T10:31:08Z'), /is another; nothing is recorded/);
  refused(e, m, reading(null), new RegExp(`--at ${AT}`));
  refused(e, m, [...reading(AT), '--words', 'keep them'], /on the record already/);
  refused(e, m, reading(AT, '3'), /one of the options, 1 to 2/);
  m.ok(reading(AT));
  refused(e, m, reading(AT), /has no words of his that wait for a reader|is answered already/);
  refused(e, m, reading(AT, 'rule'), /has no words of his that wait for a reader|is answered already/);
}));

test('of two leads who read the same words at once one reading stands, on one computer, where the second hears it, and on two, whose records come to say the same', withEnv({ git: false }, async (e) => {
  const { one, two, q } = shared(e);
  saying(one, q, WORDS);
  two.ok(['sync']);
  read(two, q, 1);
  one.run(['answer', q.item, '--read', '2', '--at', AT]);
  for (const m of [two, one, two]) m.run(['sync']);
  const inForce = [one, two].map((m) => rulesOf(m, q).filter((r) => r.inForce).map((r) => r.text));
  assert.equal(inForce[0].length, 1);
  assert.deepEqual(inForce[1], inForce[0]);

  const here = asked(one, 'Should the mail leave out old orders?');
  saying(one, here, WORDS);
  const both = await Promise.all([1, 2].map((n) => inProcess(e, one, ['answer', here.item, '--read', String(n), '--at', AT])));
  assert.deepEqual(both.map((r) => r.code).sort(), [0, 1], both.map((r) => r.all).join('\n'));
  assert.equal(rulesOf(one, { text: 'Should the mail' }).length, 1);
}));

test('on a record that holds only what stands the first reading of two computers stands, and the second is refused with nothing recorded', withEnv(ON_TRIAL, (e) => {
  const { machines: [one, two] } = sharedBoard(e);
  one.ok('ask', 'Should the export leave out old orders?', '--context', 'Some orders are five years old.', '--option', 'Leave them out => the export is quick', '--option', 'Keep them => the export is whole', '--recommend', '1', '--because', 'nobody reads them', '--nothing-waits', '--scope', 'all');
  const at = one.ok('answer', 'Q1', WORDS, '--words', WORDS).match(/--at (\S+)/)[1];
  two.ok('sync');
  two.ok('answer', 'Q1', '--read', '1', '--at', at);
  const late = one.run('answer', 'Q1', '--read', '2', '--at', at);
  assert.ok(late.code > 0, late.all);
  assert.match(late.all, /Leave them out/);
  for (const m of [one, two]) {
    m.ok('sync');
    assert.deepEqual(m.ok('list', 'decisions').match(/Answer: .*/g)?.map((line) => /Leave them out/.test(line)), [true]);
  }
}));

test('what cannot be taken back and a text that goes out are never read out of words: beside an option his words may only change nothing, and the act waits for that', withEnv({ git: false }, (e) => {
  const m = board(e);
  const letter = e.matter('write to alice');
  const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July'];
  const permanent = () => asked(m, `Should the orders of ${months.shift()} go for good?`, { permanent: true });
  const goingOut = () => text(m, letter, `We are closed in ${months.shift()}.`);
  const kinds = [
    { make: permanent, no: /only an option he picked decides it/, two: /--pick (<n>|1) --words "…" {3}or {3}.*--instead Q/, ways: ['1', '2', 'rule'],
      still: (x) => [card(m, x.slow).column, !!card(m, x.page).blocked, m.json(['list', 'decisions', '--all']).decisions.length], before: ['ready', true, 0] },
    { make: goingOut, no: /goes out only when he picks that|takes no rule/, two: /duty agree O\d+ --read <mark> --words "…" {3}or {3}.*duty edit O/, ways: ['1', '2', 'rule', 'anew'],
      still: (x) => /agreed by the owner|skipped/.test(m.ok(['duties', '--all']).split('\n').find((line) => line.includes(x.item))), before: false },
  ];
  for (const { make, no, two, ways, still, before } of kinds) {
    const heard = make();
    const listed = waits(m).length;
    const inChat = (...args) => assert.match(refused(e, m, ['answer', heard.item, ...args, '--words', 'hm, whatever you think'], no), two);
    for (const how of ways) inChat('--read', how);
    inChat('fine, go on', '--read', '1');
    if (make === permanent) for (const pick of ['1', 'none']) inChat('--read', 'rule', '--pick', pick);
    assert.deepEqual([still(heard), waits(m).length], [before, listed]);

    const written = [[heard, (x) => saying(m, x, 'fine, go on')]];
    if (make === permanent) written.push([make(), (x) => m.ok(['answer', x.item, 'fine, go on', '--words', 'fine, go on'])]);
    for (const [x, write] of written) {
      write(x);
      const { at } = saying(m, x, 'fine, go on').said;
      for (const how of ['1', '2', 'rule']) refused(e, m, ['answer', x.item, '--read', how, '--at', at], no);
      for (const how of ['1', 'rule']) refused(e, m, ['answer', x.item, '--read', how, '--words', 'fine, go on'], /which no lead has read/);
      assert.deepEqual(still(x), before);
    }

    const beside = make();
    saying(m, beside, 'and thank you', { pick: 1 });
    refused(e, m, ['answer', beside.item, '--read', '2', '--at', AT], /only as changing nothing about option 1/);
    refused(e, m, ['answer', beside.item, '--read', 'rule', '--at', AT], /only as changing nothing about option 1|takes no rule/);
    assert.deepEqual([still(beside), saying(m, beside, 'and thank you').said.done], [before, null]);
    read(m, beside, 1);
    assert.notDeepEqual(still(beside), before);
  }
  const picked = permanent();
  m.ok(['answer', picked.item, '--pick', '1', '--words', 'yes, delete them']);
  assert.equal(card(m, picked.slow).column, 'dropped');
}));

test('a lead that reads his words as a rule cannot put another option in the place of the one he picked, and what the lead names stands in no rule of his', withEnv({ git: false }, (e) => {
  const m = board(e);
  const q = asked(m);
  saying(m, q, WORDS, { pick: 1 });
  for (const pick of ['2', 'none']) refused(e, m, ['answer', q.item, '--read', 'rule', '--pick', pick, '--at', AT], /he picked option 1 of Q\d+ beside his words/);
  read(m, q, 'rule', '--pick', '1');
  assert.ok(rulesOf(m, q)[0].text.endsWith(`Leave them out, and in his words: ${WORDS}`));

  const alone = asked(m, 'Should the mail leave out old orders?');
  saying(m, alone, WORDS);
  read(m, alone, 'rule', '--pick', '2');
  assert.equal(rulesOf(m, { text: 'Should the mail' })[0].text, `Should the mail leave out old orders? Answer from ${PERSON}: ${WORDS}`);
}));

test('next, the watch and the lead\'s thread name words of his that no lead has read, with them and the commands that read them, until one has', withEnv({ git: false }, async (e) => {
  const m = board(e);
  fs.mkdirSync(path.join(e.dir, '.minions', 'local'), { recursive: true });
  const q = asked(m);
  const w = task(m);
  saying(m, q, WORDS);
  saying(m, w, 'which bill?');
  const lines = [new RegExp(`${q.item} was answered by ${PERSON} at ${AT} in his own words, which no lead has read: "${WORDS}".*answer ${q.item} --read <n> --at ${AT}.*answer ${q.item} --read rule --at ${AT}.*--instead ${q.item} --at ${AT}`),
    new RegExp(`card ${w.item} was answered .*"which bill\\?".*answer ${w.item} --read <n> --at ${AT}.*answer ${w.item} --read anew --at ${AT}`)];
  const heard = watchEvents(new Ctx({ args: parseArgs([]), cwd: e.dir, env: e.env(), stdin: () => '', command: 'watch' })).filter((x) => x.event === 'answer').map((x) => `${x.line} ${x.cmd}`).join('\n');
  for (const out of [m.ok(['next']), heard]) for (const line of lines) assert.match(out, line);
  for (const no of [q.item, w.item]) assert.match(m.ok(['show', no]), /which no lead has read/);
  assert.match(m.ok(['list', 'questions']), /answered in his own words, which no lead has read/);

  fs.writeFileSync(path.join(e.dir, '.minions', 'local', 'lead-thread.json'), JSON.stringify({ thread: 't1', title: 'Shop Lead' }));
  const sent = [];
  const sender = makeLeadSender({ env: e.env(), send: async (env, thread, message) => (sent.push(message), { ok: true, said: '' }), say: () => {} });
  for (const _ of [1, 2, 3]) { await sender.pass([e.dir]); await sender.looked?.(); }
  for (const words of [WORDS, 'which bill?']) assert.equal(sent.filter((x) => x.includes(words)).length, 1, sent.join('\n'));
  assert.match(m.ok(['next']), lines[0], 'that the words reached the thread is no reading');

  read(m, q, 2);
  read(m, w, optionOf(w, 'not_mine'));
  assert.doesNotMatch(m.ok(['next']), /which no lead has read/);
}));

test('an answer in his own words to a question whose work went on holds nothing until a lead names the option in it or none, and is refused without that', withEnv({}, (e) => {
  e.board('the goal', e.passing());
  const m = boardOn(e);
  const [out, open] = [e.card('the landed page', '[see] it shows'), e.card('the open page', '[see] it shows')];
  const question = (words) => {
    m.ok(['ask', words, '--context', 'Two forms are possible.', '--option', 'Short => it is quick', '--option', 'Long => it says all', '--recommend', '1', '--because', 'it is known', '--meanwhile', '1', '--allowed-by', 'go on', '--blocks', `${out},${open}`, '--scope', 'once']);
    return waits(m).find((w) => w.shown.text === words);
  };
  const [none, same, other] = ['Which form?', 'Which order?', 'Which line?'].map(question);
  const wt = wtOf(m.ok(['dispatch', String(out)]));
  commitFile(wt, 'page.txt', 'a\n', `${out}: page`);
  assert.match(e.ok(['report', 'B1', '--done', 'all'], { cwd: wt }), /B1 landed/);
  m.ok(['dispatch', String(open)]);
  const state = () => e.thing('B2').state;

  saying(m, same, 'the short one, as you do it');
  assert.doesNotMatch(read(m, same, 1), /must be undone/);
  assert.equal(state(), 'open');

  saying(m, none, 'a table');
  assert.equal(state(), 'open', 'nothing is held before a lead has read it');
  refused(e, m, ['answer', none.item, '--read', 'rule', '--at', AT], /names the option picked.*or none of them, in --pick/);
  const said = read(m, none, 'rule', '--pick', 'none');
  assert.match(said, new RegExp(`B2 \\(cards ${open}\\) was built under it: held, back to its worker`));
  assert.match(said, new RegExp(`B1 \\(cards ${out}\\) was built under it and has landed`));
  assert.match(said, new RegExp(`file what must be undone .*--from ${none.item}`));
  assert.equal(state(), 'back');
  assert.match(m.ok(['next']), new RegExp(`--from ${none.item}`));

  saying(m, other, 'long, please');
  assert.match(read(m, other, 2), new RegExp(`--from ${other.item}`));
}));
