import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, parts } from './helpers.mjs';
import { partsProblem, budgetQuestion, cannotStartQuestion, decisionQuestion, takeoverQuestion } from '../lib/asked.mjs';

const FULL = [
  'Which colour should the invoice page use?',
  '--context', 'The invoice page is plain grey today, and customers say it looks unfinished.',
  '--option', 'gold => the page matches the logo and feels warm',
  '--option', 'bone => the page stays quiet and easy to print',
  '--recommend', '1',
  '--because', 'it is the colour customers already know from the logo',
];

function tryLine(r) {
  return r.all.split('\n').find((l) => l.startsWith('try: ')) ?? '';
}

function oldQuestion(e, text, extra = {}) {
  const dir = path.join(e.dir, '.minions', 'events');
  const file = fs.readdirSync(dir).filter((f) => f.endsWith('.jsonl')).sort()[0];
  const last = e.events().filter((x) => x.id.startsWith(`${path.basename(file, '.jsonl')}.`)).at(-1);
  const writer = path.basename(file, '.jsonl');
  const n = last.n + 1;
  const no = e.events().filter((x) => x.do === 'question').length + 1;
  fs.appendFileSync(path.join(dir, file), JSON.stringify({ id: `${writer}.${n}`, n, at: '2026-12-01T10:00:00Z', by: 'lead', do: 'question', no, text, blocks: [], to: 'owner', ...extra }) + '\n');
}

test('a question to the owner records its five parts, each as a field of its own', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'make the invoices nice']);
  e.ok(['add', 'invoice page', '--c', '[see] it has a colour', '--words', 'w']);
  assert.match(e.ok(['ask', ...FULL, '--meanwhile', '2']), /^Q1 asked to the owner: holds nothing; meanwhile: bone$/m);
  assert.match(e.ok(['ask', 'Should the page wait for the new logo?', ...parts({ blocks: '1' })]), /^Q2 asked to the owner: holds card 1$/m);
  assert.match(e.ok(['ask', 'Should the footer name the shop?', ...parts()]), /^Q3 asked to the owner: holds nothing$/m);
  const [q1, q2, q3] = e.events().filter((x) => x.do === 'question');
  assert.equal(q1.text, 'Which colour should the invoice page use?');
  assert.equal(q1.context, 'The invoice page is plain grey today, and customers say it looks unfinished.');
  assert.deepEqual(q1.options, [{ choice: 'gold', leads: 'the page matches the logo and feels warm' }, { choice: 'bone', leads: 'the page stays quiet and easy to print' }]);
  assert.equal(q1.recommend, 1);
  assert.equal(q1.because, 'it is the colour customers already know from the logo');
  assert.equal(q1.waits, 'option');
  assert.equal(q1.meanwhile, 2);
  assert.equal(q1.default, 'bone', 'the work goes on with the option named meanwhile');
  assert.equal(q2.waits, 'held');
  assert.equal(q2.blocks.length, 1);
  assert.equal(q3.waits, 'nothing');
  assert.equal(e.json(['show', '1']).blocked, true);
}));

