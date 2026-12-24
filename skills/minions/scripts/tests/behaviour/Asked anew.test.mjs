import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv } from '../board.mjs';
import { makeLeadSender } from '../../lib/leadthread.mjs';
import { asked, boardOn, callOf, inProcess, rulesOf, say, shared, told } from '../Say kit.mjs';

const NEW = 'Should the export drop the orders older than a year?';
const waits = (m) => m.json(['owner']).waits;
const held = (m, q) => m.json(['show', q]).parts.waits.cards;

test('a new wording stands on the owner\'s list in place of the old one, holds what it held, and an answer to the old one is refused and names it', withEnv({ git: false }, (e) => {
  e.board('g');
  const m = boardOn(e);
  const q = asked(m);
  const before = held(m, q.item);
  m.ok(['later', q.item, '--words', 'not today']);
  const [off] = waits(m);
  const out = m.ok(['ask', NEW, '--instead', q.item]);
  const next = out.match(/^Q(\d+) asked/)[0].split(' ')[0];
  assert.match(out, new RegExp(`in place of ${q.item}`));
  assert.deepEqual(waits(m).map((w) => [w.item, w.now.later]), [[next, off.now.later]], 'his put-off came with it');
  m.ok(['later', next, '--back', '--words', 'show it']);
  const [one, ...rest] = waits(m);
  assert.deepEqual([rest.length, one.item, one.instead, one.shown.text, one.shown.context], [0, next, q.item, NEW, 'The export reads every order.']);
  assert.deepEqual(one.shown.options.map((o) => [o.choice, o.leads]), [['Leave them out', 'The export is quick.'], ['Keep them', 'The export stays slow.']]);
  assert.deepEqual(held(m, next), before);
  assert.match(m.run(['show', q.item]).all, new RegExp(`asked anew as ${next}`));

  const late = told(m.run(callOf(q, 1)));
  assert.deepEqual([late.code, late.instead], ['gone', next]);
  for (const args of [['answer', q.item, 'yes', '--words', 'yes'], ['answer', q.item, '--pick', '1', '--words', 'yes'], ['withdraw', q.item, '--why', 'x', '--words', 'x'], ['ask', NEW, '--instead', q.item]]) {
    let r;
    assert.equal(e.wrote(() => { r = m.run(args); }), false, args.join(' '));
    assert.ok(r.code > 0 && r.all.includes('asked anew') && r.all.includes(next), r.all);
  }
  assert.deepEqual(rulesOf(m, q), []);
  const said = say(m, { item: next, print: one.print }, 1);
  assert.equal(said.exit, 0, JSON.stringify(said));
  assert.equal(m.json(['show', String(q.slow)]).column, 'dropped', 'the act of the option came along');
}));

test('only whoever asked puts a new wording in its place, and nobody once it was answered or withdrawn, with nothing recorded', withEnv({ git: false }, (e) => {
  e.board('g');
  const m = boardOn(e);
  const q = asked(m);
  const refused = (args, why) => {
    let r;
    assert.equal(e.wrote(() => { r = m.run(args); }), false, args.join(' '));
    assert.ok(r.code > 0, r.all);
    assert.match(r.all, why);
  };
  refused(['ask', NEW, '--instead', q.item, '--by', 'bob'], /only whoever asked/);
  refused(['ask', NEW, '--instead', q.item, '--to', 'lead'], /Q\d+|owner/);
  m.ok(['ask', 'Is the page wide enough?', '--to', 'lead']);
  refused(['ask', NEW, '--instead', 'Q2'], /only a question to the owner is asked anew/);
  say(m, q, 2);
  refused(['ask', NEW, '--instead', q.item], /is answered|there is no question/);
  const other = asked(m, 'Should the mail leave out old orders?');
  m.ok(['withdraw', other.item, '--why', 'nobody asks any more', '--words', 'never mind']);
  refused(['ask', NEW, '--instead', other.item], /is withdrawn|there is no question/);
}));

