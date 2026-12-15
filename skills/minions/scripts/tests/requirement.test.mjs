import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv, probeScript, commitFile, beforeTracing } from './helpers.mjs';
import { Ctx } from '../lib/context.mjs';
import { parseArgs } from '../lib/args.mjs';
import { Holders } from '../lib/holders.mjs';

const PLAIN = 'Invoices would show the tax, so a customer sees what he pays.';

function libCtx(e) {
  const ctx = new Ctx({ args: parseArgs([]), cwd: e.dir, env: e.env(), stdin: () => '', command: 'test' });
  ctx.root = e.dir;
  return ctx;
}

test('a requirement moves through ideas, considering and agreed; only the owner\'s words or the session in a branch set to decide agree it, never a rule or the open intake', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--intake', 'open', '--words', 'go']);
  assert.match(e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--plain', PLAIN]), /^1 ideas \(waits for the owner/m);
  e.ok(['consider', '1']);
  assert.equal(e.json(['show', '1']).column, 'considering');
  assert.match(e.ok(['accept', '1', '--words', 'agreed with the client']), /^accepted 1: agreed/m);
  assert.equal(e.json(['show', '1']).column, 'agreed');
  assert.match(e.ok(['show', '1']), /^requirement: agreed · nothing cut from it yet · cutting not finished · no \[run\] or \[see\] criterion of its own: only the owner's tick delivers it$/m);
  e.ok(['decide', 'agreed requirements come in', '--scope', 'lead', '--accepts', 'kind:requirement', '--words', 'let them in']);
  assert.match(e.ok(['add', 'credit notes show the tax', '--kind', 'requirement', '--plain', PLAIN]), /^2 ideas \(waits for the owner/m, 'no rule agrees a requirement for an agent');
  e.ok(['add', 'invoices show the tax on each line', '--kind', 'requirement', '--from', '1', '--c', '[see] each line shows its tax', '--words', 'agreed']);
  assert.match(e.ok(['add', 'a task', '--from', '3', '--plain', PLAIN, '--c', '[see] it works']), /^4 ready \(open intake\)/m);
  e.ok(['branch', '1', 'decide', '--words', 'here the session decides']);
  e.ok(['add', 'the tax per line', '--kind', 'requirement', '--from', '1', '--plain', PLAIN]);
  assert.match(e.ok(['accept', '5']), /^accepted 5: agreed/m, 'the session agrees in a branch set to decide');
}));

test('dispatch and land --here refuse a requirement, the moves and the engine\'s plan never hold it, and done refuses it', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--c', '[see] the client agrees', '--words', 'agreed']);
  for (const args of [['dispatch', '1', '--here'], ['land', '--here', '1']]) {
    const r = e.run(args);
    assert.equal(r.code, 1, r.all);
    assert.match(r.err, /card 1 is a requirement: it is agreed, never worked; the cards cut from it are worked/);
    assert.match(r.err, /^try: minions add "<a task cut from it>" --from 1$/m);
  }
  const done = e.run(['done', '1', '--note', 'x']);
  assert.equal(done.code, 1);
  assert.match(done.err, /card 1 is a requirement: it is delivered when cutting it is finished and its own criteria are proven on the target, or by the owner's tick/);
  assert.doesNotMatch(e.ok(['next']), /dispatch 1/);
  const state = e.json(['board']);
  assert.ok(!state.next.some((x) => x.cards.includes(1)), JSON.stringify(state.next));
  assert.deepEqual(state.columns.ready, []);
}));

test('every card cut from a requirement done does not deliver it: its line counts the done ones and the ones the tool saw proved beside what it still lacks', withEnv({}, (e) => {
  e.ok(['init', 'g', '--check', 'fast=node -e 0', '--words', 'go']);
  beforeTracing(e);
  e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--c', '[run] the tax tests pass', '--words', 'agreed']);
  e.ok(['probe', '1', probeScript(e, 'tax.test.cjs', "process.exit(require('fs').existsSync('tax.txt') ? 0 : 1)\n")]);
  e.ok(['add', 'the tax line', '--from', '1', '--c', '[run] the tests pass', '--words', 'w']);
  e.ok(['add', 'the tax total', '--from', '1', '--c', '[see] the total is right', '--words', 'w']);
  e.ok(['add', 'a dropped idea', '--from', '1', '--kind', 'idea', '--words', 'w']);
  e.ok(['drop', '4', '--why', 'not needed', '--words', 'drop it']);
  assert.match(e.ok(['show', '1']), /^requirement: agreed · 2 cards came from it: 0 done, 0 with a proof the tool saw · cutting not finished · its own criteria not proven on the target$/m);
  e.ok(['done', '2', '--note', 'built']);
  e.ok(['run', 'fast']);
  assert.match(e.ok(['list', 'cards']), /^1 · invoices show the tax .* · agreed: 2 cards came from it: 1 done, 1 with a proof the tool saw · cutting not finished · its own criteria not proven on the target$/m);
  e.ok(['done', '3', '--note', 'built']);
  e.ok(['see', '3', '--note', 'looked', '--by', 'tester']);
  assert.equal(e.json(['show', '1']).column, 'agreed');
  assert.match(e.ok(['list', 'cards']), /^1 · .* · agreed: 2 cards came from it, all done · cutting not finished · its own criteria not proven on the target$/m);
  e.ok(['cut', '1', '--finished', '--note', 'the line and the total are all of it']);
  commitFile(e.dir, 'tax.txt', 'the tax\n', 'the tax');
  e.run(['gate']);
  assert.equal(e.json(['show', '1']).column, 'delivered');
  assert.match(e.ok(['board']), /^REQUIREMENTS \(1\)\n {2}1 · invoices show the tax {3}\[requirement\] · delivered: its own criteria proven on the target on \d{4}-\d{2}-\d{2}(?: at [0-9a-f]{7})? · 2 cards came from it, all done\n {4}2 · the tax line \(done\)\n {4}3 · the tax total \(done\)$/m);
}));