test('an agent\'s question to the owner that lacks a part, or has one that does not stand, is refused with the command to complete it, and records nothing', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'make the invoices nice']);
  const before = e.events().length;
  const Q = 'Which colour should the invoice page use?';
  const CONTEXT = 'The invoice page is plain grey today, and customers say it looks unfinished.';
  const GOLD = 'gold => the page matches the logo and feels warm';
  const BONE = 'bone => the page stays quiet and easy to print';
  const BECAUSE = 'it is the colour customers already know from the logo';
  const ask = ({ text = Q, context = CONTEXT, options = [GOLD, BONE], recommend = '1', because = BECAUSE, waits = ['--nothing-waits'] } = {}) => [
    text, ...(context == null ? [] : ['--context', context]), ...options.flatMap((o) => ['--option', o]),
    ...(recommend == null ? [] : ['--recommend', recommend]), ...(because == null ? [] : ['--because', because]), ...waits,
  ];
  const cases = [
    [['Which colour?'], /the context does not stand: it is missing/],
    [ask({ context: null }), /the context does not stand: it is missing/],
    [ask({ options: [GOLD] }), /the number of options does not stand: there is one: give two to four/],
    [ask({ options: [GOLD, BONE, 'red => loud', 'blue => cold', 'green => fresh'] }), /the number of options does not stand: there are 5: give two to four/],
    [ask({ options: [GOLD, 'bone'] }), /option 2 does not stand: it does not say what it leads to/],
    [ask({ options: [GOLD, 'bone =>'] }), /option 2 does not stand: it does not say what it leads to/],
    [ask({ recommend: null }), /the recommendation does not stand: it is missing/],
    [ask({ recommend: '3' }), /the recommendation does not stand: it is 3: name an option from 1 to 2/],
    [ask({ because: null }), /the reason does not stand: it is missing/],
    [ask({ waits: [] }), /what happens meanwhile does not stand: it is not said/],
    [ask({ waits: ['--meanwhile', '1', '--nothing-waits'] }), /what happens meanwhile does not stand: it is said more than once/],
    [ask({ waits: ['--meanwhile', '7'] }), /what happens meanwhile does not stand: --meanwhile is 7/],
    [ask({ text: 'Which colour should the invoice page use' }), /the question does not stand: it does not end with a question mark/],
    [ask({ text: 'Which colour? And which font?' }), /the question does not stand: it holds two questions/],
    [ask({ text: 'Card 62 lost its colour, keep it?' }), /the question does not stand: it holds a card or batch number/],
    [ask({ context: 'The colour lives in views.mjs.' }), /the context does not stand: it holds a file name/],
    [ask({ options: [GOLD, 'what B12 did => the page is grey'] }), /option 2 does not stand: it holds a label such as B12/],
    [ask({ options: [GOLD, 'bone => run --fix first'] }), /option 2 does not stand: it holds a command flag/],
    [ask({ because: 'card 4 says so' }), /the reason does not stand: it holds a card or batch number/],
    [ask({ waits: ['--default', 'gold'] }), /says what happens meanwhile with --meanwhile <n>/],
  ];
  for (const [args, what] of cases) {
    const r = e.run(['ask', ...args]);
    assert.equal(r.code, 1, args.join(' '));
    assert.match(r.err, what, args.join(' '));
    assert.match(r.err, /nothing is recorded/);
    assert.match(tryLine(r), /^try: minions ask ".+" --context ".+" --option ".+ => .+" --option ".+ => .+" --recommend \S+ --because ".+" /, args.join(' '));
  }
  const missing = e.run(['ask', 'Which colour?']);
  assert.equal(tryLine(missing), 'try: minions ask "Which colour?" --context "<what he needs to know to answer>" --option "<choice> => <what it leads to>" --option "<choice> => <what it leads to>" --recommend <n> --because "<why you advise it>" --meanwhile <n>|--blocks <cards or references>|--nothing-waits');
  const half = e.run(['ask', ...ask({ options: [GOLD, 'bone'], waits: ['--meanwhile', '1'] })]);
  assert.match(tryLine(half), /--option "gold => the page matches the logo and feels warm" --option "bone => <what it leads to>" --recommend 1 --because "it is the colour customers already know from the logo" --meanwhile 1$/);
  assert.equal(e.events().length, before);
  e.ok(['ask', 'Is the part in views.mjs frozen?', '--to', 'lead']);
  e.ok(['ask', 'Does card 3 matter to the bank?', '--to', 'outside', '--who', 'Anna', '--default', 'no']);
  e.ok(['ask', 'Which colour?', '--words', 'I ask myself this']);
}));

