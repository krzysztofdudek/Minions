import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, script, commitFile } from './helpers.mjs';
import { Ctx } from '../lib/context.mjs';
import { parseArgs } from '../lib/args.mjs';
import { openLead } from '../lib/briefs.mjs';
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

function libCtx(e) {
  const ctx = new Ctx({ args: parseArgs([]), cwd: e.dir, env: e.env(), stdin: () => '', command: 'test' });
  ctx.root = e.dir;
  return ctx;
}

function briefs(e, card) {
  const wt = wtOf(e.ok(['dispatch', String(card)]));
  const batch = e.json(['show', String(card)]).batch;
  const worker = e.ok(['brief', batch]);
  const lead = openLead(libCtx(e), 'escalated', e.events().filter((x) => x.do === 'batch.open').at(-1).id);
  const leadBrief = e.ok(['brief', `L${lead.no}`]);
  commitFile(wt, `c${card}.txt`, 'c\n', `${card}: c`);
  e.ok(['report', batch, '--done', 'all'], { cwd: wt });
  e.ok(['review', batch]);
  const review = e.events().filter((x) => x.do === 'review.open').at(-1);
  return { worker, reviewer: e.ok(['brief', `V${review.no}`]), lead: leadBrief };
}

test('show, the progress line, tag:<t> as a card list, gate --tag and --park of a release take the cards of its child tags, each card once', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'the feature', '--c', '[see] ok', '--tag', 'release:2.2.0', '--tag', 'feature:x', '--words', 'w']);
  e.ok(['add', 'the template', '--c', '[see] ok', '--tag', 'feature:x', '--tag', 'ecom-template:1.0.0', '--words', 'w']);
  e.ok(['add', 'beside it', '--c', '[see] ok', '--tag', 'feature:y', '--words', 'w']);
  branch(e);

  const rel = e.json(['show', 'tag:release:2.2.0']);
  assert.deepEqual([rel.done, rel.total, rel.cards], [0, 2, [1, 2]]);
  assert.match(e.ok(['next']), /^tags: release:2\.2\.0 0\/2$/m);
  assert.deepEqual(e.json(['list', 'cards', '--tag', 'release:2.2.0']).cards.map((c) => c.no), [1, 2]);
  assert.match(e.run(['gate', '--tag', 'release:2.2.0']).out, /^open: 1 ready · 2 ready$/m);

  assert.match(e.ok(['tag', 'release:2.2.0', '--park', '--words', 'not now']), /^tag release:2\.2\.0 parked: 2 cards put away$/m);
  assert.deepEqual([1, 2, 3].map((n) => e.json(['show', String(n)]).column), ['parked', 'parked', 'ready']);
  e.ok(['tag', 'release:2.2.0', '--unpark', '--words', 'back']);

  const opened = e.ok(['dispatch', 'tag:release:2.2.0', '--here']);
  assert.match(opened, /cards 1 2\b/);
  assert.deepEqual([1, 2, 3].map((n) => e.json(['show', String(n)]).column), ['doing', 'doing', 'ready']);

  const missing = e.run(['dispatch', 'tag:feature:z', '--here']);
  assert.equal(missing.code, 1);
  assert.match(missing.err, /no card carries the tag feature:z or a tag under it/);
}));

test('closing a release with an open card two levels down is refused and names the card and its tag; once it is done the release closes', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'the release note', '--c', '[see] ok', '--tag', 'release:2.2.0', '--words', 'w']);
  e.ok(['add', 'a page of the template', '--c', '[see] ok', '--tag', 'ecom-template:1.0.0', '--words', 'w']);
  e.ok(['add', 'dropped on the way', '--c', '[see] ok', '--tag', 'feature:x', '--words', 'w']);
  branch(e);
  e.ok(['drop', '3', '--why', 'not needed', '--words', 'no']);
  finish(e, 1);

  const before = e.events().length;
  const r = e.run(['tag', 'release:2.2.0', '--close', '--words', 'it shipped']);
  assert.equal(r.code, 1, r.all);
  assert.match(r.err, /tag release:2\.2\.0 is not closed: 1 card under it is not finished/);
  assert.match(r.err, /^ {2}2 · a page of the template {3}\[ecom-template:1\.0\.0\] \(ready\)$/m);
  assert.doesNotMatch(r.err, /the release note|dropped on the way/);
  assert.match(r.err, /nothing is recorded/);
  assert.equal(e.events().length, before);
  assert.equal(e.json(['show', 'tag:release:2.2.0']).state, 'open');

  finish(e, 2);
  assert.match(e.ok(['tag', 'release:2.2.0', '--close', '--words', 'it shipped']), /^tag release:2\.2\.0 closed$/m);
  assert.equal(e.json(['show', 'tag:release:2.2.0']).state, 'closed');
}));

