import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { listsResults, withEnv, commitFile } from '../board.mjs';
import { Ctx } from '../../lib/context.mjs';
import { parseArgs } from '../../lib/args.mjs';
import { Holders } from '../../lib/holders.mjs';

const docFile = (e, name, text) => {
  const file = path.join(e.base, name);
  fs.writeFileSync(file, text);
  return file;
};
const numbered = (out) => Number(out.match(/^(\d+) /m)[1]);
const PLAIN = 'Invoices would show the tax, so a customer sees what he pays.';

function libCtx(e) {
  const ctx = new Ctx({ args: parseArgs([]), cwd: e.dir, env: e.env(), stdin: () => '', command: 'test' });
  ctx.root = e.dir;
  return ctx;
}

test('a requirement moves from ideas to agreed; only the owner\'s words agree it, never the session or a rule', withEnv({}, (e) => {
  e.board('g');
  const work = e.leaf('the work is done', '[see] it works');
  assert.match(e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--from', '1', '--plain', PLAIN]), /^3 ideas \(waits for the owner/m);
  assert.equal(e.thing(3).column, 'ideas');
  assert.match(e.ok(['accept', '3', '--words', 'agreed with the client']), /^accepted 3: agreed/m);
  assert.equal(e.thing(3).column, 'agreed');
  assert.match(e.ok(['show', '3']), /^requirement: agreed · nothing cut from it yet · no criterion of its own: nothing says when it is delivered$/m);
  e.ok(['decide', 'agreed requirements come in', '--scope', 'lead', '--accepts', 'kind:requirement', '--words', 'let them in']);
  assert.match(e.ok(['add', 'credit notes show the tax', '--kind', 'requirement', '--from', '1', '--plain', PLAIN]), /^4 ideas \(waits for the owner/m, 'no rule agrees a requirement for an agent');
  assert.match(e.ok(['add', '--under', `${work}.1`]), /^5 ready \(under the criteria it names, which the owner agreed\)/m);
  e.ok(['add', 'the tax per line', '--kind', 'requirement', '--from', '3', '--plain', PLAIN]);
  assert.equal(e.run(['accept', '6']).code, 1, 'the session does not agree a requirement');
  assert.match(e.ok(['accept', '6', '--words', 'tak']), /^accepted 6: agreed/m);
}));

test('dispatch and land --here refuse a requirement, the moves and the engine\'s plan never hold it, and done refuses it', withEnv({}, (e) => {
  e.board('g');
  const tax = e.leaf('invoices show the tax', '[see] the client agrees');
  for (const args of [['dispatch', String(tax), '--here'], ['land', '--here', String(tax)]]) {
    const r = e.run(args);
    assert.equal(r.code, 1, r.all);
    assert.match(r.err, new RegExp(`card ${tax} is a requirement: it is agreed, never worked; the cards cut from it are worked`));
    assert.match(r.err, new RegExp(`^try: minions add --under ${tax}\\.<n>$`, 'm'));
  }
  const done = e.run(['done', String(tax), '--note', 'x']);
  assert.equal(done.code, 1);
  assert.match(done.err, new RegExp(`card ${tax} is a requirement: it is delivered once each of its own criteria is proven on the target, an \\[owner\\] criterion by the owner's tick`));
  assert.doesNotMatch(e.ok(['next']), new RegExp(`dispatch ${tax}\\b`));
  const state = e.state();
  assert.ok(!state.next.some((x) => x.cards.includes(tax)), JSON.stringify(state.next));
  assert.deepEqual(state.columns.ready, []);
}));

test('every card cut from a requirement done does not deliver it: its line counts the done ones and the ones the tool saw proved beside what it still lacks', withEnv({}, (e) => {
  e.board('g', ['--check', 'fast=node -e 0']);
  const tax = e.leaf('invoices show the tax', ['[run] the tax tests pass', '[see] the total is right', '[see] the whole is right']);
  listsResults(e);
  e.ok(['probe', String(tax), '--test', 'the tax']);
  const cut = (n, ...flags) => numbered(e.ok(['add', '--under', `${tax}.${n}`, '--words', 'w', '--again', ...flags]));
  const [line, total, dropped] = [cut(1), cut(2), cut(1, '--kind', 'idea')];
  e.ok(['drop', String(dropped), '--why', 'not needed', '--words', 'drop it']);
  const row = (re) => new RegExp(`^${tax} · ${re}`, 'm');
  assert.match(e.ok(['show', String(tax)]), /^requirement: agreed · 2 cards came from it: 0 done, 0 with a proof the tool saw · its own criteria not proven on the target: 0 of 3 met \(not met: 1, 2, 3\)$/m);
  e.ok(['done', String(line), '--note', 'built']);
  commitFile(e.dir, 'results.txt', 'passed the tax\n', 'the tax');
  e.ok(['run', 'fast']);
  assert.match(e.ok(['list', 'cards']), row('invoices show the tax .* · agreed: 2 cards came from it: 1 done, 1 with a proof the tool saw · its own criteria not proven on the target: 1 of 3 met \\(not met: 2, 3\\)$'));
  e.ok(['done', String(total), '--note', 'built']);
  e.ok(['see', String(total), '--note', 'looked', '--by', 'tester']);
  assert.equal(e.thing(tax).column, 'agreed');
  assert.match(e.ok(['list', 'cards']), row('.* · agreed: 2 cards came from it, all done · its own criteria not proven on the target: 2 of 3 met \\(not met: 3\\)$'));
  e.ok(['see', String(tax), '--note', 'the whole is right', '--by', 'tester']);
  e.run(['gate']);
  assert.equal(e.thing(tax).column, 'delivered');
  assert.match(e.ok(['show', String(tax)]), /^requirement: delivered · its own criteria proven on the target on \d{4}-\d{2}-\d{2}(?: at [0-9a-f]{7})? · 2 cards came from it, all done$/m);
}));

test('gate and health count requirements: agreed with nothing cut, in work, delivered; the board state gives the cards of each', withEnv({}, (e) => {
  e.board('g');
  e.leaf('nothing cut yet');
  const inWork = e.leaf('in work', '[see] it works');
  e.ok(['add', '--under', `${inWork}.1`, '--words', 'w']);
  e.ok(['add', 'not agreed yet', '--kind', 'requirement', '--from', '1', '--plain', PLAIN]);
  const g = e.run(['gate']);
  assert.equal(g.code, 1);
  assert.match(g.out, /^requirements: 2 waiting for work · 0 in work · 0 delivered$/m);
  assert.match(g.out, /^waiting for work, holding nothing: 2 \(nothing cut yet\) · 3 \(in work\)$/m);
  assert.match(g.out, /^not delivered, holding nothing: 2 requirements$/m);
  assert.doesNotMatch(g.out, /^not ready: .*not delivered/m);
  assert.match(e.ok(['health']), /^requirements: 1 agreed with nothing cut from them · 2 in work · 0 delivered · nothing cut from 2 {3}→ minions list cards --column agreed$/m);
  const h = e.json(['health']).requirements;
  assert.deepEqual([h.nothingCut, h.inWork, h.delivered], [1, 2, 0]);
  const state = e.state();
  assert.deepEqual(state.requirements.map((r) => [r.no, r.column, r.cut.map((c) => c.no)]), [[1, 'agreed', [2, 3, 5]], [2, 'agreed', []], [3, 'agreed', [4]]]);
  assert.match(state.requirements[2].line, /^1 card came from it: 0 done, 0 with a proof the tool saw · /);
  assert.deepEqual(state.columns.ideas.map((c) => c.no), [5]);
}));

test('a worker\'s brief carries the title, the document and the rules of the requirements its cards came from, once each, and over the budget names the command', withEnv({}, (e) => {
  e.board('g');
  const tax = e.leaf('invoices show the tax', ['[see] the tax is shown', '[see] the total is shown'], ['--doc', docFile(e, 'tax.md', '# Tax\nThe rate is 23%.\n'), '--words', 'agreed']);
  e.ok(['decide', 'round half up', '--scope', `card:${tax}`, '--words', 'his word']);
  e.ok(['add', '--under', `${tax}.1`, '--words', 'w']);
  e.ok(['add', '--under', `${tax}.2`, '--words', 'w']);
  e.ok(['dispatch', '3', '4', '--here']);
  const brief = e.ok(['brief', 'B1']);
  assert.match(brief, /^3 · invoices show the tax \(criterion 1\).*\n(?: {3}.*\n)*? {3}requirement 2\n {3}document:\n {3}# Tax\n {3}The rate is 23%\.\n {3}done when:/m);
  assert.match(brief, /^## Rules in force for you\n- D1 \(owner: "his word"\) \[card 2\]: round half up$/m);
  assert.match(brief, /^4 · invoices show the tax \(criterion 2\).*\n(?: {3}.*\n)*? {3}requirement 2 \(above\)$/m);
  assert.match(e.ok(['show', String(tax)]), /^decisions about it:\n {2}D1 \(owner: "his word"\) \[card 2\]: round half up$/m);
  e.ok(['cancel', 'B1', '--why', 'again']);
  const long = e.leaf('a long requirement', '[see] ok', ['--doc', docFile(e, 'long.md', 'x'.repeat(9000)), '--words', 'agreed']);
  e.ok(['add', '--under', `${long}.1`, '--words', 'w']);
  e.ok(['dispatch', '6', '--here']);
  assert.match(e.ok(['brief', 'B2']), /^ {3}… \d+ more characters: minions show 5 --doc$/m);
}));

test('a requirement with no criteria of its own waits on the cards of its change once that change is agreed: its line names them, and its holder asks for no cuts', withEnv({}, (e) => {
  e.board('g');
  const rate = e.card('the rate');
  const tax = numbered(e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--from', '1', '--plain', PLAIN, '--words', 'agreed']));
  e.ok(['edit', String(tax), '--add-c', '[see] an invoice shows the rate', '--with', String(rate)]);
  e.ok(['change', 'agree', 'C1', '--words', 'tak']);
  assert.match(e.ok(['show', String(tax)]), new RegExp(`^requirement: agreed · a change on its way: C1, 0 of 1 cards landed: the earlier text holds · waits for ${rate}$`, 'm'));
  assert.match(e.ok(['list', 'cards']), new RegExp(`^${tax} · invoices show the tax .* · agreed: a change on its way: C1, 0 of 1 cards landed: the earlier text holds · waits for ${rate}$`, 'm'));
  const req = [...libCtx(e).board().cards.values()].find((c) => c.no === tax);
  assert.match(new Holders(libCtx(e)).of(req).text, new RegExp(`^card ${rate}\\b`));
}));
