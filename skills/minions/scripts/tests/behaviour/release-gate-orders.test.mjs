import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, git, commitFile, makeRepo, script } from '../board.mjs';
import { answer, kept } from '../orders.mjs';
import { dice } from '../Random orders kit.mjs';

const words = ['--words', 'tak'];
const DRAWN = 400;

// The rule, said plainly, for a requirement with two criteria and two cards: the first card brings both and has landed before the first act, the second brings
// the first criterion again and is open.
// While work of either is in the product, what may hold the release is that work, each criterion that is not met, and a card still open with nothing in. His words
// let out what holds when he says them, a criterion as he is shown it then: with a result that fails, or with none. They end for all of it when work of either card lands or is taken back, when he speaks against it or returns the
// requirement, and when its repository is released; for a criterion also when it is met, when its text changes and when it fails and did not before, or the other way round, and for an open card when it is dropped.
// A criterion is met by a proof given after its text and after whatever took back what met it: his return of a card that brings it or of the requirement, a
// revert of such a card's work, and, for a card he returned, its new landing and each time it is dropped or brought back. While that card is out nothing meets it.
class Rule {
  constructor({ by }) {
    this.now = 1;
    // a tick is given to the whole text, so any change of it asks for a new one
    this.ticked = by === 'see';
    const card = (brings, landings) => ({ brings, landings, text: 'A', finished: landings.length > 0, mark: null, by: null });
    this.cards = { first: card(2, ['A']), second: card(1, []) };
    this.text = 'A';
    this.worded = [0, 0];
    this.proof = [null, null];
    // the named test fails from the start
    this.red = by === 'run' ? 1 : 0;
    this.back = { A: 0, B: 0, two: 0 };
    this.returned = { A: new Set(), B: new Set(), two: new Set() };
    this.letOut = new Map();
  }

  get all() { return Object.values(this.cards); }
  met(i) {
    const at = i ? 'two' : this.text;
    if ([...this.returned[at]].some((c) => !c.finished && c.mark !== 'dropped')) return false;
    return this.proof[i] > Math.max(this.worded[i], this.back[at]);
  }
  shown(gap) {
    return gap === 'criterion 1' && this.red > Math.max(this.worded[0], this.back[this.text]) ? 'fails' : '';
  }
  get holding() {
    const unmet = [0, 1].filter((i) => !this.met(i)).map((i) => `criterion ${i + 1}`);
    const open = this.all.filter((c) => !c.finished && c.mark !== 'dropped');
    const works = this.all.filter((c) => c.landings.length);
    if (!works.length || (!unmet.length && !open.length)) return [];
    return [...works.map((c) => `work ${c.brings}`), ...unmet, ...open.filter((c) => !c.landings.length).map((c) => `card ${c.brings}`)];
  }
  get says() {
    const { holding } = this;
    return !holding.length ? 'none' : holding.every((x) => this.letOut.get(x) === this.shown(x)) ? 'over' : 'held';
  }

  takeBack(c, texts, returned = false) {
    for (const at of new Set([...texts, ...(c.brings === 2 ? ['two'] : [])])) {
      this.back[at] = this.now;
      if (returned) this.returned[at].add(c);
    }
  }
  // what a card he returned holds back starts anew each time the card comes in, goes or comes back
  turned(c) {
    for (const at of Object.keys(this.back)) if (this.returned[at].has(c)) this.back[at] = this.now;
  }
  mark(c, state, by) {
    if (state === 'dropped') this.letOut.delete(`card ${c.brings}`);
    if (state && c.mark === state && (by !== 'him' || c.by === 'him')) return;
    Object.assign(c, { mark: state, by });
    if (!c.finished) this.turned(c);
  }

