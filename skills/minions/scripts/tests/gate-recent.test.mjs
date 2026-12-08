import test from 'node:test';
import assert from 'node:assert/strict';
import { git, commitFile, withEnv } from './helpers.mjs';
import { Ctx } from '../lib/context.mjs';
import { parseArgs } from '../lib/args.mjs';
import { openLead } from '../lib/briefs.mjs';

const has = (file) => `node -e "process.exit(require('fs').existsSync('${file}')?0:1)"`;

function libCtx(e) {
  const ctx = new Ctx({ args: parseArgs([]), cwd: e.dir, env: e.env(), stdin: () => '', command: 'test' });
  ctx.root = e.dir;
  return ctx;
}
const wtOf = (out) => out.match(/^B\d+ open: .* · (.+)$/m)[1];

function open(e, card, { probe = null } = {}) {
  const no = e.ok(['add', `card ${card}`, '--c', '[run] green', '--area', `a${card}`, ...(probe ? ['--probe', probe] : []), '--words', 'w']).match(/^(\d+) /m)[1];
  return wtOf(e.ok(['dispatch', no]));
}

const add = (file) => (wt) => commitFile(wt, file, 'x\n', `add ${file}`);
const drop = (file) => (wt) => {
  git(wt, 'rm', '-q', file);
  git(wt, 'commit', '-q', '-m', `drop ${file}`);
};

function work(e, card, batch, change, opts) {
  const wt = open(e, card, opts);
  change(wt);
  e.ok(['report', batch, '--done', 'all'], { cwd: wt });
}

const runsOf = (e, pred) => e.events().filter((x) => x.do === 'run' && pred(x));
const tip = (e) => git(e.dir, 'rev-parse', 'main');
const GREEN1 = /^the standing probes \(after every landing\) at \S+ after 1 landing: green 1\/1$/m;
const RED_P1 = /^the standing probes \(after every landing\) at \S+ after 1 landing: RED P1 \(R\d+\)$/m;

test('an interval sweep runs the standing probes of the cards landed in the last probes.recent landings, and the release gate runs every standing probe', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', 'fast=node -e 0']);
  e.ok(['set', 'probes.when', '1', '--words', 'standing probes after each landing']);
  e.ok(['set', 'probes.recent', '1', '--words', 'the sweep looks back over the last landing']);
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
  e.ok(['set', 'wip', '9']);
  work(e, 1, 'B1', add('keep.txt'), { probe: has('keep.txt') });
  work(e, 2, 'B2', add('keep2.txt'), { probe: has('keep2.txt') });
  const [p1, p2] = e.events().filter((x) => x.do === 'probe.add').map((x) => x.id);
  assert.match(e.ok(['land', 'B1']), GREEN1);
  assert.match(e.ok(['land', 'B2']), GREEN1, 'the sweep after B2 runs card 2 only: card 1 landed before the last landing');
  const at = tip(e);
  assert.equal(runsOf(e, (r) => r.probe === p1 && r.commit === at).length, 0, 'P1 is not run at the tip by the sweep');
  assert.equal(runsOf(e, (r) => r.probe === p2 && r.where === 'target' && r.commit === at).length, 1);
  assert.match(e.ok(['probes']), /^standing probes: 1 run after every landing \(for the cards of the last 1 landing and any red\), 1 only before a release$/m);
  e.run(['gate']);
  assert.equal(runsOf(e, (r) => r.probe === p1 && r.where === 'target' && r.commit === at).length, 1, 'the release gate runs the probe the sweep left out');
}));

test('a probe red on the target within the recent landings stays in the sweep after its card has left them, and one green since is left out', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', 'fast=node -e 0']);
  e.ok(['set', 'probes.when', '1', '--words', 'standing probes after each landing']);
  e.ok(['set', 'probes.recent', '2', '--words', 'the sweep looks back over two landings']);
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
  e.ok(['set', 'wip', '9']);
  work(e, 1, 'B1', add('keep.txt'), { probe: has('keep.txt') });
  assert.match(e.ok(['land', 'B1']), GREEN1);
  work(e, 2, 'B2', (wt) => {
    add('keep2.txt')(wt);
    drop('keep.txt')(wt);
  }, { probe: has('keep2.txt') });
  const [p1, p2] = e.events().filter((x) => x.do === 'probe.add').map((x) => x.id);
  assert.match(e.ok(['land', 'B2']), RED_P1, 'card 1 landed within the last two landings, so its probe runs, and it is red');
  work(e, 3, 'B3', add('f3.txt'));
  assert.match(e.ok(['land', 'B3']), RED_P1, 'card 1 left the last two landings, but its probe was red within them');
  const t3 = tip(e);
  assert.equal(runsOf(e, (r) => r.probe === p1 && r.where === 'target' && r.commit === t3).length, 1);
  work(e, 4, 'B4', add('keep.txt'));
  assert.match(e.ok(['land', 'B4']), GREEN1, 'after B4 only the probe red within the last two landings runs, and it is green again');
  const t4 = tip(e);
  assert.equal(runsOf(e, (r) => r.probe === p2 && r.commit === t4).length, 0, 'card 2 left the window and its probe has been green since');
  assert.equal(runsOf(e, (r) => r.probe === p1 && r.where === 'target' && r.commit === t4).length, 1);
  e.run(['gate']);
  assert.equal(runsOf(e, (r) => r.probe === p2 && r.where === 'target' && r.commit === t4).length, 1, 'the release gate runs the probe the sweep left out');
}));

