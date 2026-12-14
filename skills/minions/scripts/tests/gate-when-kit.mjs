import { git, commitFile } from './helpers.mjs';

export const has = (file) => `node -e "process.exit(require('fs').existsSync('${file}')?0:1)"`;
export const absent = (file) => `node -e "process.exit(require('fs').existsSync('${file}')?1:0)"`;
export const wtOf = (out) => out.match(/^B\d+ open: .* · (.+)$/m)[1];

export function open(e, card, { probe = null } = {}) {
  const no = e.ok(['add', `card ${card}`, '--c', '[run] green', '--area', `a${card}`, ...(probe ? ['--probe', probe] : []), '--words', 'w']).match(/^(\d+) /m)[1];
  return wtOf(e.ok(['dispatch', no]));
}

export const add = (file) => (wt) => commitFile(wt, file, 'x\n', `add ${file}`);
export const drop = (file) => (wt) => {
  git(wt, 'rm', '-q', file);
  git(wt, 'commit', '-q', '-m', `drop ${file}`);
};

export function work(e, card, batch, change, opts) {
  const wt = open(e, card, opts);
  change(wt);
  return { wt, out: e.ok(['report', batch, '--done', 'all'], { cwd: wt }) };
}

export const gates = (e, name) => e.events().filter((x) => x.do === 'gate' && (!name || x.gate === name));
export const runsOf = (e, pred) => e.events().filter((x) => x.do === 'run' && pred(x));
export const tip = (e) => git(e.dir, 'rev-parse', 'main');
