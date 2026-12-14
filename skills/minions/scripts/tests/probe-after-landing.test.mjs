import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { withEnv, commitFile, wtOf, codeOf, SCRIPT } from './helpers.mjs';
import { SAYS, writeFile, inbox, standingAbout } from './probe-twin-kit.mjs';

const WHILE_P1_STANDS = (also = '') => `import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
const r = spawnSync(process.execPath, [${JSON.stringify(SCRIPT)}, 'list', 'probes', '--json', '--root', process.argv[2]], { encoding: 'utf8' });
if (r.status !== 0) process.exit(2);
const p1 = JSON.parse(r.stdout).probes.find((x) => x.label === 'P1');
if (p1 && p1.standing) { console.log('P1 still stands'); process.exit(1); }
${also}
process.exit(0);
`;
const SAYS_THREE = `let t = ''; try { t = fs.readFileSync('about.txt', 'utf8'); } catch {}
if (!t.includes('version three')) { console.log('the page does not say version three'); process.exit(1); }`;

function cardTwoReplacesP1(e, probeText) {
  const before = standingAbout(e);
  writeFile(path.join(e.dir, '.minions', 'probes', 'p', 'card-two.mjs'), probeText);
  assert.match(e.ok(['probe', '2', 'node {probes}/p/card-two.mjs {root}']), /^P2 guards card 2: red now/m);
  const wt = wtOf(e.ok(['dispatch', '2']));
  commitFile(wt, 'about.txt', 'version two\n', '2: version two');
  const twinFile = path.join(e.base, 'handed', 'about-two.mjs');
  writeFile(twinFile, SAYS('version two'));
  const twin = { replaces: 'P1', cmd: 'node {probes}/B2/about-two.mjs', files: [twinFile], at: before, why: 'the page says version two now' };
  return e.run(['report', 'B2', '-'], { cwd: wt, input: JSON.stringify({ cards: { 2: { state: 'done', proof: 'about.txt' } }, probe_twins: [twin] }) });
}

function approve(e) {
  const r = e.ok(['review', 'B2']);
  const label = r.match(/\bV\d+\b/)[0];
  e.ok(['brief', label]);
  inbox(e, label, { findings: [], covered: 'the twin guards what the page says', not_covered: 'nothing' });
  return e.ok(['verdict', label, '--code', codeOf(r)]);
}

test('a card\'s own probe that is red only while the probes its batch replaces stand does not send the batch back: the batch lands, the probe runs on the landed tip, and the card closes when it passes', withEnv({}, (e) => {
  const reported = cardTwoReplacesP1(e, WHILE_P1_STANDS());
  assert.equal(reported.code, 0, reported.err);
  assert.match(reported.out, /^P2 of card 2 waits for the landing: it reads P1, which this batch's twins replace, so it can pass only once the landing has retired it; it runs on the landed tip, and card 2 closes when it passes$/m);
  assert.doesNotMatch(reported.out, /back to you/);
  assert.match(reported.out, /^B2 reported: waits for a review/m);
  assert.equal(e.json(['show', 'B2']).state, 'reported');
  const p2 = e.events().find((x) => x.do === 'probe.add' && x.no === 2);
  assert.ok(!e.events().some((x) => x.do === 'run' && x.probe === p2.id && x.where === 'batch' && x.expect === 'pass'), 'the report does not run P2');

  const out = approve(e);
  assert.match(out, /^B2 landed at \w+ .*cards 2 done/m);
  assert.match(out, /^P1 retired: its twin P3 guards card 1 now$/m);
  assert.match(out, /^P2 of card 2 on main after the landing: green \(R\d+\) · card 2 is in done$/m);
  assert.equal(e.json(['show', '2']).column, 'done');
  assert.equal(e.json(['list', 'probes', '--json']).probes.find((x) => x.label === 'P2').standing, true);
}));

test('a card\'s own probe that is still red on the landed tip keeps the card from closing and sends it back to work, naming the failing probe', withEnv({}, (e) => {
  const reported = cardTwoReplacesP1(e, WHILE_P1_STANDS(SAYS_THREE));
  assert.equal(reported.code, 0, reported.err);
  assert.match(reported.out, /^P2 of card 2 waits for the landing/m);
  const out = approve(e);
  assert.match(out, /^B2 landed at /m);
  assert.match(out, /the page does not say version three/);
  assert.match(out, /^P2 of card 2 still RED on main after the landing \(R\d+\): card 2 does not close; it goes back to work at the top of Ready, with this run as its evidence$/m);
  assert.match(out, /^B2 landed at .*2 back in Ready/m);
  const card = e.json(['show', '2']);
  assert.equal(card.column, 'ready');
  assert.match(e.ok(['show', '2']), /^sent back: P2 is still red on main after B2 landed \(R\d+\)$/m);
  const back = e.events().filter((x) => x.do === 'card.return').at(-1);
  assert.equal(back.by, 'minions');
}));

test('a card\'s own probe that is red for a reason the landing does not remove still sends the batch back at its report', withEnv({}, (e) => {
  const reported = cardTwoReplacesP1(e, `import fs from 'node:fs';\n${SAYS_THREE}\nprocess.exit(0);\n`);
  assert.doesNotMatch(reported.out, /waits for the landing/);
  assert.match(reported.out, /^B2 back to you: P2 still fails$/m);
  assert.equal(e.json(['show', 'B2']).state, 'back');
}));

test('a card\'s own probe that exits 127 on the landed tip, as when the program it runs is missing, holds the card in checking as not run instead of sending it back to work', withEnv({}, (e) => {
  const reported = cardTwoReplacesP1(e, WHILE_P1_STANDS('process.exit(127);'));
  assert.equal(reported.code, 0, reported.err);
  assert.match(reported.out, /^P2 of card 2 waits for the landing/m);
  const out = approve(e);
  assert.match(out, /^B2 landed at /m);
  assert.match(out, /^P2 of card 2 not run on main: it exits 127, not 1: a probe exits 1 to show its fault, and any other failure says it could not run \(R\d+\); card 2 stays in checking until it passes$/m);
  assert.doesNotMatch(out, /still RED|back in Ready/);
  assert.equal(e.json(['show', '2']).column, 'checking');
  assert.ok(!e.events().some((x) => x.do === 'card.return'), 'the card is not sent back to work');
}));
