import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { withEnv, git, commitFile, script, tmpDir, wtOf } from '../board.mjs';

const words = ['--words', 'tak'];
const reasonsOf = (out) => out.match(/^not ready: (.*)$/m)?.[1] ?? '';

function ruleOn(e) {
  e.ok(['set', 'runner.worker.cmd', 'node -e 0 {prompt}', ...words]);
  e.ok(['engine', 'on', ...words]);
  e.ok(['engine', 'off', ...words]);
}

function landHere(e, card, file) {
  const start = git(e.dir, 'rev-parse', 'HEAD');
  commitFile(e.dir, file, `${file}\n`, `work of ${file}`);
  e.ok(['land', '--here', String(card), '--since', start]);
}

const under = (e, leaf, n) => Number(e.ok(['add', '--under', `${leaf}.${n}`, ...words]).match(/^(\d+) /m)[1]);

function shop(e, criteria, cards) {
  e.board('a shop', ['--check', 'fast=node -e 0']);
  const req = e.leaf('invoices add up', criteria);
  ruleOn(e);
  return { req, cards: cards.map((n) => under(e, req, n)) };
}

// a board several tests start from is built by the first of them and copied for the others, with its repository
const kept = new Map();
after(() => kept.forEach(({ dir }) => fs.rmSync(dir, { recursive: true, force: true })));
function startFrom(e, name, build) {
  if (!kept.has(name)) {
    const made = build(e);
    const dir = tmpDir();
    fs.cpSync(e.dir, dir, { recursive: true, preserveTimestamps: true });
    kept.set(name, { made, dir });
    return made;
  }
  const { made, dir } = kept.get(name);
  fs.rmSync(e.dir, { recursive: true });
  fs.cpSync(dir, e.dir, { recursive: true, preserveTimestamps: true });
  // where this machine has the repository checked out, which init wrote for the first board
  fs.writeFileSync(`${e.dir}/.minions/local/repos.json`, JSON.stringify({ repo: e.dir }));
  return made;
}

// one card has brought the one criterion, which nobody has looked at
const landed = (e) => startFrom(e, 'landed', () => {
  const { req, cards: [card] } = shop(e, '[see] the total adds up', [1]);
  landHere(e, card, 'total.txt');
  return { req, card };
});

// the same after his words over that gap
const letOut = (e) => startFrom(e, 'let out', () => {
  const made = landed(e);
  assert.equal(says(e, made.req, '--over', ...words), 'over');
  return made;
});

// one card of two has landed
const halfLanded = (e) => startFrom(e, 'half landed', () => {
  const { cards: [total, tax] } = shop(e, ['[see] the total adds up', '[see] the tax adds up'], [1, 2]);
  landHere(e, total, 'total.txt');
  return { total, tax };
});

// three cards, one for each criterion, none landed yet
const three = (e) => startFrom(e, 'three', () => shop(e, ['[see] the total adds up', '[see] the tax adds up', '[see] the sum prints'], [1, 2, 3]));

// two cards have landed, the first for a criterion a named test proves; the check's own programs lie beside each copy, so each copy names them anew
const tested = (e) => {
  const [, flag] = e.passing();
  const req = startFrom(e, 'tested', () => {
    e.board('a shop', ['--check', flag]);
    const no = e.leaf('invoices add up', ['[run] the total adds up', '[see] the tax adds up']);
    ruleOn(e);
    landHere(e, under(e, no, 1), 'total.txt');
    landHere(e, under(e, no, 2), 'tax.txt');
    return no;
  });
  e.ok(['set', 'checks.fast.cmd', flag.slice('fast='.length), ...words]);
  e.ok(['set', 'checks.fast.outcomes', `command ${script(e, 'passed tests.mjs', '')}`, ...words]);
  return req;
};

test('after his words over a requirement half landed, another criterion that loses its proof holds it again, though its check stays green', withEnv({}, (e) => {
  const names = e.passing();
  e.board('a shop', names);
  const req = e.leaf('invoices add up', ['[run] the total adds up', '[see] the tax adds up']);
  ruleOn(e);
  const total = under(e, req, 1);
  const tax = under(e, req, 2);
  landHere(e, total, 'total.txt');
  e.ok(['defer', String(tax), '--why', 'later', ...words]);
  e.ok(['run', 'fast']);
  assert.doesNotMatch(reasonsOf(e.run(['gate', '--over', ...words]).all), /partly landed|not proven/);

  script(e, 'passed tests.mjs', "process.stdout.write('failed invoices add up: the total adds up\\n');\n");
  commitFile(e.dir, 'broke.txt', 'broke\n', 'the total breaks');
  const gate = e.run(['gate']).all;
  assert.doesNotMatch(reasonsOf(gate), /red at the tip/);
  assert.match(reasonsOf(gate), /1 change partly landed/);
  assert.match(gate, /^ {4}criterion 1 "the total adds up" · lacks the proof/m);
}));