test('an answer in his own words that no lead has read may be read as a question back, and until then it makes no rule', withEnv({ git: false }, (e) => {
  e.board('g');
  const m = boardOn(e);
  const q = asked(m);
  const before = held(m, q.item);
  const at = m.ok(['answer', q.item, 'but which orders are old?', '--words', 'but which orders are old?']).match(/--at (\S+)/)[1];
  assert.deepEqual([rulesOf(m, q), waits(m)], [[], []]);
  let r;
  assert.equal(e.wrote(() => { r = m.run(['ask', NEW, '--instead', q.item]); }), false, 'a new wording names the words it answers');
  assert.ok(r.code > 0 && r.all.includes(`--at ${at}`), r.all);
  const next = m.ok(['ask', NEW, '--instead', q.item, '--at', at]).split(' ')[0];
  assert.deepEqual(waits(m).map((w) => [w.item, w.instead]), [[next, q.item]]);
  assert.deepEqual(m.json(['list', 'decisions']).decisions.filter((d) => d.text.includes('which orders are old')), []);
  assert.deepEqual(held(m, next), before);
}));

test('the questions joined to the old wording and the work that went on with its option go to the new one', withEnv({ git: false }, (e) => {
  e.board('g');
  const m = boardOn(e);
  const q = asked(m);
  const second = asked(m, 'Should the report leave out old orders?');
  m.ok(['ask', 'Do old orders belong in the export?', '--to', 'lead', '--meanwhile', '1', '--allowed-by', 'go on', '--option', 'leave => less', '--option', 'keep => more', '--blocks', String(q.page)]);
  const lead = m.json(['list', 'questions']).questions.find((x) => x.text.startsWith('Do old orders')).label;
  m.ok(['answer', lead, `asked the owner: ${q.item}`, '--same-as', '1']);
  const next = m.ok(['ask', NEW, '--instead', q.item]).split(' ')[0];
  assert.match(m.run(['answer', next, 'leave them', '--read', 'rule', '--words', 'leave them']).all, /the work went on/);
  m.ok(['answer', next, '--pick', '1', '--words', 'leave them']);
  assert.match(m.ok(['show', lead]), /Leave them out|leave them/);
  m.ok(['ask', 'Should the report drop them?', '--instead', second.item, '--option', 'Yes => quick', '--option', 'No => slow', '--recommend', '2', '--because', 'safer']);
  const [w] = waits(m);
  assert.deepEqual([w.shown.options.map((o) => o.choice), w.instead], [['Yes', 'No'], second.item]);
}));

test('of an answer and a new wording made at once on two clones the first at the remote stands and the other hears of it', withEnv({ git: false }, (e) => {
  const { one, two, q } = shared(e);
  assert.equal(say(one, q, 1).exit, 0);
  one.ok(['sync']);
  const late = two.run(['ask', NEW, '--instead', q.item]);
  two.run(['sync']);
  one.ok(['sync']);
  two.ok(['sync']);
  assert.deepEqual(waits(two).map((w) => w.shown.text), [], late.all);
  assert.deepEqual(waits(one), []);
}));

test('the advice and the act of an option go with its words, and a new wording that lost the advised option gives the advice anew', withEnv({ git: false }, (e) => {
  e.board('g');
  const m = boardOn(e);
  const q = asked(m);
  let r;
  assert.equal(e.wrote(() => { r = m.run(['ask', NEW, '--instead', q.item, '--option', 'By year => older ones go', '--option', 'Keep them => The export stays slow.']); }), false);
  assert.ok(r.code > 0 && r.all.includes('--recommend'), r.all);
  const next = m.ok(['ask', NEW, '--instead', q.item, '--option', 'Ask each time => you choose', '--option', 'Leave them out => The export is quick.']).split(' ')[0];
  const { options } = waits(m)[0].shown;
  assert.deepEqual(options.map((o) => [o.choice, !!o.recommended, !!o.act]), [['Ask each time', false, false], ['Leave them out', true, true]], next);
}));

test('every step of a question asked anew twice leads to the newest wording', withEnv({ git: false }, (e) => {
  e.board('g');
  const m = boardOn(e);
  const q = asked(m);
  const second = m.ok(['ask', 'Should the export skip the old orders?', '--instead', q.item]).split(' ')[0];
  const last = m.ok(['ask', NEW, '--instead', second]).split(' ')[0];
  for (const old of [q.item, second]) {
    for (const args of [['answer', old, 'yes', '--words', 'yes'], ['withdraw', old, '--why', 'x', '--words', 'x'], ['show', old]]) assert.match(m.run(args).all, new RegExp(`asked anew as ${last}\\b`), args.join(' '));
  }
  assert.equal(told(m.run(callOf(q, 1))).instead, last);
}));

