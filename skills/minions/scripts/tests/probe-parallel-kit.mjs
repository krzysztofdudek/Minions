import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { script, wtOf, commitFile } from './helpers.mjs';

export const PROBE = `import fs from 'node:fs';
const [name, times, pause, partner] = process.argv.slice(2);
if (!fs.existsSync('go.txt')) process.exit(1);
fs.appendFileSync(times, \`start \${name} \${Date.now()}\\n\`);
const starts = (who) => fs.readFileSync(times, 'utf8').split('\\n').filter((l) => l.startsWith(\`start \${who} \`)).length;
const end = Date.now() + Number(pause);
while (partner && starts(partner) < starts(name) && Date.now() < end) await new Promise((r) => setTimeout(r, 20));
await new Promise((r) => setTimeout(r, 500));
fs.appendFileSync(times, \`end \${name} \${Date.now()}\\n\`);
console.log(\`probe \${name} saw go.txt\`);
process.exit(fs.existsSync(\`broken-\${name}.txt\`) ? 1 : 0);
`;

// six cards whose probes pass once go.txt is in, landed in one batch; the probe of card 3 runs alone
// Each probe holds half a second, so probes started at once show it. Where a test checks that two overlap, each of them first waits for the other to start, and gives it
// up after 3 s, so a run that starts them one after another shows too.
const PARTNER = { 1: 'p2', 2: 'p1', 4: 'p5', 5: 'p4' };
export function sixGuarded(e, parallel) {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  e.ok(['set', 'land.parallel', String(parallel), '--words', 'probes at once']);
  const dir = path.join(e.dir, '.minions', 'probes', 'x');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'times.mjs'), PROBE);
  const times = path.join(e.base, 'times.log');
  for (let k = 1; k <= 6; k++) {
    e.ok(['add', `part ${k}`, '--c', 'works', '--area', 'a', '--words', 'w']);
    e.ok(['probe', String(k), `node {probes}/x/times.mjs p${k} "${times}" 3000${parallel > 1 && PARTNER[k] ? ` ${PARTNER[k]}` : ''}`]);
  }
  assert.match(e.ok(['probe', 'exclusive', 'P3', '--why', 'it needs the machine to itself']), /^P3 runs alone: no other probe runs while it does$/m);
  const wt = wtOf(e.ok(['dispatch', '1', '2', '3', '4', '5', '6']));
  commitFile(wt, 'go.txt', 'go\n', '1: go');
  fs.writeFileSync(times, '');
  assert.match(e.ok(['report', 'B1', '--done', 'all'], { cwd: wt }), /B1 landed at .* · probes 6\/6 · cards 1 2 3 4 5 6 done/);
  return times;
}

export function spans(file) {
  const at = {};
  for (const line of fs.readFileSync(file, 'utf8').split('\n').filter(Boolean)) {
    const [what, name, ms] = line.split(' ');
    const span = (at[name] ??= {});
    span[what] = Number(ms);
  }
  return at;
}

export const overlap = (a, b) => a.start < b.end && b.start < a.end;