  // null when the tool refuses the act here
  act(name) {
    const [, which, what] = /^the (first|second) card (.*)$/.exec(name) ?? [];
    const c = this.cards[which];
    const says = {
      returned: () => c.finished && (() => { this.takeBack(c, [c.text], true); Object.assign(c, { finished: false, mark: null }); this.letOut.clear(); }),
      'landed again': () => !c.finished && !c.mark && (() => { c.finished = true; c.landings.push(c.text); this.turned(c); this.letOut.clear(); }),
      reverted: () => c.landings.length && (() => { this.takeBack(c, [c.landings.pop(), c.text]); c.finished = false; this.letOut.clear(); }),
      'dropped by him': () => !(c.mark === 'dropped' && c.by === 'him') && (() => { this.mark(c, 'dropped', 'him'); if (c.landings.length) this.letOut.clear(); }),
      'dropped by the lead': () => !c.mark && (() => this.mark(c, 'dropped', 'the lead')),
      'put away': () => c.mark !== 'deferred' && (() => this.mark(c, 'deferred', 'him')),
      'brought back': () => c.mark && (() => this.mark(c, null, 'him')),
      words: () => () => { if (this.says === 'held') for (const x of this.holding) this.letOut.set(x, this.shown(x)); },
      'the requirement returned': () => this.met(0) && this.met(1) && (() => { this.back[this.text] = this.now; this.back.two = this.now; this.letOut.clear(); }),
      'a rule of his that names a card': () => () => this.letOut.clear(),
      'a rule of his for the board': () => () => {},
      'the text changed': () => () => this.reads('B'),
      'the text changed back': () => () => this.reads('A'),
      'its repository released': () => () => this.letOut.clear(),
      'another repository released': () => () => {},
      'the first criterion proven': () => () => { this.proof[0] = this.now; this.red = 0; },
      'the first criterion red': () => () => { this.proof[0] = null; this.red = this.now; },
      'the second criterion proven': () => () => { this.proof[1] = this.now; },
    }[what ?? name]();
    if (!says) return null;
    this.now += 1;
    says();
    // a card builds the text as it reads until its work is in
    for (const x of this.all) if (!x.finished && x.mark !== 'dropped') x.text = this.text;
    for (const i of [0, 1]) if (this.met(i) || this.letOut.get(`criterion ${i + 1}`) !== this.shown(`criterion ${i + 1}`)) this.letOut.delete(`criterion ${i + 1}`);
    return this;
  }
  reads(text) {
    if (this.text === text) return;
    this.text = text;
    this.worded[0] = this.now;
    if (this.ticked) this.worded[1] = this.now;
    this.letOut.delete('criterion 1');
  }
}

// the rule after these acts, null when the tool refuses one of them on the way
const ruled = (kind, order) => order.reduce((rule, name) => rule?.act(name) ?? null, new Rule(kind));

