import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { script, commitFile, git, codeOf, wtOf, inlineScript } from './board.mjs';

// a batch a review sent back for one finding, shown by a named result, by a command or by a text alone, and the page it is about: PASSES, FAILS, BLIND (nothing looked at it) or CUT (stopped at its limit)
const words = ['--words', 'yes'];
const PLAIN = 'The owner sends a page that is not safe.';
const TEST = 'the page is safe';

// how the page stands in the folder it is looked at: main says it over the branch, so a row can change it between the report and the landing
const HOW = "import fs from 'node:fs';\nconst read = (f) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8').split('\\n')[0] : null);\nconst how = read('main.txt') ?? read('page.txt');\n";
const EXITS = 'process.exitCode = { closed: 0, open: 1, blind: 2, cut: 124 }[how] ?? 0;\n';
const COMMAND = inlineScript(`${HOW}${EXITS}`);

export const PASSES = 'closed';
export const FAILS = 'open';
export const BLIND = 'blind';
export const CUT = 'cut';

export function board(e, { rounds = 2, auto = false, only = true } = {}) {
  e.board('a shop', ['--check', 'fast=node -e 0']);
  const suite = script(e, 'suite.mjs', `${HOW}process.exitCode = how === 'cut' ? 124 : 0;\n`);
  const lists = script(e, 'lists.mjs', `${HOW}console.log('passed the shop opens');\nif (how === 'closed') console.log('passed ${TEST}');\nif (how === 'open') console.log('failed ${TEST}');\n`);
  for (const [key, value] of [['checks.suite.cmd', suite], ['checks.suite.outcomes', `command ${lists}`], ...(only ? [['checks.suite.only', `${suite} {tests}`]] : []), ['rounds', String(rounds)], ['land.auto', String(auto)]]) e.ok(['set', key, value, ...words]);
}

export function reported(e, name = 'page') {
  const card = e.card(`the ${name} is safe`, `[see] nobody sees another one's ${name}`, ['--class', 'critical', '--area', name]);
  const out = e.ok(['dispatch', String(card)]);
  const x = { e, name, card, wt: wtOf(out), label: out.match(/^(B\d+) open/m)[1] };
  commitFile(x.wt, `${name}.txt`, 'open\n', `the ${name}`);
  report(x);
  return x;
}

export const report = ({ e, label, wt }) => e.ok(['report', label, '--done', 'all'], { cwd: wt });
export const state = ({ e, label }) => e.thing(label).state;
export const main = (e) => git(e.dir, 'rev-parse', 'main');
export const reviews = (e) => e.json(['list', 'reviews']).reviews.length;

export function verdict({ e, label, wt }, findings = []) {
  const opened = e.ok(['review', label]);
  const lbl = opened.match(/^(V\d+) open/m)[1];
  fs.mkdirSync(path.join(e.dir, '.minions', 'local', 'inbox'), { recursive: true });
  fs.writeFileSync(path.join(e.dir, '.minions', 'local', 'inbox', `${lbl}.json`), JSON.stringify({ findings, covered: 'all' }));
  return { opened, brief: e.ok(['brief', lbl, '--code', codeOf(opened)]), said: e.ok(['verdict', lbl, '--code', codeOf(opened)], { cwd: wt }) };
}

const SHOWN = { result: { test: TEST, check: 'suite' }, command: { probe: COMMAND }, text: {} };
export const finding = (x, by) => ({ title: 'the page is open', plain: PLAIN, why: 'anyone reads it', blocks: true, about: x.card, breaks: { card: x.card, quote: `nobody sees another one's ${x.name}` }, done: ['[see] it is closed'], ...SHOWN[by] });

// a batch a review sent back for one finding, shown this way, and reported again with the page as given
export function sentBack(e, by) {
  const x = reported(e);
  assert.match(verdict(x, [finding(x, by)]).said, /^V1 changes: B1 back to w1 · 1 confirmed finding/m);
  return x;
}

export function mend(x, how, more = 'mended\n') {
  commitFile(x.wt, 'page.txt', `${how}\n${more}`, `the page is ${how}`);
  return report(x);
}