test('an answer from another program and a new wording made at the same moment on one computer never both stand', withEnv({ git: false }, async (e) => {
  e.board('g');
  const m = boardOn(e);
  for (const n of [1, 2, 3, 4, 5, 6]) {
    const q = asked(m, `Should the export leave out the orders of kind ${n}?`);
    const [answer] = await Promise.all([inProcess(e, m, callOf(q, 2)), inProcess(e, m, ['ask', `Should the export drop the orders of kind ${n}?`, '--instead', q.item])]);
    const said = told(answer);
    const open = waits(m).filter((w) => w.instead === q.item);
    assert.deepEqual(said.code ? [said.code, open.length, rulesOf(m, { text: `Should the export leave out the orders of kind ${n}?` }).length] : ['said', open.length], said.code ? ['gone', 1, 0] : ['said', 0], answer.all);
    if (said.code) assert.equal(said.instead, open[0].item);
  }
}));

test('a yes to a text from another program made at the same moment as an edit or a skip of it on one computer is seen by both', withEnv({ git: false }, async (e) => {
  e.board('g');
  const m = boardOn(e);
  const matter = e.matter('send the offers');
  const text = (n) => {
    const label = m.ok(['duty', 'add', String(matter), `Dear Anna, the price of offer ${n} is 12.`, '--place', 'e-mail', '--to', 'Anna Nowak']).match(/O\d+/)[0];
    const w = waits(m).find((x) => x.item === label);
    const yes = w.shown.options.findIndex((o) => o.code === 'approve') + 1;
    return { label, call: callOf({ item: label, print: w.print }, yes) };
  };
  for (const n of [1, 2, 3, 4, 5, 6]) {
    const skip = n % 2 === 0;
    const t = text(n);
    const other = skip ? ['duty', 'skip', t.label, '--why', 'not needed'] : ['duty', 'edit', t.label, `Dear Anna, the price of offer ${n} is 13.`];
    const [answer, act] = await Promise.all([inProcess(e, m, t.call), inProcess(e, m, other)]);
    const said = told(answer);
    // a skip that came first without his words is nobody's answer: the text is gone
    if (said.code) assert.deepEqual([said.code, act.code], [skip ? 'gone' : 'changed', 0], `${answer.all}${act.all}`);
    else if (skip) assert.notEqual(act.code, 0, act.all);
    else assert.equal(waits(m).some((w) => w.item === t.label), act.code === 0, act.all);
  }
}));

const theLeadHears = async (e) => {
  const sent = [];
  const sender = makeLeadSender({ env: e.env(), send: async (env, thread, message) => (sent.push(message), { ok: true, said: '' }), say: () => {} });
  for (const _ of [1, 2]) { await sender.pass([e.dir]); await sender.looked?.(); }
  assert.ok(sent.some((x) => x.includes('which orders are old')), sent.join('\n'));
};

const AFTER = {
  'told of them': [],
  'told of them, its card done': [['done']],
  'told of them, its card done and returned': [['done'], ['return']],
};

for (const [name, acts] of Object.entries(AFTER)) {
  for (const scoped of [false, true]) {
    test(`words of his are read as a question back once the lead's thread was ${name}${scoped ? ', on a question about no card' : ''}`, withEnv({ git: false }, async (e) => {
      e.board('g');
      fs.mkdirSync(path.join(e.dir, '.minions', 'local'), { recursive: true });
      fs.writeFileSync(path.join(e.dir, '.minions', 'local', 'lead-thread.json'), JSON.stringify({ thread: 't1', title: 'Shop Lead' }));
      const m = boardOn(e);
      const page = String(e.matter('the export page'));
      m.ok(['ask', 'Should the export leave out old orders?', '--context', 'The export reads every order.', '--option', 'Leave them out => quick', '--option', 'Keep them => slow', '--recommend', '1', '--because', 'nobody asked',
        ...(scoped ? ['--nothing-waits', '--scope', 'all'] : ['--blocks', page])]);
      m.ok(['answer', 'Q1', 'which orders are old?', '--words', 'which orders are old?']);
      const at = m.ok(['next']).match(/--instead Q1 --at (\S+)/)[1];
      await theLeadHears(e);
      for (const [act] of acts) m.ok([act, page, ...(act === 'done' ? ['--note', 'made'] : []), '--words', 'yes']);
      const next = m.ok(['ask', NEW, '--instead', 'Q1', '--at', at]).split(' ')[0];
      assert.deepEqual(waits(m).map((w) => [w.item, w.instead]), [[next, 'Q1']]);
      assert.deepEqual(m.json(['list', 'decisions']).decisions.filter((d) => d.text.includes('which orders are old')), []);
      assert.match(m.run(['show', 'Q1']).all, new RegExp(`asked anew as ${next}`));
    }));
  }
}