// The board every order starts from, and each act as the command of the tool that does it. repo: the name of the repository the work is in, null for the
// one the record lies in. by: what proves the first criterion, a look or a named test; the second is proven by his tick, or by a look beside a named test.
function built(e, { repo, by }) {
  const run = by === 'run';
  e.board('a shop', run ? e.passing() : ['--check', 'fast=node -e 0']);
  const api = makeRepo(path.join(e.base, 'code', 'api'));
  // once another repository is named, a check of the record's own is run only at its gate
  if (!run) e.ok(['repo', 'add', 'api', api]);
  const dir = repo ? api : e.dir;
  const flags = repo ? ['--repo', repo] : [];
  const says = (word) => script(e, 'passed tests.mjs', `process.stdout.write('${word} invoices add up: A\\n${word} B\\n');\n`);
  const other = run ? '[see] the tax' : '[owner] the tax';
  const req = String(e.leaf('invoices add up', [`[${by}] A`, other], flags));
  e.ok(['set', 'runner.worker.cmd', 'node -e 0 {prompt}', ...words]);
  e.ok(['engine', 'on', ...words]);
  e.ok(['engine', 'off', ...words]);
  const add = (...under) => e.ok(['add', ...under.flatMap((n) => ['--under', `${req}.${n}`]), '--again', ...flags, ...words]).match(/^(\d+) /m)[1];
  const first = add(1, 2);
  const second = add(1);
  let files = 0;
  const last = {};
  const land = (card) => () => {
    if (run) says('passed');
    const start = git(dir, 'rev-parse', 'HEAD');
    commitFile(dir, `work ${++files}.txt`, 'work\n', `work ${files}`);
    last[card] = e.ok(['land', '--here', card, '--since', start]).match(/B\d+/)[0];
  };
  const release = (name) => {
    fs.writeFileSync(path.join(name ? api : e.dir, 'CHANGELOG.md'), '# Changelog\n');
    e.ok(['release', `1.0.${++files}`, ...(name ? ['--repo', name] : []), '--write', ...words]);
  };
  const result = (word) => {
    says(word);
    commitFile(e.dir, `state ${++files}.txt`, 'state\n', `state ${files}`);
    e.run(['run', 'fast']);
  };
  const look = () => e.ok(['see', req, '--note', 'looked', '--by', 'tester']);
  const reword = (text) => {
    e.ok(['edit', req, '--replace-c', `[${by}] ${text}`, '--replace-c', other, ...words]);
    if (run) e.ok(['probe', req, '--test', text === 'A' ? 'invoices add up: A' : 'B', '--criterion', '1', '--why', 'the same words']);
  };
  const cardActs = (name, card) => ({
    [`${name} landed again`]: land(card),
    [`${name} dropped by the lead`]: () => e.ok(['drop', card, '--why', 'not needed']),
    [`${name} brought back`]: () => e.ok(['reopen', card, '--why', 'needed', ...words]),
    [`${name} put away`]: () => e.ok(['defer', card, '--why', 'later', ...words]),
    [`${name} dropped by him`]: () => e.ok(['drop', card, '--why', 'I do not want this', ...words]),
    [`${name} returned`]: () => e.ok(['return', card, '--words', 'not this']),
    [`${name} reverted`]: () => e.ok(['revert', last[card], '--why', 'not this way', ...words]),
  });
  land(first)();
  if (run) result('failed');
  const ofFirst = cardActs('the first card', first);
  const ofSecond = cardActs('the second card', second);
  return {
    req,
    acts: {
      words: () => e.run(['gate', '--over', ...words]),
      'the first criterion proven': () => (run ? result('passed') : look()),
      'the second criterion proven': () => (run ? look() : e.ok(['tick', req, ...words])),
      'the requirement returned': () => e.ok(['return', req, '--words', 'this is not what I want']),
      'a rule of his that names a card': () => e.ok(['decide', 'The total is always round.', '--scope', `card:${first}`, ...words]),
      'a rule of his for the board': () => e.ok(['decide', 'Everything is in English.', '--scope', 'all', ...words]),
      'the text changed': () => reword('B'),
      'the text changed back': () => reword('A'),
      'its repository released': () => release(repo),
      ...(run ? { 'the first criterion red': () => result('failed') } : { 'another repository released': () => release(repo ? null : 'api') }),
      ...ofFirst,
      ...ofSecond,
    },
    // an order in which the tool takes every act once, and what has to stand between two of them
    once: [
      'words', 'the first criterion proven', 'the second criterion proven', 'the requirement returned', 'a rule of his that names a card', 'a rule of his for the board', 'the text changed',
      'the text changed back', 'its repository released', run ? 'the first criterion red' : 'another repository released',
      ...['first', 'second'].flatMap((x) => [...(x === 'second' ? ['landed again'] : []), 'dropped by the lead', 'brought back', 'put away', 'dropped by him', 'brought back', 'returned', ...(x === 'first' ? ['landed again'] : []), 'reverted'].map((what) => `the ${x} card ${what}`)),
    ],
  };
}

const KINDS = [{ repo: null, by: 'see' }, { repo: 'api', by: 'see' }, { repo: null, by: 'run' }];
const where = (kind) => (kind.repo ? 'a named repository' : 'the repository of the record');