test('gate and health count requirements: agreed with nothing cut, in work, delivered; the board state gives the cards of each', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  beforeTracing(e);
  e.ok(['add', 'nothing cut yet', '--kind', 'requirement', '--words', 'agreed']);
  e.ok(['add', 'in work', '--kind', 'requirement', '--words', 'agreed']);
  e.ok(['add', 'a task of it', '--from', '2', '--c', '[see] ok', '--words', 'w']);
  e.ok(['add', 'not agreed yet', '--kind', 'requirement', '--plain', PLAIN]);
  const g = e.run(['gate']);
  assert.equal(g.code, 1);
  assert.match(g.out, /^requirements: 1 agreed with nothing cut from them · 1 in work · 0 delivered$/m);
  assert.match(g.out, /^not delivered, holding nothing: 2 requirements$/m);
  assert.doesNotMatch(g.out, /^not ready: .*not delivered/m);
  assert.match(e.ok(['health']), /^requirements: 1 agreed with nothing cut from them · 1 in work · 0 delivered · nothing cut from 1 {3}→ minions list cards --column agreed$/m);
  const h = e.json(['health']).requirements;
  assert.deepEqual([h.nothingCut, h.inWork, h.delivered], [1, 1, 0]);
  const state = e.json(['board']);
  assert.deepEqual(state.requirements.map((r) => [r.no, r.column, r.cut.map((c) => c.no)]), [[1, 'agreed', []], [2, 'agreed', [3]]]);
  assert.match(state.requirements[1].line, /^1 card came from it: 0 done, 0 with a proof the tool saw · /);
  assert.deepEqual(state.columns.ideas.map((c) => c.no), [4]);
}));

test('a worker\'s brief carries the title, the document and the rules of the requirements its cards came from, once each, and over the budget names the command', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  beforeTracing(e);
  e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--doc', '-', '--words', 'agreed'], { input: '# Tax\nThe rate is 23%.\n' });
  e.ok(['decide', 'round half up', '--scope', 'card:1']);
  e.ok(['add', 'the tax line', '--from', '1', '--c', '[see] ok', '--words', 'w']);
  e.ok(['add', 'the tax total', '--from', '1', '--c', '[see] ok', '--words', 'w']);
  e.ok(['dispatch', '2', '3', '--here']);
  const brief = e.ok(['brief', 'B1']);
  assert.match(brief, /^2 · the tax line .*\n {3}came from the requirement 1 · invoices show the tax\n {3}its document:\n {3}# Tax\n {3}The rate is 23%\.\n {3}done when:/m);
  assert.match(brief, /^## Rules in force for you\n- D1 \(lead\) \[card 1\]: round half up$/m);
  assert.match(brief, /^3 · the tax total .*\n {3}came from the requirement 1 · invoices show the tax \(above\)$/m);
  assert.match(e.ok(['show', '1']), /^decisions about it:\n {2}D1 \(lead\) \[card 1\]: round half up$/m);
  e.ok(['cancel', 'B1', '--why', 'again']);
  e.ok(['add', 'a long requirement', '--kind', 'requirement', '--doc', '-', '--words', 'agreed'], { input: 'x'.repeat(9000) });
  e.ok(['add', 'cut from the long one', '--from', '4', '--c', '[see] ok', '--words', 'w']);
  e.ok(['dispatch', '5', '--here']);
  assert.match(e.ok(['brief', 'B2']), /^ {3}came from the requirement 4 · a long requirement: its document does not fit here: minions show 4$/m);
}));

test('a requirement with no criteria of its own waits on the cards of its change once that change is cut: its line names them, and its holder asks for no cuts', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  beforeTracing(e);
  e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--plain', PLAIN, '--words', 'agreed']);
  e.ok(['add', 'the rate', '--plain', 'The rate is there.', '--c', '[see] ok', '--words', 'w']);
  e.ok(['edit', '1', '--add-c', '[see] an invoice shows the rate', '--with', '2']);
  e.ok(['change', 'agree', 'C1', '--words', 'tak']);
  assert.match(e.ok(['show', '1']), /^requirement: agreed · a change on its way: C1, 0 of 1 cards landed: the earlier text holds · waits for 2 · no \[run\] or \[see\] criterion of its own: only the owner's tick delivers it$/m);
  assert.match(e.ok(['list', 'cards']), /^1 · invoices show the tax .* · agreed: a change on its way: C1, 0 of 1 cards landed: the earlier text holds · waits for 2 · no \[run\]/m);
  const req = [...libCtx(e).board().cards.values()].find((c) => c.no === 1);
  assert.match(new Holders(libCtx(e)).of(req).text, /^card 2\b/);
}));