// a card worked in a checkout and reported with no commit, since the product does it already
function landEmpty(e, card) {
  const cwd = wtOf(e.ok(['dispatch', String(card)]));
  e.ok(['report', String(e.thing(card).batch), '--done', 'all', '--note', 'there already'], { cwd });
}

test('a card finished with no commit of its own is in the product and is not waited for', withEnv({}, (e) => {
  const { req, cards } = three(e);
  landEmpty(e, cards[0]);
  landHere(e, cards[1], 'tax.txt');
  const gate = e.run(['gate']).all;
  assert.match(gate, new RegExp(`requirement ${req} \\(invoices add up\\) · being changed, 2 of 3 cards landed .* · waits for ${cards[2]}$`, 'm'));
}));

test('a look at a card that brought no commit of its own counts no more once work that was in at the look is reverted, until somebody looks again', withEnv({}, (e) => {
  const { cards: [total] } = shop(e, '[see] the total adds up', [1]);
  const other = e.leaf('the sum prints', '[see] a sum');
  const sum = under(e, other, 1);
  landHere(e, total, 'total.txt');
  landEmpty(e, sum);
  e.ok(['see', String(sum), '--note', 'it prints', '--by', 'tester']);
  assert.equal(e.thing(other).column, 'delivered');
  e.ok(['revert', 'B1', '--why', 'not this way', ...words]);
  assert.equal(e.thing(other).column, 'agreed');
  assert.match(reasonsOf(e.run(['gate']).all), /1 requirement built and not proven/);
  e.ok(['see', String(sum), '--note', 'it prints still', '--by', 'tester']);
  assert.equal(e.thing(other).column, 'delivered');
}));

test('work that was reverted is out of the product though its card was also said done', withEnv({}, (e) => {
  const { card: total } = landed(e);
  e.ok(['done', String(total), ...words]);
  e.ok(['revert', 'B1', '--why', 'not this way', ...words]);
  assert.doesNotMatch(e.run(['gate']).all, /built and not proven|in the product:/);
}));

test('one entry of a change names every card whose work is in the product, also one he dropped after it landed', withEnv({}, (e) => {
  const { cards } = three(e);
  landHere(e, cards[0], 'total.txt');
  e.ok(['drop', String(cards[0]), '--why', 'not this', ...words]);
  landHere(e, cards[1], 'tax.txt');
  const gate = e.run(['gate']).all;
  assert.match(gate, new RegExp(`being changed, 2 of 3 cards landed.* in the product: ${cards[0]} \\(.*, ${cards[1]} \\(`, 'm'));
}));

test('a card he returns after releasing over it holds the release again, and the gate still names the work that ships', withEnv({}, (e) => {
  const { total, tax } = halfLanded(e);
  e.run(['gate', '--over', ...words]);
  e.ok(['return', String(total), '--words', 'I do not want this']);
  e.ok(['defer', String(total), '--why', 'later', ...words]);
  e.ok(['defer', String(tax), '--why', 'later', ...words]);
  const gate = e.run(['gate']).all;
  assert.match(reasonsOf(gate), /partly landed|not proven/);
  assert.match(gate, new RegExp(`in the product: ${total} \\(`));
}));

// What the gate says of the requirement after a card leaves "landed", with no words of his and when the way comes after his words over the gap.
// held: built and not proven; over: released over by his words; gone: nothing of it is in the product, so it holds nothing.
const WAYS = [
  // way                                   no words  after his words
  ['returned',                             'held',   'held'],
  ['put away',                             'held',   'over'],
  ['dropped with his words',               'held',   'held'],
  ['dropped by the lead',                  'held',   'over'],
  ['said done again',                      'held',   'over'],
  ['reopened',                             'held',   'over'],
  ['reverted',                             'gone',   'gone'],
  ['landed twice, the second reverted',    'held',   'held'],
  ['returned and landed again',            'held',   'held'],
];

const leave = {
  returned: (e, card) => e.ok(['return', card, '--words', 'not this']),
  'put away': (e, card) => e.ok(['defer', card, '--why', 'later', ...words]),
  'dropped with his words': (e, card) => e.ok(['drop', card, '--why', 'not this', ...words]),
  'dropped by the lead': (e, card) => e.ok(['drop', card, '--why', 'no longer needed']),
  'said done again': (e, card) => e.ok(['done', card, ...words]),
  reopened: (e, card) => e.ok(['reopen', card, ...words]),
  reverted: (e) => e.ok(['revert', 'B1', '--why', 'not this way', ...words]),
  'landed twice, the second reverted': (e, card) => {
    e.ok(['return', card, '--words', 'not this']);
    landHere(e, card, 'total again.txt');
    e.ok(['revert', 'B2', '--why', 'worse', ...words]);
  },
  'returned and landed again': (e, card) => {
    e.ok(['return', card, '--words', 'not this']);
    landHere(e, card, 'total again.txt');
  },
};