for (const kind of KINDS) {
  test(`in every order of two and of three acts, and in longer ones drawn at random, his words cover a gap as the rule says: two cards and two criteria, work in ${where(kind)}, proven by a ${kind.by === 'run' ? 'named test' : 'look'}`, withEnv({}, (e) => {
    const { acts, once } = built(e, kind);
    const made = kept(e);
    const results = ['the first criterion proven', 'the first criterion red'];
    for (const name of once) made.act(name, acts[name], { speaks: name === 'words', only: (x) => x.do !== 'run' || (kind.by === 'run' && results.includes(name)) });
    const names = [...new Set(once)];
    assert.deepEqual(names.filter((x) => !acts[x]).concat(Object.keys(acts).filter((x) => !names.includes(x))), []);
    const wrong = [];
    let asked = 0;
    const ask = (at, order) => {
      asked += 1;
      const { says } = ruled(kind, order);
      const got = answer(at.board);
      if (got !== says) wrong.push(`${order.join(', ')}: ${got}, and the rule says ${says}`);
    };
    const further = (at, order, left) => {
      for (const name of names) {
        const longer = [...order, name];
        if (!ruled(kind, longer)) continue;
        const then = made.next(at, name);
        ask(then, longer);
        if (left > 1) further(then, longer, left - 1);
      }
    };
    further(made.start(), [], 3);
    const roll = dice(7);
    for (let i = 0; i < DRAWN; i++) {
      let at = made.start();
      const order = [];
      for (const length = 5 + roll(8); order.length < length;) {
        // his words are said in most orders, since without them nothing can be let out
        const name = roll(6) ? names[roll(names.length)] : 'words';
        if (!ruled(kind, [...order, name])) continue;
        order.push(name);
        at = made.next(at, name);
      }
      ask(at, order);
    }
    wrong.sort((x, y) => x.length - y.length);
    assert.deepEqual(wrong.slice(0, 8), [], `${wrong.length} of ${asked} orders`);
  }));
}

function says(e, req) {
  const out = e.run(['gate']).all;
  if (/^not ready: .*(built and not proven|partly landed)/m.test(out)) return 'held';
  return new RegExp(`released over by .* requirement ${req} `).test(out) ? 'over' : 'none';
}

for (const [kind, ...order] of [
  [KINDS[0], 'words', 'the first card dropped by him', 'the first card brought back'],
  [KINDS[0], 'words', 'the first criterion proven', 'the second criterion proven', 'the requirement returned', 'words', 'the first card put away'],
  [KINDS[0], 'words', 'another repository released', 'the first card dropped by the lead'],
  [KINDS[0], 'words', 'the second card landed again', 'the first criterion proven', 'the second card reverted', 'the second card dropped by the lead'],
  [KINDS[0], 'words', 'the second card dropped by the lead'],
  [KINDS[1], 'words', 'its repository released'],
  [KINDS[1], 'words', 'another repository released'],
  [KINDS[1], 'words', 'its repository released', 'words', 'the first card dropped by him', 'the first card put away'],
  [KINDS[2], 'words', 'the second card landed again', 'the first criterion proven', 'the first criterion red', 'the second card reverted', 'the second card dropped by the lead'],
  [KINDS[2], 'words', 'the first criterion proven', 'the first criterion red'],
]) {
  const { says: expected } = ruled(kind, order);
  test(`the gate itself after ${order.join(', then ')}, in ${where(kind)}${kind.by === 'run' ? ', with a named test' : ''}: ${expected}`, withEnv({}, (e) => {
    const { req, acts } = built(e, kind);
    for (const name of order) acts[name]();
    assert.equal(says(e, req), expected);
  }));
}

