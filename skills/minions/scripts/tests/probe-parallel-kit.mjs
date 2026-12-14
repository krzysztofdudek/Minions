import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { script, wtOf, commitFile } from './helpers.mjs';

export const PROBE = `import fs from 'node:fs';
const [name, times, pause] = process.argv.slice(2);
if (!fs.existsSync('go.txt')) process.exit(1);
fs.appendFileSync(times, \`start \${name} \${Date.now()}\\n\`);
await new Promise((r) => setTimeout(r, Number(pause)));
fs.appendFileSync(times, \`end \${name} \${Date.now()}\\n\`);
console.log(\`probe \${name} saw go.txt\`);
process.exit(fs.existsSync(\`broken-\${name}.txt\`) ? 1 : 0);
`;

// five cards whose probes pass once go.txt is in, landed in one batch; the probe of card 3 runs alone
// pause is how long each probe holds, in milliseconds: 3 s where a test checks that probes overlap, half a second where it checks that they do not, so a run that starts them at once still shows
export function fiveGuarded(e, parallel, pause = 3000) {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  e.ok(['set', 'land.parallel', String(parallel), '--words', 'probes at once']);
  e.ok(['set', 'probes.when', 'landing', '--words', 'standing probes guard each landing']);
  const dir = path.join(e.dir, '.minions', 'probes', 'x');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'times.mjs'), PROBE);
  const times = path.join(e.base, 'times.log');
  for (let k = 1; k <= 5; k++) {
    e.ok(['add', `part ${k}`, '--c', 'works', '--area', 'a', '--words', 'w']);
    e.ok(['probe', String(k), `node {probes}/x/times.mjs p${k} "${times}" ${pause}`]);
  }
  assert.match(e.ok(['probe', 'exclusive', 'P3', '--why', 'it needs the machine to itself']), /^P3 runs alone: no other probe runs while it does$/m);
  const wt = wtOf(e.ok(['dispatch', '1', '2', '3', '4', '5']));
  commitFile(wt, 'go.txt', 'go\n', '1: go');
  fs.writeFileSync(times, '');
  assert.match(e.ok(['report', 'B1', '--done', 'all'], { cwd: wt }), /B1 landed at .* · probes 5\/5 · cards 1 2 3 4 5 done/);
  return times;
}

export function spans(file, { first = false } = {}) {
  const at = {};
  for (const line of fs.readFileSync(file, 'utf8').split('\n').filter(Boolean)) {
    const [what, name, ms] = line.split(' ');
    const span = (at[name] ??= {});
    if (!first || span[what] === undefined) span[what] = Number(ms);
  }
  return at;
}

export const overlap = (a, b) => a.start < b.end && b.start < a.end;

export function probeRuns(e, from) {
  return e.events().filter((x) => x.do === 'run' && x.probe && x.n > from).map((x) => {
    const p = e.events().find((y) => y.do === 'probe.add' && y.id === x.probe);
    return { probe: p.cmd.split(' ')[2], exit: x.exit, tail: x.tail, expect: x.expect, where: x.where, log: e.ok(['log', `R${x.no}`]) };
  });
}