test('closing a branch lists its rules; they reach no brief afterwards, and one moved to an area still does', withEnv({}, (e) => {
  const chk = script(e, 'check.mjs', 'process.exit(0)\n');
  e.ok(['init', 'the goal of the board', '--words', 'go', '--check', `fast=${chk}`]);
  e.ok(['set', 'land.auto', 'false', '--words', 'w']);
  e.ok(['add', 'first page', '--c', '[see] works', '--tag', 'ecom-template:1.0.0', '--area', 'shop', '--words', 'w']);
  branch(e);
  e.ok(['decide', 'the release keeps its old api', '--scope', 'tag:release:2.2.0']);
  e.ok(['decide', 'ecom pages stay light', '--scope', 'tag:ecom-template:1.0.0', '--scope', 'worker']);
  e.ok(['decide', 'nothing about payments', '--scope', 'lead', '--until', 'tag:release:2.2.0', '--words', 'until the release']);
  e.ok(['decide', 'every card is small', '--scope', 'all']);
  finish(e, 1);

  const closed = e.ok(['tag', 'release:2.2.0', '--close', '--words', 'it shipped']).split('\n');
  assert.equal(closed[0], 'tag release:2.2.0 closed');
  assert.equal(closed[1], '3 rules end with it and no longer reach any brief; one that should last moves to an area:');
  assert.match(closed[2], /^ {2}D1 \(lead\) \[tag release:2\.2\.0\]: the release keeps its old api$/);
  assert.match(closed[3], /decide "the release keeps its old api" --scope area:<area> --replaces D1 --words "<the owner's exact words>"/);
  assert.match(closed[4], /^ {2}D2 \(lead\) \[tag release:2\.2\.0 › feature:x › ecom-template:1\.0\.0\]: ecom pages stay light$/);
  assert.match(closed[5], /decide "ecom pages stay light" --scope area:<area> --scope worker --replaces D2 /);
  assert.match(closed[6], /^ {2}D3 \(owner: "until the release"\).*nothing about payments$/);
  assert.doesNotMatch(closed.join('\n'), /every card is small/);
  assert.deepEqual(e.json(['list', 'decisions']).decisions.filter((d) => d.inForce).map((d) => d.label), ['D4']);

  assert.match(e.ok(['decide', 'ecom pages stay light', '--scope', 'area:shop', '--scope', 'worker', '--replaces', 'D2']), /^D5 recorded/m);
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
  assert.match(got.worker, /^- D5 \(lead\) \[area shop\]: ecom pages stay light$/m);

  e.ok(['tag', 'release:2.2.0', '--reopen', '--words', 'one more fix']);
  assert.deepEqual(e.json(['list', 'decisions']).decisions.filter((d) => d.inForce).map((d) => d.label), ['D1', 'D3', 'D4', 'D5']);
}));

test('a rule that lasts until a tag in a closed branch is refused and names the closed tag; nothing is recorded', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'the page', '--c', '[see] ok', '--tag', 'feature:x', '--words', 'w']);
  branch(e);
  finish(e, 1);
  e.ok(['tag', 'release:2.2.0', '--close', '--words', 'it shipped']);

  const r = e.run(['decide', 'nothing about payments', '--scope', 'all', '--until', 'tag:feature:x', '--words', 'until the feature ships']);
  assert.equal(r.code, 1, r.all);
  assert.match(r.err, /the tag feature:x stands under release:2\.2\.0, which is closed/);
  assert.equal(e.json(['list', 'decisions']).decisions.length, 0);
}));

test('a titled tag under a closed release reads as closed, and its progress line and owner tick go with the release', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'the feature page', '--c', '[see] ok', '--tag', 'feature:x', '--words', 'w']);
  e.ok(['tag', 'release:2.2.0', '--title', 'R', '--words', 'w']);
  e.ok(['tag', 'feature:x', '--parent', 'release:2.2.0', '--title', 'Feature X', '--c', '[owner] ships', '--words', 'w']);
  finish(e, 1);
  assert.match(e.ok(['next']), /^tags: .*feature:x 1\/1/m);
  assert.match(e.ok(['next']), /^\d+\. the tag feature:x waits for the owner's tick on "ships"/m);

  e.ok(['tag', 'release:2.2.0', '--close', '--words', 'it shipped']);
  const next = e.ok(['next']);
  assert.doesNotMatch(next, /^tags:/m);
  assert.doesNotMatch(next, /waits for the owner's tick/);
  assert.match(e.ok(['list', 'tags']), /^ {4}└ feature:x \(Feature X\) · closed\b/m);
  assert.match(e.ok(['show', 'tag:release:2.2.0']), /^ {2}feature:x \(Feature X\) 1\/1 · closed$/m);
  assert.equal(e.json(['list', 'tags']).tags.find((t) => t.tag === 'feature:x').state, 'closed');
  assert.match(e.ok(['tag']), /^feature:x \(Feature X\) 1\/1 · closed$/m);
  assert.equal(e.json(['show', 'tag:feature:x']).state, 'closed');
  const hook = e.run(['hook', 'session-start', '--platform', 'claude'], { input: JSON.stringify({ cwd: e.dir }), cwd: e.base });
  assert.equal(hook.code, 0, hook.all);
  assert.doesNotMatch(JSON.parse(hook.out).hookSpecificOutput.additionalContext, /^Tags: /m);
}));
