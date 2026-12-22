import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, script, commitFile } from './helpers.mjs';
import { Ctx } from '../lib/context.mjs';
import { parseArgs } from '../lib/args.mjs';
import { NEXT } from '../lib/store.mjs';

const wtOf = (out) => out.match(/^B\d+ open: .* · (.+)$/m)[1];

function finish(e, ...cards) {
  for (const n of cards) {
    e.ok(['done', String(n), '--note', 'n']);
    e.ok(['see', String(n), '--note', 'looked'], { env: { MINIONS_BY: 'other' } });
  }
}

function branch(e) {
  e.ok(['tag', 'release:2.2.0', '--title', 'R', '--words', 'w']);
  e.ok(['tag', 'feature:x', '--parent', 'release:2.2.0', '--words', 'w']);
  e.ok(['tag', 'ecom-template:1.0.0', '--parent', 'feature:x', '--words', 'w']);
}

// A card can still stand under a closed branch (an older record, a tag moved under a closed release), and the command refuses to file one there, so the card is written to the record here.
function filedOnRecord(e, title, tag, area) {
  const ctx = new Ctx({ args: parseArgs([]), cwd: e.dir, env: e.env(), stdin: () => '', command: 'test' });
  ctx.root = e.dir;
  ctx.append([{ do: 'card.add', no: NEXT, title, criteria: [{ text: 'works', by: 'see' }], class: 'standard', kind: 'task', area, tags: [tag] }]);
}

function briefs(e, card) {
  const wt = wtOf(e.ok(['dispatch', String(card)]));
  const batch = e.json(['show', String(card)]).batch;
  const worker = e.ok(['brief', batch]);
  commitFile(wt, `c${card}.txt`, 'c\n', `${card}: c`);
  e.ok(['report', batch, '--done', 'all'], { cwd: wt });
  e.ok(['review', batch]);
  const review = e.events().filter((x) => x.do === 'review.open').at(-1);
  return { worker, reviewer: e.ok(['brief', `V${review.no}`]) };
}

test('closing a branch lists its rules; they reach no brief afterwards, and one moved to an area still does', withEnv({}, (e) => {
  const chk = script(e, 'check.mjs', 'process.exit(0)\n');
  e.ok(['init', 'the goal of the board', '--words', 'go', '--check', `fast=${chk}`]);
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
  e.ok(['add', 'first page', '--c', '[see] works', '--tag', 'ecom-template:1.0.0', '--area', 'shop', '--words', 'w']);
  branch(e);
  e.ok(['decide', 'the release keeps its old api', '--scope', 'tag:release:2.2.0', '--words', 'his word']);
  e.ok(['decide', 'ecom pages stay light', '--scope', 'tag:ecom-template:1.0.0', '--scope', 'worker', '--words', 'his word']);
  e.ok(['decide', 'nothing about payments', '--scope', 'lead', '--until', 'tag:release:2.2.0', '--words', 'until the release']);
  e.ok(['decide', 'every card is small', '--scope', 'all', '--words', 'his word']);
  finish(e, 1);

  const closed = e.ok(['tag', 'release:2.2.0', '--close', '--words', 'it shipped']).split('\n');
  assert.equal(closed[0], 'tag release:2.2.0 closed');
  assert.equal(closed[1], '3 rules end with it and no longer reach any brief; one that should last moves to an area:');
  assert.match(closed[2], /^ {2}D1 \(owner: "his word"\) \[tag release:2\.2\.0\]: the release keeps its old api$/);
  assert.match(closed[3], /decide "the release keeps its old api" --scope area:<area> --replaces D1 --words "<the owner's exact words>"/);
  assert.match(closed[4], /^ {2}D2 \(owner: "his word"\) \[tag release:2\.2\.0 › feature:x › ecom-template:1\.0\.0\]: ecom pages stay light$/);
  assert.match(closed[5], /decide "ecom pages stay light" --scope area:<area> --scope worker --replaces D2 /);
  assert.match(closed[6], /^ {2}D3 \(owner: "until the release"\).*nothing about payments$/);
  assert.doesNotMatch(closed.join('\n'), /every card is small/);
  assert.deepEqual(e.json(['list', 'decisions']).decisions.filter((d) => d.inForce).map((d) => d.label), ['D4']);

  assert.match(e.ok(['decide', 'ecom pages stay light', '--scope', 'area:shop', '--scope', 'worker', '--replaces', 'D2', '--words', 'his word']), /^D5 recorded/m);
  const filed = e.run(['add', 'second page', '--c', 'works', '--tag', 'ecom-template:1.0.0', '--area', 'shop', '--words', 'w']);
  assert.equal(filed.code, 1, filed.all);
  assert.match(filed.err, /the tag ecom-template:1\.0\.0 stands under release:2\.2\.0, which is closed: a card cannot be filed under it/);
  filedOnRecord(e, 'second page', 'ecom-template:1.0.0', 'shop');
  e.ok(['accept', '2', '--words', 'w']);
  assert.deepEqual(e.json(['show', '2']).tags, ['ecom-template:1.0.0']);
  const got = briefs(e, 2);
  for (const [role, brief] of Object.entries(got)) {
    assert.doesNotMatch(brief, /the release keeps its old api|nothing about payments|D2 /, `${role} brief carries no rule of the closed branch`);
    assert.match(brief, /every card is small/, `${role} brief still carries the rule for every card`);
  }
  assert.match(got.worker, /^- D5 \(owner: "his word"\) \[area shop\]: ecom pages stay light$/m);

  e.ok(['tag', 'release:2.2.0', '--reopen', '--words', 'one more fix']);
  assert.deepEqual(e.json(['list', 'decisions']).decisions.filter((d) => d.inForce).map((d) => d.label), ['D1', 'D3', 'D4', 'D5']);
}));
