import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, git, commitFile, script } from '../board.mjs';
import { Ctx } from '../../lib/context.mjs';
import { parseArgs } from '../../lib/args.mjs';

// Random orders of acts on two cards that bring the same two criteria, one proven by a named test and one by a look. After each act the board has to read
// as the plain rule does, which the class Rule keeps beside it. The seeds are fixed, so a failure names an order that fails again; they were picked for orders
// in which the criteria are met and lost often, a result turns while the test is named elsewhere, and a command of the check is put back after a change.
const SEEDS = [7, 10, 11, 12, 22, 36, 40, 50, 52];
const ACTS = 24;

const words = ['--words', 'yes'];
const SUITE = `import fs from 'node:fs';
const files = fs.readdirSync('.');
const cases = ['other', ...(files.some((f) => f.startsWith('export')) && !files.includes('hidden.txt') ? ['export'] : [])];
fs.mkdirSync('out', { recursive: true });
fs.writeFileSync('out/junit.xml', '<testsuite name="s">' + cases.map((n) => '<testcase classname="s" name="' + n + '"/>').join('') + '</testsuite>');
`;

function dice(seed) {
  let a = seed;
  return (n) => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) % n;
  };
}

// The rule: the newest result of the check as it is set now, or a look, meets a criterion when it was given after the last act that took back what met it, while no card the owner
// returned is still out. Returning a card, reverting a landing, landing a returned card again, dropping it and opening it again are such acts.
class Rule {
  constructor() {
    this.now = 0;
    this.cards = { a: { in: null, returned: false, dropped: false }, b: { in: null, returned: false, dropped: false } };
    this.standing = [];
    this.hidden = false;
    this.away = null;
    this.back = 0;
    this.worded = 0;
    // what the last run said, for each command the check has had
    this.command = 'first';
    this.results = {};
    this.look = 0;
  }

  waits(c) { return c.returned && !c.in && !c.dropped; }
  get held() { return Object.values(this.cards).some((c) => this.waits(c)); }
  get run() {
    const last = this.results[this.command];
    return !this.away && !this.held && !!last?.passed && last.at > Math.max(this.back, this.worded);
  }
  get see() { return !this.held && this.look > this.back; }

  // the acts that can come next, the likelier ones more than once: results and landings are common, so that what is taken back had been met
  can() {
    const out = [];
    const add = (times, ...acts) => acts.forEach((act) => out.push(...Array(times).fill(act)));
    add(this.standing.length ? 6 : 1, 'proof');
    add(2, 'look');
    add(this.hidden ? 4 : 1, this.hidden ? 'show' : 'hide');
    if (this.command === 'first') add(1, 'command second');
    else add(3, 'command first');
    if (this.away) add(3, 'name back', this.hidden ? 'show' : 'hide');
    else {
      add(2, 'other check');
      add(1, 'other words');
    }
    // a card builds the words it lands with, so no card moves while the criterion says something else
    if (this.away === 'other words') return out;
    for (const [k, c] of Object.entries(this.cards)) {
      if (c.in) add(1, `return ${k}`);
      else if (c.dropped) add(1, `reopen ${k}`);
      else {
        add(this.waits(c) || !this.standing.length ? 8 : 2, `land ${k}`);
        add(1, `drop ${k}`);
      }
    }
    for (const x of this.standing) add(1, `revert ${x.batch}`);
    return out;
  }

  after(act, batch) {
    this.now++;
    const [what, who] = act.split(' ');
    const c = this.cards[who];
    if (act === 'proof') this.results[this.command] = { at: this.now, passed: this.standing.length > 0 && !this.hidden };
    else if (act === 'look') this.look = this.now;
    else if (act === 'hide' || act === 'show') this.hidden = act === 'hide';
    else if (what === 'command') this.command = who;
    else if (what === 'other') this.away = act;
    else if (act === 'name back') {
      if (this.away === 'other words') this.worded = this.now;
      this.away = null;
    } else if (what === 'land') {
      if (c.returned) this.back = this.now;
      c.in = batch;
      this.standing.push({ batch, who });
    } else if (what === 'return') {
      Object.assign(c, { in: null, returned: true });
      this.back = this.now;
    } else if (what === 'revert') {
      this.standing = this.standing.filter((x) => x.batch !== who);
      for (const x of Object.values(this.cards)) if (x.in === who) x.in = null;
      this.back = this.now;
    } else {
      if (c.returned) this.back = this.now;
      c.dropped = what === 'drop';
    }
  }
}

