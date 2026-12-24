import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, makeRepo, wtOf } from '../board.mjs';

const ENGLISH = {
  goal: 'the shop issues invoices',
  words: 'yes, this is what I want',
  parent: 'Every invoice adds up.',
  leaf: 'The total is the sum of the lines.',
  newLine: 'The total is the sum of the lines, rounded once.',
  criterion: '[see] a total adds up',
  done: 'the price list opens',
  idea: 'The invoice page loads faster.',
  why: 'it is slow today',
  rule: 'round the total once per invoice',
  newRule: 'round the total once per line',
  cut: 'credit notes',
  cutWhy: 'none are sold yet',
  matter: 'The price list is checked.',
};
const POLISH = {
  goal: 'sklep wystawia faktury',
  words: 'tak, tego właśnie chcę',
  parent: 'Każda faktura się zgadza.',
  leaf: 'Suma to suma pozycji.',
  newLine: 'Suma to suma pozycji, zaokrąglona raz.',
  criterion: '[see] suma się zgadza',
  done: 'cennik się otwiera',
  idea: 'Strona faktur ładuje się szybciej.',
  why: 'dzisiaj jest wolna',
  rule: 'zaokrąglaj sumę raz na fakturę',
  newRule: 'zaokrąglaj sumę raz na pozycję',
  cut: 'korekty',
  cutWhy: 'nikt ich jeszcze nie sprzedaje',
  matter: 'Cennik jest sprawdzony.',
};

function everythingTheOwnerIsTold(e, say, name) {
  const cwd = makeRepo(path.join(e.base, name));
  const at = { cwd };
  const own = ['--words', say.words];
  const run = (args, where = at) => e.ok(args, where);
  e.board(say.goal, own, at);
  run(['tag', 'feature:x', '--title', 'x', ...own]);
  run(['add', 'parent', '--kind', 'requirement', '--tag', 'feature:x', '--plain', say.parent, ...own]);
  run(['add', 'leaf', '--kind', 'requirement', '--from', '1', '--plain', say.leaf, '--c', say.criterion, ...own]);
  run(['add', '--under', '2.1', ...own]);
  run(['decide', say.rule, '--scope', 'worker', '--scope', 'tag:feature:x', ...own]);
  run(['add', 'idea', '--kind', 'idea', '--why', say.why, '--plain', say.idea, '--result', 'record']);
  run(['edit', '2', '--plain', say.newLine]);
  run(['change', 'account', 'C1', 'D1', '--as', 'untouched', '--why', say.why]);
  run(['decide', say.newRule, '--scope', 'worker', '--scope', 'tag:feature:x', '--replaces', 'D1']);
  run(['prune', '--branch', '2', say.cut, '--why', say.cutWhy]);
  run(['add', 'matter', '--result', 'show', '--plain', say.matter, '--c', say.done, ...own]);
  const matter = e.json(['list', 'cards'], at).cards.find((c) => c.title === 'matter').no;
  const wt = wtOf(run(['dispatch', String(matter)]));
  fs.writeFileSync(path.join(wt, 'list.html'), 'x\n');
  e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { [matter]: 'done' }, links: ['http://example.test/list'] }) });

  run(['see', String(matter), '--note', say.why, '--by', 'tester']);

  const owner = e.owner(at);
  const printed = JSON.stringify({
    waiting: owner.waiting.map(({ kind, told, about, say: replies, line }) => ({ kind, told, about, replies, line })),
    list: run(['owner']),
    shown: e.json(['owner'], at).waits.map(({ shown }) => [shown.context, shown.options.map((o) => [o.choice, o.leads, o.does])]),
  });
  const slots = Object.entries(say)
    .map(([key, text]) => [key, text.replace(/^\[see\] /, '').replace(/\.$/, '')])
    .sort((a, b) => b[1].length - a[1].length);
  const fixed = slots.reduce((text, [key, words]) => text.replaceAll(words, `<${key}>`), printed)
    .replaceAll(cwd, '<folder>')
    .replace(/--read [0-9a-f]{8}/g, '--read <mark>')
    .replace(/\d{4}-\d{2}-\d{2}[T ][\d:.]+Z?/g, '<time>');
  return { fixed, kinds: owner.waiting.map((x) => x.kind).sort() };
}

test('Every fixed word the tool prints is English on every board, and no setting changes it; the owner\'s words show as they were recorded.', withEnv({}, (e) => {
  const english = everythingTheOwnerIsTold(e, ENGLISH, 'english');
  const polish = everythingTheOwnerIsTold(e, POLISH, 'polish');
  assert.deepEqual(polish.kinds, ['change', 'change', 'change', 'idea', 'look']);
  assert.equal(polish.fixed, english.fixed, 'a board in Polish is told the same fixed words as a board in English');
  assert.deepEqual([...polish.fixed.matchAll(/\p{L}/gu)].map((m) => m[0]).filter((c) => !/[A-Za-z]/.test(c)), [], 'no fixed word holds a letter English has not');
  for (const text of [POLISH.leaf, POLISH.newLine, POLISH.idea, POLISH.newRule, POLISH.cut, POLISH.cutWhy, POLISH.matter]) assert.ok(e.ok(['owner'], { cwd: path.join(e.base, 'polish') }).includes(text), `the owner's words show as recorded: ${text}`);
}));