test('the tool\'s own questions to the owner have the five parts, in one fixed English text, and pass the check an agent\'s question passes', () => {
  const cards = [{ no: 4, plain: 'The invoice page will work.', title: 'invoices' }];
  const b = { cardsOf: () => cards, ownerActs: [] };
  const own = [];
  for (const kind of ['agents', 'tokens', 'usd']) own.push([`budget ${kind}`, budgetQuestion(kind), 'option']);
  for (const role of ['worker', 'reviewer', 'lead', 'visit']) own.push([`cannot start ${role}`, cannotStartQuestion(role, cards), 'option']);
  for (const situation of ['stuck', 'escalated', 'shape']) {
    for (const runner of [true, false]) own.push([`lead call ${situation} ${runner}`, decisionQuestion(situation, { runner, tries: 2 }, cards), situation === 'stuck' ? 'held' : 'option']);
  }
  for (const asked of ['which database, postgres or sqlite?', 'keep the cache in `views.mjs` or drop it', 'x'.repeat(600)]) own.push([`lead call stuck asked ${asked.length}`, decisionQuestion('stuck', { runner: false, tries: 0, asked }, cards), 'held']);
  for (const takeovers of [[], ['x', 'y']]) own.push([`takeover ${takeovers.length}`, takeoverQuestion(b, { takeovers, active: [] }), 'held']);
  for (const [what, q, waits] of own) {
    assert.equal(partsProblem({ ...q, held: waits === 'held' }), null, what);
    assert.equal(q.meanwhile != null, waits === 'option', `${what}: the work waits on something, so the question says what goes on meanwhile`);
    assert.ok(q.options.length >= 2 && q.options.length <= 4, what);
    const text = [q.text, q.context, q.because, ...q.options.flatMap((o) => [o.choice, o.leads])].join(' ');
    assert.doesNotMatch(text.replace(/“[^”]*”/g, ''), /[^\x00-\x7f’“”…]/, `${what}: one fixed text in plain letters, with no other language beside it`);
  }
  assert.equal(budgetQuestion('agents').text, 'Today\'s limit on helpers started is reached: raise it, or wait for tomorrow?');
  assert.match(takeoverQuestion(b, { takeovers: ['x'], active: [] }).context, /This is about: “The invoice page will work\.”$/);
  assert.match(decisionQuestion('stuck', { runner: false, tries: 0, asked: 'which database, postgres or sqlite?' }, cards).context, /The worker asks: “which database, postgres or sqlite\?” This is about/);
  const technical = decisionQuestion('stuck', { runner: false, tries: 0, asked: 'keep the cache in `views.mjs` or drop it' }, cards).context;
  assert.doesNotMatch(technical, /views/);
  assert.match(technical, /in technical words, so it is not repeated here: it is kept with this question/);
});