// A change on its way: one of its cards has landed, two are open, and no card names the criterion it adds with a test on it. The same for its gaps: his words let
// that criterion out with the test named on it then, until it is proven or another test is named; it is proven by a pass given after its test was named.
function changeOnItsWay(e) {
  e.board('a shop', e.passing());
  const req = String(e.leaf('invoices add up', '[run] the total adds up'));
  e.ok(['set', 'runner.worker.cmd', 'node -e 0 {prompt}', ...words]);
  e.ok(['engine', 'on', ...words]);
  e.ok(['engine', 'off', ...words]);
  const cards = [1, 2, 3].map(() => e.ok(['add', '--under', `${req}.1`, '--again', ...words]).match(/^(\d+) /m)[1]);
  const says = (word) => script(e, 'passed tests.mjs', `process.stdout.write('passed invoices add up: the total adds up\\n${word} the rate\\n${word} the rate of today\\n');\n`);
  let files = 0;
  const work = () => commitFile(e.dir, `work ${++files}.txt`, 'work\n', `work ${files}`);
  const land = (card) => {
    says('passed');
    const start = git(e.dir, 'rev-parse', 'HEAD');
    work();
    e.ok(['land', '--here', card, '--since', start]);
  };
  const run = (word) => () => {
    says(word);
    work();
    e.run(['run', 'fast']);
  };
  const name = (what) => () => e.ok(['probe', req, '--test', what, '--criterion', '2', '--in', 'C1']);
  e.ok(['edit', req, '--add-c', '[run] an invoice shows the rate', '--add-c', '[see] the sum prints', ...cards.flatMap((c) => ['--with', c]), ...words]);
  e.ok(['edit', cards[2], '--under', `${req}.3`]);
  land(cards[0]);
  name('the rate')();
  return {
    words: () => e.run(['gate', '--over', ...words]),
    'the criterion proven': run('passed'),
    'the criterion red': run('failed'),
    'another test named': name('the rate of today'),
    'the first test named again': name('the rate'),
    'another card landed': () => land(cards[1]),
  };
}

function ruledChange(order) {
  const s = { named: 'the rate', proven: false, rest: false, test: null, landed: false };
  const says = () => (s.rest && (s.proven || s.test === s.named) ? 'over' : 'held');
  for (const act of order) {
    if (act === 'words' && says() === 'held') Object.assign(s, { rest: true, test: s.proven ? null : s.named });
    if (act === 'the criterion proven') Object.assign(s, { proven: true, test: null });
    if (act === 'the criterion red') s.proven = false;
    if (act.includes('test named')) {
      const named = act.startsWith('another') ? 'the rate of today' : 'the rate';
      Object.assign(s, { named, proven: false, test: s.test === named ? named : null });
    }
    if (act === 'another card landed') {
      if (s.landed) return null;
      // the check of the landing runs the test too, and passes it
      Object.assign(s, { landed: true, proven: true, rest: false, test: null });
    }
  }
  return says();
}

test('in every order of two and of three acts, and in longer ones drawn at random, his words cover the gaps of a change on its way as the rule says', withEnv({}, (e) => {
  const acts = changeOnItsWay(e);
  const made = kept(e);
  const names = Object.keys(acts);
  for (const name of names) made.act(name, acts[name], { speaks: name === 'words' });
  const wrong = [];
  const ask = (at, order) => {
    const got = answer(at.board);
    const says = ruledChange(order);
    if (got !== says) wrong.push(`${order.join(', ')}: ${got}, and the rule says ${says}`);
  };
  const further = (at, order, left) => {
    for (const name of names) {
      const longer = [...order, name];
      if (!ruledChange(longer)) continue;
      const then = made.next(at, name);
      ask(then, longer);
      if (left > 1) further(then, longer, left - 1);
    }
  };
  further(made.start(), [], 3);
  const roll = dice(11);
  for (let i = 0; i < DRAWN; i++) {
    let at = made.start();
    const order = [];
    for (let tries = 4 + roll(8); tries > 0; tries--) {
      const name = names[roll(names.length)];
      if (!ruledChange([...order, name])) continue;
      order.push(name);
      at = made.next(at, name);
    }
    ask(at, order);
  }
  wrong.sort((x, y) => x.length - y.length);
  assert.deepEqual(wrong.slice(0, 8), [], `${wrong.length} orders`);
}));

test('once a criterion of a change on its way that no card names was proven after his words and lost again, the gate holds until it is proven or he speaks again, also when another test is named on it after the loss', withEnv({}, (e) => {
  const acts = changeOnItsWay(e);
  const holds = (...over) => /^not ready: .*partly landed/m.test(e.run(['gate', ...over]).all);
  assert.ok(!holds('--over', ...words));
  acts['the criterion proven']();
  acts['the criterion red']();
  assert.ok(holds());
  acts['another test named']();
  assert.ok(holds());
  acts['the first test named again']();
  assert.ok(holds());
  acts['the criterion proven']();
  assert.ok(!holds());
  acts['the criterion red']();
  assert.ok(!holds('--over', ...words));
}));
