import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, wtOf, commitFile } from './helpers.mjs';

const PROBE = `import fs from 'node:fs';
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
function fiveGuarded(e, parallel, pause = 3000) {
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

function spans(file) {
  const at = {};
  for (const line of fs.readFileSync(file, 'utf8').split('\n').filter(Boolean)) {
    const [what, name, ms] = line.split(' ');
    const span = (at[name] ??= {});
    span[what] = Number(ms);
  }
  return at;
}

const overlap = (a, b) => a.start < b.end && b.start < a.end;

test('a landing starts its probes several at once, up to land.parallel, and a probe marked exclusive runs with no other', withEnv({}, (e) => {
  const times = fiveGuarded(e, 2);
  const at = spans(times);
  assert.deepEqual(Object.keys(at).sort(), ['p1', 'p2', 'p3', 'p4', 'p5']);
  assert.ok(overlap(at.p1, at.p2), 'p1 and p2 run at once');
  assert.ok(overlap(at.p4, at.p5), 'p4 and p5 run at once');
  for (const k of ['p1', 'p2', 'p4', 'p5']) assert.ok(!overlap(at.p3, at[k]), `the exclusive p3 runs without ${k}`);
  const most = Math.max(...Object.values(at).map((a) => Object.values(at).filter((b) => b.start <= a.start && a.start < b.end).length));
  assert.equal(most, 2, 'never more than land.parallel at once');
  assert.match(e.ok(['probes']), /^P3 card 3 · runs alone · /m);
  assert.equal(e.json(['probes']).probes.find((p) => p.label === 'P3').exclusive, true);
  assert.match(e.ok(['probe', 'exclusive', 'P3', '--off']), /^P3 runs beside other probes again$/m);
  assert.equal(e.json(['probes']).probes.find((p) => p.label === 'P3').exclusive, false);
}));

test('land.parallel 1 runs the probes of a landing one after another', withEnv({}, (e) => {
  const at = spans(fiveGuarded(e, 1, 500));
  const names = Object.keys(at);
  for (const a of names) for (const b of names) if (a !== b) assert.ok(!overlap(at[a], at[b]), `${a} and ${b} do not overlap`);
}));