function says(e, req, ...over) {
  const out = e.run(['gate', ...over]).all;
  if (/requirement(s)? built and not proven/.test(reasonsOf(out))) return 'held';
  if (new RegExp(`^not proven, released over .* requirement ${req} `, 'm').test(out)) return 'over';
  return new RegExp(`requirement ${req} \\(invoices add up\\) · in the product`).test(out) ? 'other' : 'gone';
}

for (const [way, bare, spoken] of WAYS) {
  for (const [told, expected] of [[false, bare], [true, spoken]]) {
    test(`a card ${way}${told ? ' after his words' : ''}: the gate reads its requirement as ${expected}`, withEnv({}, (e) => {
      const { req, card } = told ? letOut(e) : landed(e);
      leave[way](e, String(card));
      assert.equal(says(e, req), expected);
    }));
  }
}

// What becomes of a gap he let out, by what happens after his words. His words cover it for as long as it stays open without a break, and until a later
// word of his against the same work.
const LATER = [
  // what happens after his words                                    the gate
  ['nothing', 'over', () => {}],
  ['a look that met it, and the requirement returned', 'held', (e, { req }) => {
    look(e, req);
    e.ok(['return', String(req), '--words', 'this is not what I want']);
  }],
  ['a look that met it, the requirement returned, and his words said again', 'over', (e, { req }) => {
    look(e, req);
    e.ok(['return', String(req), '--words', 'this is not what I want']);
    e.run(['gate', '--over', '--words', 'let it go all the same']);
  }],
  ['a look at the card that met it, and the card returned', 'held', (e, { card }) => {
    look(e, card);
    e.ok(['return', String(card), '--words', 'not this']);
  }],
  ['its text changed', 'held', (e, { req }) => text(e, req, '[see] the total is round')],
  ['its text changed and changed back', 'held', (e, { req }) => {
    text(e, req, '[see] the total is round');
    text(e, req, '[see] the total adds up');
  }],
  ['the title of the requirement changed', 'over', (e, { req }) => e.ok(['edit', String(req), '--plain', 'The sums are right.', ...words])],
  ['a rule of his that names the requirement', 'held', (e, { req }) => e.ok(['decide', 'The total is always round.', '--scope', `card:${req}`, ...words])],
  ['a rule of his that names its card', 'held', (e, { card }) => e.ok(['decide', 'The total is always round.', '--scope', `card:${card}`, ...words])],
  ['a rule of his for the whole board', 'over', (e) => e.ok(['decide', 'Everything is in English.', '--scope', 'all', ...words])],
  ['other work landed', 'over', (e) => {
    const [, menu] = e.ok(['add', 'the shop has a menu', '--kind', 'requirement', '--from', '1', '--plain', 'It has a menu.', '--c', '[see] a menu', ...words]).match(/^(\d+) /m);
    landHere(e, under(e, menu, 1), 'menu.txt');
    look(e, menu);
  }],
];

const look = (e, no) => e.ok(['see', String(no), '--note', 'looked', '--by', 'tester']);
const text = (e, req, c) => e.ok(['edit', String(req), '--replace-c', c, ...words]);

for (const [what, expected, happens] of LATER) {
  test(`after his words over a gap, ${what}: the gate reads it as ${expected}`, withEnv({}, (e) => {
    const { req, card } = letOut(e);
    happens(e, { req, card });
    assert.equal(says(e, req), expected);
  }));
}

// the same with results: each word is what the named test says at a commit of its own, his words come at |, and nobody asks the gate for a result it had
const RESULTS = [
  ['failed | failed', 'over'],
  ['failed | passed failed', 'held'],
  ['passed failed | failed', 'over'],
  ['passed | failed', 'held'],
  ['failed | missing failed', 'over'],
];

for (const [line, expected] of RESULTS) {
  test(`a named test that says ${line.replace('|', 'and, after his words,')}: the gate reads its requirement as ${expected}`, withEnv({}, (e) => {
    const req = tested(e);
    let at = 0;
    for (const word of line.split(' ')) {
      if (word === '|') e.run(['gate', '--over', ...words]);
      else {
        script(e, 'passed tests.mjs', `process.stdout.write(${JSON.stringify(word === 'missing' ? 'passed another\n' : `${word} invoices add up: the total adds up\n`)});\n`);
        commitFile(e.dir, `state ${++at}.txt`, `${word}\n`, `state ${at}`);
        e.run(['run', 'fast']);
      }
    }
    assert.equal(says(e, req), expected);
  }));
}

