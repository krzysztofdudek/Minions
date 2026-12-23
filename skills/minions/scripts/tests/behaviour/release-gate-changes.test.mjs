import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, git, commitFile, script } from '../board.mjs';
import { answer, kept } from '../orders.mjs';
import { dice } from '../Random orders kit.mjs';

const words = ['--words', 'tak'];
const DRAWN = 400;

// The gate over a change on its way. One of its cards has landed, a second is open, no card names the criterion it adds with a test on it, and a third open card
// names another it adds. The requirement has a criterion of its own that nobody has looked at.
function changeOnItsWay(e) {
  e.board('a shop', e.passing());
  const req = String(e.leaf('invoices add up', ['[run] the total adds up', '[see] the tax adds up']));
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
  const name = (what) => () => e.ok(['probe', req, '--test', what, '--criterion', '3', '--in', 'C1']);
  e.ok(['edit', req, '--add-c', '[run] an invoice shows the rate', '--add-c', '[see] the sum prints', ...cards.flatMap((c) => ['--with', c]), ...words]);
  e.ok(['edit', cards[2], '--under', `${req}.4`]);
  land(cards[0]);
  name('the rate')();
  const second = cards[1];
  return {
    words: () => e.run(['gate', '--over', ...words]),
    'the criterion proven': run('passed'),
    'the criterion red': run('failed'),
    'another test named': name('the rate of today'),
    'the first test named again': name('the rate'),
    'the requirement put away': () => e.ok(['defer', req, '--why', 'later', ...words]),
    'the requirement brought back': () => e.ok(['reopen', req, '--why', 'now', ...words]),
    'the open card put away': () => e.ok(['defer', second, '--why', 'later', ...words]),
    'the open card dropped, and what landed to be taken back': () => e.ok(['drop', second, '--why', 'not needed', '--revert', '--words', 'take it back out']),
    'the open card brought back': () => e.ok(['reopen', second, '--why', 'needed', ...words]),
    'the open card dropped, and the change narrowed': () => e.ok(['drop', second, '--why', 'not needed', '--narrow', '--replace-c', '[run] the total adds up', '--replace-c', '[see] the tax adds up', '--replace-c', '[see] the sum prints', '--words', 'only what landed']),
    'the open card landed': () => land(second),
  };
}

// The rule, said plainly. The gaps are the work of each landed card, each card still open, the criterion the change adds with the test named on it, until it is
// proven by a pass given after its test was named or the change is narrowed, and, while the requirement is not put away, its own criterion. His words let out the
// gaps that stand when he says them. A gap that closes is let out no more; landing a card, putting the requirement away or bringing it back, and choosing to take
// back what landed end his words over the change.
class ChangeRule {
  constructor() {
    Object.assign(this, { second: 'open', named: 'the rate', proven: false, narrowed: false, away: false, letOut: new Set() });
  }
  get gaps() {
    const of = ['the first work', 'the third card'];
    if (this.second === 'landed') of.push('the second work');
    if (['open', 'away'].includes(this.second)) of.push('the second card');
    if (!this.proven && !this.narrowed) of.push(this.named);
    if (!this.away) of.push('its own criterion');
    return of;
  }
  get says() { return this.gaps.every((x) => this.letOut.has(x)) ? 'over' : 'held'; }

  // null when the tool refuses the act here
  act(name) {
    const out = this.second === 'dropped';
    const open = ['open', 'away'].includes(this.second);
    const does = {
      words: () => { if (this.says === 'held') for (const x of this.gaps) this.letOut.add(x); },
      'the criterion proven': () => { this.proven = true; },
      'the criterion red': () => { this.proven = false; },
      'another test named': !this.narrowed && (() => Object.assign(this, { named: 'the rate of today', proven: false })),
      'the first test named again': !this.narrowed && (() => Object.assign(this, { named: 'the rate', proven: false })),
      'the requirement put away': !this.away && (() => { this.away = true; this.letOut.clear(); }),
      'the requirement brought back': this.away && (() => { this.away = false; this.letOut.clear(); }),
      'the open card put away': this.second === 'open' && (() => { this.second = 'away'; }),
      'the open card dropped, and what landed to be taken back': open && (() => { this.second = 'dropped'; this.letOut.clear(); }),
      'the open card dropped, and the change narrowed': open && (() => { this.second = 'dropped'; this.narrowed = true; }),
      'the open card brought back': (out || this.second === 'away') && (() => { this.second = 'open'; }),
      'the open card landed': this.second === 'open' && (() => { this.second = 'landed'; this.proven = true; this.letOut.clear(); }),
    }[name];
    if (!does) return null;
    does();
    this.letOut = new Set([...this.letOut].filter((x) => this.gaps.includes(x)));
    return this;
  }
}

const ruled = (order) => order.reduce((rule, name) => rule?.act(name) ?? null, new ChangeRule());

test('in every order of two and of three acts, and in longer ones drawn at random, his words cover the gaps of a change on its way as the rule says', withEnv({}, (e) => {
  const acts = changeOnItsWay(e);
  const made = kept(e);
  const names = Object.keys(acts);
  for (const name of names) {
    if (name === 'the open card landed') acts['the open card brought back']();
    made.act(name, acts[name], { speaks: name === 'words' });
  }
  const wrong = [];
  const ask = (at, order) => {
    const got = answer(at.board);
    const { says } = ruled(order);
    if (got !== says) wrong.push(`${order.join(', ')}: ${got}, and the rule says ${says}`);
  };
  const further = (at, order, left) => {
    for (const name of names) {
      const longer = [...order, name];
      if (!ruled(longer)) continue;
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
    for (let tries = 6 + roll(10); tries > 0; tries--) {
      const name = roll(6) ? names[roll(names.length)] : 'words';
      if (!ruled([...order, name])) continue;
      order.push(name);
      at = made.next(at, name);
    }
    ask(at, order);
  }
  wrong.sort((x, y) => x.length - y.length);
  assert.deepEqual(wrong.slice(0, 8), [], `${wrong.length} orders`);
}));

const holds = (e, ...over) => /^not ready: .*(partly landed|not proven)/m.test(e.run(['gate', ...over]).all);

test('once a criterion of a change on its way that no card names was proven after his words and lost again, the gate holds until it is proven or he speaks again, also when another test is named on it after the loss', withEnv({}, (e) => {
  const acts = changeOnItsWay(e);
  assert.ok(!holds(e, '--over', ...words));
  acts['the criterion proven']();
  acts['the criterion red']();
  assert.ok(holds(e));
  acts['another test named']();
  assert.ok(holds(e));
  acts['the first test named again']();
  assert.ok(holds(e));
  acts['the criterion proven']();
  assert.ok(!holds(e));
  acts['the criterion red']();
  assert.ok(!holds(e, '--over', ...words));
}));

test('when he drops an open card of a change half landed and chooses to take back what landed, his earlier words over that change end: the gate holds until that work is out or he speaks again', withEnv({}, (e) => {
  const acts = changeOnItsWay(e);
  assert.ok(!holds(e, '--over', ...words));
  acts['the open card dropped, and what landed to be taken back']();
  assert.ok(holds(e));
  assert.ok(!holds(e, '--over', ...words));
}));

test('his words release over a change half landed also when its requirement is put away with a criterion not proven', withEnv({}, (e) => {
  const acts = changeOnItsWay(e);
  assert.ok(!holds(e, '--over', ...words));
  acts['the requirement put away']();
  assert.ok(holds(e));
  assert.ok(!holds(e, '--over', ...words));
  acts['the requirement brought back']();
  assert.ok(holds(e), 'its own criterion is a gap he was not shown then');
}));
