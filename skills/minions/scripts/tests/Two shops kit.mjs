// Two machines of one shared board on trial, each with a clone of the repository its cards land in, whose landings go straight onto its branch at the remote.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { commitFile, git, makeRepo, script, wtOf } from './board.mjs';
import { cloneRepo } from './helpers.mjs';
import { WORDS, sharedBoard } from './Shared present kit.mjs';

// the repository of the shop at its remote, which each machine clones and lands on
export function codeAtRemote(e) {
  const code = path.join(e.base, 'code.git');
  git(e.base, 'clone', '-q', '--bare', makeRepo(path.join(e.base, 'code')), code);
  return code;
}

// their shop, with a check that says whether its door opens and whether it shuts. before: what the first machine does before it shares the board
export function twoShops(e, { deliver = 'push', before = () => {} } = {}) {
  const code = codeAtRemote(e);
  const opensShop = (m) => {
    m.shop = cloneRepo(code, path.join(e.base, `shop of ${m.name}`));
    m.ok('repo', 'add', 'shop', m.shop);
  };
  const lists = script(e, 'lists.mjs', "import fs from 'node:fs';\nfor (const what of ['opens', 'shuts']) console.log(`${fs.existsSync(`${what}.txt`) ? 'passed' : 'failed'} the door ${what}`);\n");
  const { origin, machines: [one, two], there } = sharedBoard(e, ['one', 'two'], (m) => {
    opensShop(m);
    m.ok('set', 'product', 'shop', ...WORDS);
    m.ok('set', 'deliver', deliver, ...WORDS);
    m.ok('set', 'checks.fast.cmd', script(e, 'fast.mjs', "import fs from 'node:fs';\nprocess.exit(fs.existsSync('opens.txt') ? 0 : 1);\n"), ...WORDS);
    m.ok('set', 'checks.fast.outcomes', `command ${lists}`, ...WORDS);
    before(m);
  });
  opensShop(two);
  return { origin, one, two, there, code };
}

// the check run on this machine, on the code of its shop as it stands
export const check = (e, m) => e.run(['run', 'fast'], { cwd: m.shop, env: { MINIONS_ROOT: m.dir } });

const inside = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir, { recursive: true }).map(String).sort() : []);
// what a dispatch could leave: the branches and the checkouts of this machine's shop, the folders of checkouts of any machine, and the notes of this one
export const leftOn = (e, m) => [
  git(m.shop, 'worktree', 'list', '--porcelain'), git(m.shop, 'for-each-ref', '--format=%(refname)', 'refs/heads'),
  inside(e.base).filter((f) => /^[^/]*B\d+-the-door[^/]*$/.test(path.basename(f)) && !f.includes('.git/') && !f.endsWith('.json')), inside(path.join(m.dir, '.minions', 'local', 'unmade')).filter((f) => f.endsWith('.json')),
];
// the card taken by this machine and built, not handed in yet
export function builds(m, no, file) {
  const wt = wtOf(m.ok('dispatch', String(no)));
  commitFile(wt, file, 'it does\n', file);
  return wt;
}
export const reports = (e, wt) => e.run(['report', `B${/-B(\d+)/.exec(path.basename(wt))[1]}`, '--done', 'all'], { cwd: wt });
// the card built, reported and landed on this machine, on the code of the shop as it stands there; gives what the report said
export function lands(e, m, no, file) {
  const { all } = reports(e, builds(m, no, file));
  assert.match(all, new RegExp(`landed at .*(cards ${no} done|· ${no} checking)`));
  return all;
}

// a change made by hand on this machine and pushed
export function brings(m, file, text = 'it does\n') {
  const commit = commitFile(m.shop, file, text, file);
  git(m.shop, 'push', '-q', 'origin', 'main');
  return commit;
}
export const pulls = (m) => git(m.shop, 'pull', '-q');
// the same shops with one card in Ready that both have read
export const shopsWithCard = (e) => {
  let card;
  const shops = twoShops(e, { before: (m) => { card = e.card('The door shuts', '[see] it shuts', [], { cwd: m.dir }); } });
  return { ...shops, card };
};
// how a machine is told who holds a card it asked for
export const heldBy = (card, person, then = ': no batch here takes it') => new RegExp(`card ${card} is held by ${person} on \\S+ since \\S+${then}`);
// who holds a card now, as every machine says it
export const heldNow = (m, card) => {
  const { person, machine, since } = m.card(card).held;
  return `held by ${person} on ${machine} since ${since}`;
};
// the folder of a batch
export const checkoutOf = (m, no) => m.json('show', `B${no}`).worktree;
// the same shops with two cards in Ready that both have read
export function shopsWithTwoCards(e, deliver) {
  let cards;
  const shops = twoShops(e, { deliver, before: (m) => { cards = ['The door opens', 'The door shuts'].map((title) => e.card(title, '[see] it does', [], { cwd: m.dir })); } });
  return { ...shops, cards };
}
export const tipOf = (dir) => git(dir, 'rev-parse', 'refs/heads/main');
export const holds = (dir, file, ref = 'HEAD') => git(dir, 'ls-tree', '--name-only', ref).split('\n').includes(file);
// the calls of git a refusal prints in its line of what to do, each as its arguments
export const gitCalls = (all) => (/^do: .*$/m.exec(all)?.[0].split(/[;:]? (?:then |or )?(?=git -C )/).slice(1) ?? []).map((call) => call.replace(/(,|;| or name| when).*$/, '').match(/"[^"]*"|\S+/g).slice(1).map((x) => x.replace(/^"|"$/g, '')));