test('an open card he let out holds the release again once it was dropped and brought back', withEnv({}, (e) => {
  const { tax } = halfLanded(e);
  e.ok(['defer', String(tax), '--why', 'later', ...words]);
  assert.doesNotMatch(reasonsOf(e.run(['gate', '--over', ...words]).all), /partly landed/);
  e.ok(['drop', String(tax), '--why', 'not needed', ...words]);
  e.ok(['reopen', String(tax), '--why', 'needed', ...words]);
  assert.match(reasonsOf(e.run(['gate']).all), /1 change partly landed/);
}));

for (const [names, expected] of [[['unknown'], 'over'], [['the total', 'unknown'], 'held']]) {
  test(`a criterion he let out with no test, ${names.length > 1 ? 'met by one test and then given another that no run lists' : 'given a test that no run lists'}: the gate reads its requirement as ${expected}`, withEnv({}, (e) => {
    const flags = e.passing();
    e.board('a shop', flags);
    e.leaf('a menu', '[run] is there');
    const req = e.leaf('invoices add up', '[see] the total adds up');
    e.ok(['edit', String(req), '--replace-c', '[run] the total adds up', ...words]);
    ruleOn(e);
    landHere(e, under(e, req, 1), 'total.txt');
    assert.equal(says(e, req, '--over', ...words), 'over');
    for (const name of names) {
      e.ok(['probe', String(req), '--test', name, '--criterion', '1']);
      script(e, 'passed tests.mjs', "process.stdout.write('passed the total\\npassed a menu: is there\\n');\n");
      commitFile(e.dir, `${name}.txt`, name, name);
      e.ok(['run', 'fast']);
    }
    assert.equal(says(e, req), expected);
  }));
}

// a change adds a criterion no card names, with a test on it, and one a card still open brings
for (const [green, last] of [['green before it was named', 'first'], ['green until the work that brought it was reverted', 'second']]) {
  test(`his words release over a change half landed also when a criterion no card names has a test that was ${green}, and the gate holds again once that test is proven after them and lost again`, withEnv({}, (e) => {
    const result = (word) => script(e, 'passed tests.mjs', `process.stdout.write('passed invoices add up: the total adds up\\n${word} the rate\\n');\n`);
    // gate --over records his words and then reads the gate as gate does
    const gate = (...over) => e.run(['gate', ...over]).all;
    const holds = (out) => /1 change partly landed/.test(reasonsOf(out));
    e.board('a shop', e.passing());
    const req = e.leaf('invoices add up', '[run] the total adds up');
    ruleOn(e);
    const add = () => Number(e.ok(['add', '--under', `${req}.1`, '--again', ...words]).match(/^(\d+) /m)[1]);
    const cards = [add(), add(), add()];
    result('passed');
    e.ok(['edit', String(req), '--add-c', '[run] an invoice shows the rate', '--add-c', '[see] the sum prints', ...cards.flatMap((c) => ['--with', String(c)]), ...words]);
    e.ok(['edit', String(cards[2]), '--under', `${req}.3`]);
    landHere(e, cards[0], 'total.txt');
    e.ok(['probe', String(req), '--test', 'the rate', '--criterion', '2', '--in', 'C1']);
    if (last === 'second') {
      e.ok(['edit', String(cards[1]), '--under', `${req}.2`]);
      landHere(e, cards[1], 'rate.txt');
      e.ok(['revert', 'B2', '--why', 'not this way', ...words]);
      e.ok(['edit', String(cards[1]), '--under', `${req}.1`]);
    }
    assert.ok(holds(gate()));
    const said = gate('--over', ...words);
    assert.match(said, /^released over by the owner's words: C1 /m);
    assert.ok(!holds(said));
    const run = (word) => {
      result(word);
      commitFile(e.dir, 'result.txt', `${word}\n${last}\n`, word);
      e.run(['run', 'fast']);
    };
    for (const [word, held] of [['passed', false], ['failed', true]]) {
      run(word);
      assert.equal(holds(gate()), held, word);
    }
    if (last === 'second') return;
    // naming another test in place of the one that proved it opens the gap anew too
    assert.ok(!holds(gate('--over', ...words)));
    run('passed');
    e.ok(['probe', String(req), '--test', 'the rate of today', '--criterion', '2', '--in', 'C1']);
    assert.ok(holds(gate()));
  }));
}