test('a probe added to a card that landed before the window runs at the sweep after the next landing, and is left out once a landing has come after that', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', 'fast=node -e 0']);
  e.ok(['set', 'probes.when', '1', '--words', 'standing probes after each landing']);
  e.ok(['set', 'probes.recent', '1', '--words', 'the sweep looks back over the last landing']);
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
  e.ok(['set', 'wip', '9']);
  const before = tip(e);
  work(e, 1, 'B1', add('keep.txt'));
  e.ok(['land', 'B1']);
  e.ok(['probe', '1', has('keep.txt'), '--at', before]);
  const p = e.events().filter((x) => x.do === 'probe.add').at(-1).id;
  work(e, 2, 'B2', add('keep2.txt'));
  e.ok(['land', 'B2']);
  assert.equal(runsOf(e, (r) => r.probe === p && r.where === 'target' && r.commit === tip(e)).length, 1, 'the sweep after B2 runs the probe added to card 1 after it landed');
  work(e, 3, 'B3', add('f3.txt'));
  e.ok(['land', 'B3']);
  assert.equal(runsOf(e, (r) => r.probe === p && r.commit === tip(e)).length, 0, 'the sweep after B3 leaves it out: two landings have come since it was added, and the sweep looks back over one');
}));

test('a lead about a card with a standing probe is shown how the probes run, with the bound; a lead about a card without one is not', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', 'fast=node -e 0']);
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
  work(e, 1, 'B1', add('keep.txt'), { probe: has('keep.txt') });
  e.ok(['land', 'B1']);
  work(e, 2, 'B2', add('f2.txt'));
  const ctx = libCtx(e);
  const card = (no) => [...ctx.board().cards.values()].find((c) => c.no === no);
  const probed = openLead(ctx, 'wait', null, { key: 'probed', cards: [card(1).id] });
  const plain = openLead(ctx, 'wait', null, { key: 'plain', cards: [card(2).id] });
  assert.match(e.ok(['brief', `L${probed.no}`]), /^standing probes: every 5 landings for the cards of the last 50 landings and any red; the release runs all$/m);
  assert.doesNotMatch(e.ok(['brief', `L${plain.no}`]), /^standing probes:/m);
}));

test('probes.recent is 50 landings unless the owner sets it, config shows it, and it is one or more', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', 'fast=node -e 0']);
  assert.equal(e.json(['config'])['probes.recent'], 50);
  assert.match(e.ok(['config']), /^probes\.recent = 50$/m);
  const refused = e.run(['set', 'probes.recent', '0', '--words', 'w']);
  assert.notEqual(refused.code, 0);
  assert.match(refused.all, /probes\.recent is 1 or more/);
  e.ok(['set', 'probes.recent', '7', '--words', 'w']);
  assert.match(e.ok(['config']), /^probes\.recent = 7$/m);
}));

test('a probe of a requirement delivered from its cards is listed as standing, as the release gate runs it', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', 'fast=node -e 0']);
  e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--c', '[see] an invoice shows the tax', '--words', 'agreed']);
  e.ok(['add', 'the tax line', '--from', '1', '--c', '[see] ok', '--words', 'w']);
  e.ok(['done', '2', '--note', 'built']);
  e.ok(['see', '2', '--note', 'looked', '--by', 'tester']);
  e.ok(['cut', '1', '--finished', '--note', 'the line is all of it']);
  e.ok(['see', '1', '--note', 'an invoice shows 23%', '--by', 'tester']);
  assert.equal(e.json(['show', '1']).column, 'delivered');
  e.ok(['probe', '1', has('missing.txt')]);
  assert.match(e.ok(['probes']), /^P1 card 1 · standing · /m);
  assert.equal(e.json(['probes']).probes[0].standing, true);
}));
