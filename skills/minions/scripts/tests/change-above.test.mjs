import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, commitFile, codeOf, probeScript, skillPart } from './helpers.mjs';

const PLAIN = 'Invoices would show a wrong total, so a customer pays too much.';
const wtOf = (out) => out.match(/^B\d+ open: .* · (.+)$/m)[1];

function inbox(e, label, data) {
  const dir = path.join(e.dir, '.minions', 'local', 'inbox');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${label}.json`), JSON.stringify(data));
}

// requirement 1 on feature:x holds requirement 2, which holds card 3 (in work in B2, with a [run] check and a probe),
// card 4 (landed in B1) and card 5 (not started); rule D1 hangs on feature:x
function tree(e) {
  e.ok(['init', 'the goal', '--check', 'fast=node -e 0', '--words', 'go']);
  e.ok(['tag', 'feature:x', '--parent', 'release:1.0.0', '--words', 'x in 1.0.0']);
  e.ok(['set', 'engine.tags', 'feature:x', '--words', 'on']);
  e.ok(['add', 'invoices are right', '--kind', 'requirement', '--tag', 'feature:x', '--plain', 'Every invoice adds up.', '--words', 'agreed']);
  e.ok(['add', 'the total adds the lines', '--kind', 'requirement', '--from', '1', '--plain', 'The total is the sum of the lines.', '--c', '[owner] for every invoice, its total is the sum of its lines', '--words', 'agreed']);
  const fail = probeScript(e, 'fail.mjs', 'process.exit(1)\n');
  e.older(['add', 'invoice totals', '--from', '2', '--c', '[run] the total tests pass', '--c', '[see] a total adds up', '--area', 'a', '--probe', fail, '--words', 'w']);
  e.older(['add', 'credit note totals', '--from', '2', '--c', '[see] a credit note lowers the total', '--area', 'b', '--words', 'w']);
  e.older(['add', 'totals on the receipt', '--from', '2', '--c', '[see] shown', '--area', 'c', '--words', 'w']);
  e.ok(['decide', 'round the total once per invoice', '--scope', 'worker', '--scope', 'tag:feature:x', '--words', 'his word']);
  const landed = wtOf(e.ok(['dispatch', '4']));
  commitFile(landed, 'card-4.txt', 'x\n', '4: work');
  e.ok(['report', 'B1', '--done', 'all', '--note', 'card-4.txt'], { cwd: landed });
  return wtOf(e.ok(['dispatch', '3']));
}

test('a change to an agreed requirement, a pruning or a rule with anything under it is a proposal that lists the requirements, cards in work and checks it touches, with one line of counts', withEnv({}, (e) => {
  tree(e);
  const edit = e.ok(['edit', '1', '--plain', 'Every invoice and credit note adds up.']);
  assert.match(edit, /^C1 proposed: the plain line of requirement 1 \(invoices are right\)\. Nothing of it holds until it is applied: the earlier text holds meanwhile$/m);
  assert.match(edit, /^requirements under it: 2 \(agreed\)$/m);
  assert.match(edit, /^cards in work under it: 3 \(B2\)$/m);
  assert.match(edit, /^checks of those cards: card 3: \[run\] the total tests pass · P1 of card 3$/m);
  assert.match(edit, /^C1 touches 1 requirement, 1 card in work and 2 checks; 2 other cards hang under it$/m);
  assert.deepEqual(e.json(['show', 'C1']).touches.counts, { requirements: 1, inWork: 1, checks: 2, other: 2 });

  const prune = e.ok(['prune', '--branch', '2', 'credit notes', '--why', 'none are sold yet']);
  assert.match(prune, /^X1 proposed: requirement 2 \(the total adds the lines\) is out, and everything under it: credit notes · why: none are sold yet$/m);
  assert.match(prune, /^it prunes nothing until the owner's words put it in force: .*prune X1 --words "…"; or drop it: .*prune drop X1 --why "…" --words "…"$/m);

  const rule = e.ok(['decide', 'round the total once per line', '--scope', 'worker', '--scope', 'tag:feature:x', '--replaces', 'D1']);
  assert.match(rule, /^C2 proposed: replace D1 with "round the total once per line"\. Nothing of it holds/m);
  assert.match(rule, /^requirements under it: 1 \(agreed\) · 2 \(agreed\)$/m);
  assert.match(rule, /^C2 touches 2 requirements, 1 card in work and 2 checks; 2 other cards hang under it$/m);
  assert.match(e.ok(['overturn', 'D1']), /^C3 proposed: overturn D1\. Nothing of it holds/m);
  assert.match(e.ok(['narrow', 'D1', '--scope', 'worker', '--scope', 'tag:feature:x', '--scope', 'area:a']), /^C4 proposed: narrow D1 so that it reaches only /m);
  assert.deepEqual(e.json(['list', 'changes']).changes.map((c) => [c.label, c.what, c.state]), [['C1', 'edit', 'proposed'], ['C2', 'rule', 'proposed'], ['C3', 'rule', 'proposed'], ['C4', 'rule', 'proposed']]);

  e.ok(['decide', 'name the files by the card', '--scope', 'worker', '--scope', 'card:5', '--words', 'his word']);
  const loose = e.ok(['decide', 'name the files by the card and the day', '--scope', 'worker', '--scope', 'card:5', '--replaces', 'D2']);
  assert.match(loose, /^C5 proposed: replace D2 with "name the files by the card and the day"\. Nothing of it holds/m, 'nothing hangs under card 5, and a rule still changes only with his words');
  assert.match(loose, /^next: it is the owner's: one question to him with what it touches/m);

  const own = e.ok(['edit', '2', '--plain', 'The total is the sum of the lines, rounded once.', '--words', 'raz zaokrąglamy']);
  assert.match(own, /^2 edited: plain · /m, 'the owner\'s words make the change at once');
  assert.match(own, /^the change touches 0 requirements, 1 card in work and 2 checks; 2 other cards hang under it$/m);
}));

test('until the owner answers, the earlier text holds; the session applies alone only a change that alters nothing he gets, and his yes or no settles the rest', withEnv({}, (e) => {
  const wt = tree(e);
  e.ok(['edit', '1', '--plain', 'Every invoice and credit note adds up.']);
  e.ok(['prune', '--branch', '2', 'credit notes', '--why', 'none are sold yet']);
  e.ok(['decide', 'round the total once per line', '--scope', 'worker', '--scope', 'tag:feature:x', '--replaces', 'D1']);
  e.ok(['narrow', 'D1', '--scope', 'worker', '--scope', 'tag:feature:x', '--scope', 'area:a']);

  assert.match(e.ok(['show', '1']), /^for the owner: Every invoice adds up\.$/m);
  assert.doesNotMatch(e.ok(['show', '2']), /stale|pruned/);
  assert.deepEqual(e.json(['list', 'prunings']).prunings.map((p) => [p.label, p.proposed, p.inForce]), [['X1', true, false]]);
  assert.deepEqual(e.json(['list', 'decisions']).decisions.map((d) => d.label), ['D1']);
  let brief = e.ok(['brief', 'B2'], { cwd: wt });
  assert.match(brief, /round the total once per invoice/);
  assert.doesNotMatch(brief, /once per line/);
  const next = e.ok(['next']);
  for (const c of ['C1', 'C2']) assert.match(next, new RegExp(`^\\d+\\. ${c} waits: `, 'm'));
  assert.match(next, /^\d+\. X1 waits: proposed prune of credit notes/m);

  const worker = e.run(['change', 'apply', 'C1'], { cwd: wt });
  assert.equal(worker.code, 1, worker.all);
  assert.match(worker.err, /proposes changes and never applies one/);
  const bare = e.run(['change', 'apply', 'C1']);
  assert.notEqual(bare.code, 0, bare.all);
  assert.match(bare.err, /C1 is the owner's: it changes the text of an agreed requirement, which alters what he gets/);
  const pruning = e.run(['prune', 'X1']);
  assert.equal(pruning.code, 1, pruning.all);
  assert.match(pruning.err, /putting X1 in force is the owner's: it needs his exact words/);

  assert.match(e.ok(['change', 'apply', 'C3', '--note', 'only area a rounds totals']), /^C3 applied, as altering nothing the owner gets: nothing under it turns stale$/m);
  assert.deepEqual(e.json(['list', 'decisions']).decisions.map((d) => d.label), ['D1']);
  const replacing = e.run(['change', 'apply', 'C2', '--note', 'the same rounding in clearer words']);
  assert.equal(replacing.code, 1, replacing.all);
  assert.match(replacing.err, /C2 is the owner's: it changes a rule only his words change/);
  assert.match(e.ok(['change', 'apply', 'C2', '--words', 'tak, raz na linię']), /^C2 applied$/m);
  assert.deepEqual(e.json(['list', 'decisions']).decisions.map((d) => d.label), ['D2']);
  brief = e.ok(['brief', 'B2'], { cwd: wt });
  assert.match(brief, /round the total once per line/);

  assert.match(e.ok(['prune', 'drop', 'X1', '--why', 'the shop sells credit notes after all', '--words', 'tak, sklep sprzedaje']), /^X1 dropped: nothing is pruned by it, and the lines quoted onto it hold nothing now$/m);
  assert.deepEqual(e.json(['list', 'prunings']).prunings, []);
  assert.match(e.ok(['show', 'X1']), /^dropped by .* on .*: the shop sells credit notes after all$/m);
  assert.match(e.run(['prune', 'drop', 'X1', '--why', 'again']).err, /X1 is dropped already/);

  assert.match(e.run(['change', 'apply', 'C1', '--words', 'tak']).err, /C1 cannot be applied while its account leaves 2 candidates unanswered: requirement 2, D2/);
  e.ok(['change', 'account', 'C1', '2', 'D2', '--as', 'untouched', '--why', 'the total of a credit note adds its lines the same way']);
  assert.match(e.ok(['change', 'apply', 'C1', '--words', 'tak']), /^C1 applied$/m);
  assert.match(e.ok(['show', '1']), /^for the owner: Every invoice and credit note adds up\.$/m);
  assert.deepEqual(e.json(['list', 'changes']).changes, []);

  e.ok(['edit', '1', '--title', 'invoices add up']);
  e.ok(['edit', '1', '--plain', 'All documents add up.', '--words', 'wszystko']);
  const late = e.run(['change', 'apply', 'C4', '--words', 'tak']);
  assert.equal(late.code, 1, late.all);
  assert.match(late.err, /requirement 1 changed since C4 was proposed: applied now, it would undo that change without a word/);
}));

test('a requirement agreed under an earlier text above it is stale and suspended: no card is built toward it and no reviewer enforces it until it is agreed again, rewritten or pruned', withEnv({}, (e) => {
  const wt = tree(e);
  const applied = e.ok(['edit', '1', '--plain', 'Every invoice and credit note adds up.', '--words', 'tak']);
  assert.match(applied, /^stale now, agreed under the earlier text of requirement 1: 2; each is suspended \(no card is built toward it, no reviewer enforces it\) until it is agreed again \(minions accept 2 --words "…"\), rewritten or pruned$/m);
  const show = e.ok(['show', '2']);
  assert.match(show, /^requirement: stale · /m);
  assert.match(show, /^stale: agreed under the earlier text of requirement 1; suspended: no card is built toward it and no reviewer enforces it until it is agreed again \(minions accept 2 --words "…"\), rewritten or pruned$/m);
  assert.match(e.ok(['requirements']), /^ {6}2 · the total adds the lines · requirement, stale$/m);
  assert.match(e.ok(['next']), /requirement 2 is stale, agreed under the earlier text of requirement 1: suspended until it is agreed again, rewritten or pruned +→ minions show 2/);

  assert.match(e.ok(['show', '5']), /^blocked by: requirement 2, stale: suspended until it is agreed again, rewritten or pruned$/m);
  const d = e.run(['dispatch', '5']);
  assert.equal(d.code, 1, d.all);
  assert.match(d.err, /card 5 is blocked by requirement 2, stale/);
  assert.match(e.ok(['brief', 'B2'], { cwd: wt }), /^ {3}came from the requirement 2 · the total adds the lines · stale: suspended until it is agreed again, rewritten or pruned: do not build toward it; your card's own criteria are what you deliver$/m);

  const review = e.ok(['review', '--debt']);
  const label = review.match(/^(V\d+) open/m)[1];
  const brief = e.ok(['brief', label]);
  assert.match(brief, /^## Suspended, not yours to enforce\n- requirement 2 · the total adds the lines: stale, agreed under the earlier text of requirement 1\. Suspended until it is agreed again, rewritten or pruned: no finding names it as what it breaks, and nothing goes back because of it\.$/m);
  const fail = probeScript(e, 'red.mjs', 'process.exit(1)\n');
  inbox(e, label, { covered: 'all', findings: [{ plain: PLAIN, title: 'a credit note does not lower the total', why: 'a refund', blocks: false, about: 4, kind: 'defect', probe: fail, breaks: { requirement: 2, quote: 'its total is the sum of its lines' } }] });
  const verdict = e.run(['verdict', label, '--code', codeOf(review)]);
  assert.equal(verdict.code, 1, verdict.all);
  assert.match(verdict.err, /requirement 2 is stale: it is suspended until it is agreed again, rewritten or pruned, and nothing breaks it meanwhile/);

  assert.match(e.ok(['accept', '2', '--words', 'nadal tak']), /^agreed again 2: /m);
  assert.match(e.ok(['show', '2']), /^requirement: agreed · /m);
  assert.doesNotMatch(e.ok(['show', '5']), /blocked by/);

  e.ok(['edit', '1', '--plain', 'Every document adds up.', '--words', 'każdy dokument']);
  assert.match(e.ok(['show', '2']), /^requirement: stale · /m, 'the owner\'s own change above makes it stale again');
  e.ok(['edit', '2', '--plain', 'The total of every document is the sum of its lines.', '--words', 'przepisane']);
  assert.match(e.ok(['show', '2']), /^requirement: agreed · /m, 'rewritten by the owner');

  e.ok(['edit', '1', '--plain', 'Every invoice adds up again.', '--words', 'wracamy']);
  assert.match(e.ok(['show', '2']), /^requirement: stale · /m);
  e.ok(['prune', '--branch', '2', 'the whole of it', '--why', 'the totals come from the shop now', '--words', 'tniemy']);
  assert.match(e.ok(['show', '2']), /^requirement: pruned by X1 · /m, 'pruned');

  e.ok(['add', 'a requirement for refunds', '--kind', 'requirement', '--from', '1', '--words', 'agreed']);
  e.ok(['edit', '1', '--title', 'invoices are right, every time']);
  assert.match(e.run(['change', 'apply', 'C1', '--note', 'a wording fix of the same promise']).all, /C1 is the owner's: it changes the text of an agreed requirement, which alters what he gets; nothing is recorded/, 'no change to a requirement passes as altering nothing he gets');
  e.ok(['change', 'account', 'C1', '2', '6', 'D1', '--as', 'untouched', '--why', 'a wording fix of the same promise']);
  e.ok(['change', 'apply', 'C1', '--words', 'tak']);
  assert.match(e.ok(['show', '6']), /^requirement: agreed · /m, 'a candidate his account answers untouched does not turn stale');
}));

test('a change above that only his words apply is on For you under its name C<n>, which he answers with yes, drop or later; a change the session may apply alone is not on it, and putting it off takes it away until it comes back', withEnv({}, (e) => {
  tree(e);
  e.ok(['prune', '--branch', '2', 'credit notes', '--why', 'none are sold yet', '--words', 'nie sprzedajemy']);
  e.ok(['prune', 'lift', 'X1', '--why', 'the shop sells credit notes after all']);
  e.ok(['edit', '1', '--plain', 'Every invoice and credit note adds up.']);
  const waiting = () => e.json(['owner']).waiting;

  const c1 = waiting().find((x) => x.name === 'C1');
  assert.equal(c1.kind, 'change');
  assert.deepEqual(c1.say.map((s) => s.said), ['C1: yes', 'C1: drop', 'C1: later']);
  assert.match(c1.line, /^C1 · change above: lift X1, so that "credit notes" is no longer out of requirement 2 \(the total adds the lines\) · touches 1 requirement, 1 card in work and 2 checks; 2 other cards hang under it$/);
  assert.deepEqual(c1.touches, ['requirements under it: 2 (pruned)', 'cards in work under it: 3 (B2)', 'checks of those cards: card 3: [run] the total tests pass · P1 of card 3']);
  assert.equal(waiting().find((x) => x.name === 'C2'), undefined, 'the session may apply it alone, so it is not his to answer');

  const owner = e.ok(['owner']);
  assert.match(owner, /^\d\. C1 {3}→ minions change apply C1 --words "…"\n {3}A proposal to bring back what you left out of a requirement you agreed: The total is the sum of the lines\.\n {3}What comes back: credit notes\.\n {3}It reaches 1 requirement and 1 piece of work in progress\.\n {3}If you say "yes", it is applied, and what it touches changes now\.$/m);
  assert.doesNotMatch(c1.told.join(' '), /\b[BCDPQVX]\d+\b|\b(?:card|requirement) \d/, 'the sentences name no label or number');
  assert.match(owner, /^ {3}or drop it: minions change drop C1 --words "…"\n {3}he answers an agent with: C1: yes · C1: drop · C1: later$/m);

  e.ok(['later', 'C1', '--words', 'później']);
  assert.equal(waiting().find((x) => x.name === 'C1'), undefined, 'put off: it leaves the list until then');
  assert.deepEqual(e.json(['owner']).later.map((x) => x.label), ['C1']);
  e.ok(['later', 'C1', '--back', '--words', 'wracam']);
  assert.ok(waiting().find((x) => x.name === 'C1'), 'brought back: it is on the list again');

  e.ok(['change', 'apply', 'C1', '--words', 'tak']);
  assert.equal(waiting().find((x) => x.name === 'C1'), undefined, 'his yes applies it, and it leaves the list');
  assert.equal(waiting().find((x) => x.name === 'C2'), undefined, 'still the session\'s to apply');
  const answers = skillPart('Recording his answers');
  assert.match(answers, /Every command in the right column runs with `--words "<his whole message>"`/);
  assert.match(answers, /^\| `C1: yes` · `C1: drop` · `C1: later` \(a change above\) \| `change apply C1` · `change drop C1` · `later C1` \|$/m);
}));
