import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, wtOf } from '../board.mjs';

const lines = (out) => out.split('\n');
const at = (out, text) => {
  const i = lines(out).findIndex((l) => l.includes(text));
  assert.ok(i >= 0, `no line with ${text} in\n${out}`);
  return i;
};

test('show of a card prints each requirement it names with its line for the owner and criteria, then its holder and links', withEnv({}, (e) => {
  e.board('the goal', e.passing());
  const invoice = e.leaf('invoices show the tax', ['[run] the tax is on the invoice', '[see] it reads well']);
  const receipt = e.leaf('receipts show the date', '[run] the date is on the receipt');
  const no = e.ok(['add', '--under', `${invoice}.1`, '--under', `${receipt}.1`, '--words', 'do it']).match(/^(\d+) /m)[1];
  wtOf(e.ok(['dispatch', no]));
  const out = e.ok(['show', no]);
  const block = lines(out).slice(at(out, 'done when:'), at(out, 'held by:'));
  assert.deepEqual(block.map((l) => l.replace(/^ {2}(\d\. )\w+: (\[run\] [^:]*?)(?::.*)?$/, '  $1$2')), [
    'done when:',
    `  requirement ${invoice} · invoices show the tax`,
    '    for the owner: invoices show the tax.',
    '  1. [run] the tax is on the invoice',
    `  requirement ${receipt} · receipts show the date`,
    '    for the owner: receipts show the date.',
    '  2. [run] the date is on the receipt',
  ]);
  assert.doesNotMatch(out, /it reads well|^for the owner:/m);
  assert.ok(at(out, 'held by:') < at(out, 'came from:'));
}));

test('show of a requirement prints its line for the owner first and its document last', withEnv({}, (e) => {
  e.board('the goal');
  fs.writeFileSync(path.join(e.dir, 'tax.md'), '# Tax\nThe rate is 23%.\n');
  const no = e.leaf('invoices show the tax', '[see] the tax is on the invoice', ['--doc', 'tax.md']);
  const out = lines(e.ok(['show', String(no)]).trimEnd());
  assert.equal(out[1], 'for the owner: invoices show the tax.');
  assert.deepEqual(out.slice(-3), ['document (22 characters):', '  # Tax', '  The rate is 23%.']);
}));

test('the worker of an open batch is refused every edit of its card, the line for the owner too', withEnv({}, (e) => {
  e.board('the goal');
  e.matter('photos', ['--c', '[see] they stay']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  for (const flags of [['--plain', 'Your photos stay where they were when you go back.'], ['--why', 'the cache']]) {
    let r;
    assert.equal(e.wrote(() => { r = e.run(['edit', '1', ...flags], { cwd: wt }); }), false);
    assert.equal(r.code, 1);
    assert.match(r.err, /you carry B1: its worker does not edit its cards; the report is the record/);
    assert.match(r.err, /^do: say it in the report of B1: .*with the question$/m);
  }
}));
