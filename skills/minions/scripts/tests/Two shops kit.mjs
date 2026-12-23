// Two machines of one shared board on trial, each with a clone of the repository its cards land in.
import path from 'node:path';
import { makeRepo, script } from './board.mjs';
import { cloneRepo } from './helpers.mjs';
import { WORDS, sharedBoard } from './Shared present kit.mjs';

// their shop, with a check that says whether its door opens and whether it shuts
export function twoShops(e) {
  const { machines: [one, two], there } = sharedBoard(e);
  const code = makeRepo(path.join(e.base, 'code'));
  for (const m of [one, two]) {
    m.shop = cloneRepo(code, path.join(e.base, `shop of ${m.name}`));
    m.ok('repo', 'add', 'shop', m.shop);
  }
  const lists = script(e, 'lists.mjs', "import fs from 'node:fs';\nfor (const what of ['opens', 'shuts']) console.log(`${fs.existsSync(`${what}.txt`) ? 'passed' : 'failed'} the door ${what}`);\n");
  one.ok('set', 'product', 'shop', ...WORDS);
  one.ok('set', 'checks.fast.cmd', script(e, 'fast.mjs', "import fs from 'node:fs';\nprocess.exit(fs.existsSync('opens.txt') ? 0 : 1);\n"), ...WORDS);
  one.ok('set', 'checks.fast.outcomes', `command ${lists}`, ...WORDS);
  return { one, two, there };
}

// the check run on this machine, on the code of its shop as it stands
export const check = (e, m) => e.run(['run', 'fast'], { cwd: m.shop, env: { MINIONS_ROOT: m.dir } });
