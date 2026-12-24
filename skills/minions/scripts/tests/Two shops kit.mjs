// Two machines of one shared board on trial, each with a clone of the repository its cards land in.
import fs from 'node:fs';
import path from 'node:path';
import { git, makeRepo, script } from './board.mjs';
import { cloneRepo } from './helpers.mjs';
import { WORDS, sharedBoard } from './Shared present kit.mjs';

// their shop, with a check that says whether its door opens and whether it shuts
export function twoShops(e) {
  const { origin, machines: [one, two], there } = sharedBoard(e);
  const code = makeRepo(path.join(e.base, 'code'));
  for (const m of [one, two]) {
    m.shop = cloneRepo(code, path.join(e.base, `shop of ${m.name}`));
    m.ok('repo', 'add', 'shop', m.shop);
  }
  const lists = script(e, 'lists.mjs', "import fs from 'node:fs';\nfor (const what of ['opens', 'shuts']) console.log(`${fs.existsSync(`${what}.txt`) ? 'passed' : 'failed'} the door ${what}`);\n");
  one.ok('set', 'product', 'shop', ...WORDS);
  one.ok('set', 'checks.fast.cmd', script(e, 'fast.mjs', "import fs from 'node:fs';\nprocess.exit(fs.existsSync('opens.txt') ? 0 : 1);\n"), ...WORDS);
  one.ok('set', 'checks.fast.outcomes', `command ${lists}`, ...WORDS);
  return { origin, one, two, there };
}

// the check run on this machine, on the code of its shop as it stands
export const check = (e, m) => e.run(['run', 'fast'], { cwd: m.shop, env: { MINIONS_ROOT: m.dir } });

const inside = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir, { recursive: true }).map(String).sort() : []);
// what a dispatch could leave: the branches and the checkouts of this machine's shop, the folders of checkouts of any machine, and the notes of this one
export const leftOn = (e, m) => [
  git(m.shop, 'worktree', 'list', '--porcelain'), git(m.shop, 'for-each-ref', '--format=%(refname)', 'refs/heads'),
  inside(e.base).filter((f) => /^[^/]*B\d+-the-door[^/]*$/.test(path.basename(f)) && !f.includes('.git/') && !f.endsWith('.json')), inside(path.join(m.dir, '.minions', 'local', 'unmade')).filter((f) => f.endsWith('.json')),
];
// the same shops with one card in Ready that both have read
export const shopsWithCard = (e) => {
  const shops = twoShops(e);
  const card = e.card('The door shuts', '[see] it shuts', [], { cwd: shops.one.dir });
  shops.two.ok('sync');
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