test('show, list questions, owner, board json carry the five parts; an older question without them is for the console to rewrite, not for the owner', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'make the invoices nice']);
  e.ok(['add', 'invoice page', '--c', '[see] it has a colour', '--words', 'w']);
  e.ok(['ask', ...FULL, '--meanwhile', '1']);
  const show = e.ok(['show', 'Q1']);
  for (const line of [
    'Q1 to the owner: Which colour should the invoice page use?',
    'context: The invoice page is plain grey today, and customers say it looks unfinished.',
    'option 1: gold => the page matches the logo and feels warm',
    'option 2: bone => the page stays quiet and easy to print',
    'recommended: option 1, because it is the colour customers already know from the logo',
    'meanwhile the work goes on with option 1: gold',
  ]) assert.ok(show.split('\n').includes(line), `${line}\n${show}`);
  const p = e.json(['show', 'Q1']).parts;
  assert.equal(p.context, 'The invoice page is plain grey today, and customers say it looks unfinished.');
  assert.deepEqual(p.options.map((o) => o.leads), ['the page matches the logo and feels warm', 'the page stays quiet and easy to print']);
  assert.deepEqual([p.recommend, p.because, p.waits.kind, p.waits.option, p.complete], [1, 'it is the colour customers already know from the logo', 'meanwhile', 1, true]);
  assert.equal(e.json(['list', 'questions']).questions.find((q) => q.label === 'Q1').parts.recommend, 1);
  const owner = e.ok(['owner']);
  assert.match(owner, /^1\. Q1: Which colour should the invoice page use\?   → minions answer Q1 "…" --pick <n> --words "…"\n   context: The invoice page is plain grey today/m);
  assert.match(owner, /^   recommended: option 1, because it is the colour customers already know from the logo$/m);
  assert.equal(e.json(['owner']).waiting[0].parts.options[1].choice, 'bone');
  assert.equal(e.json(['board']).waiting[0].parts.because, 'it is the colour customers already know from the logo');

  oldQuestion(e, 'Should the page wait for the logo', { default: 'go on without it', blocks: [e.events().find((x) => x.do === 'card.add').id] });
  assert.deepEqual(e.json(['owner']).waiting.map((w) => w.label), ['Q1'], 'the owner is not shown a question without its five parts');
  assert.deepEqual(e.json(['board']).waiting.map((w) => w.label), ['Q1']);
  assert.match(e.ok(['next']), /^on the owner: 1 question written \(1 running on its default\) · 1 thing to write up/m);
  assert.match(e.ok(['list', 'questions']), /^Q2 to the owner: Should the page wait for the logo · to rewrite: asked without its five parts$/m);
  assert.match(e.ok(['show', 'Q2']), /asked without its five parts: the owner does not see it until it is rewritten/);
  const move = e.json(['next']).moves.find((m) => m.rewrite);
  assert.equal(move.text, 'Q2 was asked without its five parts: the owner does not see it until it is rewritten');
  assert.match(move.cmd, /^minions ask "Should the page wait for the logo" --context "<what he needs to know to answer>" --option "go on without it => <what it leads to>" --option "<choice> => <what it leads to>" .* --blocks 1 --rewrites Q2$/);
  assert.match(e.ok(['ask', 'Should the page wait for the new logo?', ...parts({ blocks: '1' }), '--rewrites', 'Q2']), /^Q3 asked to the owner: holds card 1 · rewrites Q2, which is closed$/m);
  assert.deepEqual(e.json(['owner']).waiting.map((w) => w.label).sort(), ['Q1', 'Q3']);
  assert.match(e.ok(['list', 'questions']), /^Q2 to the owner: Should the page wait for the logo · rewritten as Q3$/m);
  assert.equal(e.json(['next']).moves.filter((m) => m.rewrite).length, 0);
  assert.match(e.ok(['ask', 'Which one?', ...parts(), '--rewrites', 'Q1']), /^Q4 asked to the owner: .* · rewrites Q1, which is closed$/m, 'a question with its five parts may be written again');
  e.ok(['ask', 'Which colour, gold or bone?', '--words', 'I ask myself this']);
  const own = e.run(['ask', 'Which one?', ...parts(), '--rewrites', 'Q5']);
  assert.equal(own.code, 1);
  assert.match(own.err, /Q5 is not a question to rewrite: the owner asked it himself/);
}));

test('a question may name things to look at: an exhibit of a card or a web address', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'make the invoices nice']);
  e.ok(['add', 'invoice page', '--c', '[see] it has a colour', '--words', 'w']);
  const shot = path.join(e.base, 'shot.png');
  fs.writeFileSync(shot, 'png');
  e.ok(['exhibit', '1', shot, '--caption', 'the page now']);
  e.ok(['ask', ...FULL, '--nothing-waits', '--look', '1/shot.png', '--look', 'https://example.com/logo']);
  assert.deepEqual(e.events().find((x) => x.do === 'question').look, ['1/shot.png', 'https://example.com/logo']);
  assert.deepEqual(e.json(['show', 'Q1']).parts.look, [{ exhibit: '1/shot.png' }, { url: 'https://example.com/logo' }]);
  assert.deepEqual(e.json(['board']).waiting[0].parts.look, [{ exhibit: '1/shot.png' }, { url: 'https://example.com/logo' }]);
  assert.match(e.ok(['show', 'Q1']), /^to look at: exhibit 1\/shot\.png · https:\/\/example\.com\/logo$/m);
  const before = e.events().length;
  for (const [look, what] of [['1/none.png', /card 1 has no exhibit none\.png: it has 1\/shot\.png/], ['ftp://example.com/x', /--look takes an exhibit of a card/]]) {
    const r = e.run(['ask', ...FULL, '--nothing-waits', '--look', look]);
    assert.equal(r.code, 1, look);
    assert.match(r.err, what);
  }
  assert.equal(e.events().length, before);
}));