function board(e) {
  const owner = (...args) => e.ok([...args, ...words]);
  const suite = script(e, 'suite.mjs', SUITE);
  owner('init', 'a shop', '--check', `fast=${script(e, 'ok.mjs', '')}`, '--check', `slow=${suite}`);
  owner('set', 'checks.slow.outcomes', 'junit out/junit.xml');
  commitFile(e.dir, '.gitignore', 'out/\n', 'reports stay out of git');
  owner('add', 'the shop', '--kind', 'requirement', '--plain', 'The shop works.');
  owner('add', 'the list exports', '--kind', 'requirement', '--from', '1', '--plain', 'It exports.', '--c', '[run:slow] the export passes');
  owner('add', 'the export is seen', '--kind', 'requirement', '--from', '1', '--plain', 'It is seen.', '--c', '[see] a file comes out');
  e.ok(['probe', '2', '--test', 'export', '--criterion', '1']);
  for (let i = 0; i < 2; i++) owner('add', '--under', '2.1', '--under', '3.1', '--again');
  const no = { a: '4', b: '5' };
  let files = 0;
  const commit = (message) => git(e.dir, 'commit', '-qm', message);
  const reword = (text) => owner('edit', '2', '--replace-c', text);
  return (act) => {
    const [what, who] = act.split(' ');
    if (act === 'proof') e.ok(['run', 'slow']);
    else if (act === 'look') e.ok(['see', '3', '--note', 'there', '--by', 'tester']);
    else if (act === 'hide') commitFile(e.dir, 'hidden.txt', `${files}\n`, 'the export hides');
    else if (act === 'show') {
      git(e.dir, 'rm', '-q', 'hidden.txt');
      commit('the export shows');
    } else if (what === 'command') owner('set', 'checks.slow.cmd', who === 'first' ? suite : `${suite} again`);
    else if (act === 'other check') reword('[run:fast] the export passes');
    else if (act === 'other words') reword('[run:slow] the export is quick');
    else if (act === 'name back') reword('[run:slow] the export passes');
    else if (what === 'land') {
      const start = git(e.dir, 'rev-parse', 'HEAD');
      commitFile(e.dir, `export-${++files}.txt`, `${files}\n`, `the export ${files}`);
      return e.ok(['land', '--here', no[who], '--since', start]).match(/^(B\d+) landed/m)[1];
    } else if (what === 'return') owner('return', no[who]);
    else owner(what, what === 'revert' ? who : no[who], '--why', 'so');
    return null;
  };
}

const asking = (e) => new Ctx({ args: parseArgs([]), cwd: e.dir, env: e.env(), stdin: () => '', command: 'test' }).board();

for (const seed of SEEDS) {
  test(`after each act of a random order a criterion reads as the rule says, and so does whether it was met since any moment before (seed ${seed})`, withEnv({}, (e) => {
    const roll = dice(seed);
    const rule = new Rule();
    const take = board(e);
    const past = [];
    const order = [];
    for (let i = 0; i < ACTS; i++) {
      const can = rule.can();
      const act = can[roll(can.length)];
      order.push(act);
      rule.after(act, take(act));
      const b = asking(e);
      const want = [rule.run, rule.see];
      past.push({ n: b.n, want });
      const [run, see] = [2, 3].map((no) => b.cardOf(String(no)));
      assert.deepEqual([run, see].map((r) => b.criteriaMet(r)[0].met), want, order.join(', '));
      const from = roll(past.length);
      // a criterion that says something else is another one, which was never met here
      const met = [0, 1].map((k) => (k === 1 || rule.away !== 'other words') && (past.slice(from + 1).some((x) => x.want[k]) || past.at(-1).want[k] || (past[from].want[k] && from < past.length - 1)));
      assert.deepEqual([run, see].map((r) => b.metAfter(r, 0, past[from].n)), met, `since act ${from + 1} of ${order.join(', ')}`);
    }
  }));
}
