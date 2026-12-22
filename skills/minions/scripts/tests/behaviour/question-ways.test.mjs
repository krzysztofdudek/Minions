import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, parts, commitFile, codeOf, wtOf } from '../board.mjs';

const SENTENCE = 'go on with what you recommend';
const work = (e, title, flags = []) => e.matter(title, ['--c', '[see] ok', ...flags]);
const blocked = (e, no) => !!e.thing(no).blocked;
const toLead = (...more) => ['ask', 'Which way?', '--to', 'lead', '--option', 'a', '--option', 'b', ...more];
const toOwner = (about = {}, ...more) => ['ask', 'Which way for him?', ...parts(about), '--scope', 'once', ...more];

// a command as the tool printed it, with what stands in <…> or "…" filled in
function printed(line, fill = {}) {
  const cmd = Object.entries(fill).reduce((s, [hole, value]) => s.replaceAll(hole, value), line.replace(/^.*?minions /, ''));
  return [...cmd.matchAll(/"((?:[^"\\]|\\.)*)"|(\S+)/g)].map((m) => (m[1] ?? m[2]).replace(/\\(.)/g, '$1'));
}
const tried = (r) => r.all.match(/^try: (.*)$/m)[1];

test('an answer of the owner to a question passed on to him sends back what was built on the lead\'s choice, lists what landed, and prints commands that run', withEnv({}, (e) => {
  e.board('the goal', e.passing());
  const landed = e.card('the landed page', '[see] it shows');
  const open = e.card('the open page', '[see] it shows');
  e.ok(toLead('--meanwhile', '1', '--allowed-by', SENTENCE, '--blocks', `${landed},${open}`));
  const wt = wtOf(e.ok(['dispatch', String(landed)]));
  commitFile(wt, 'page.txt', 'a\n', `${landed}: page`);
  assert.match(e.ok(['report', 'B1', '--done', 'all'], { cwd: wt }), /B1 landed/);
  e.ok(toOwner({ options: ['a', 'b'] }));
  assert.match(e.ok(['answer', 'Q1', 'asked the owner: Q2']), /the work goes on with "a" until he answers Q2, which is its option 1/);
  e.ok(['dispatch', String(open)]);
  assert.match(e.ok(['brief', 'B2']), /Q1: Which way\? → a/, 'work started after the question was passed on goes on with the same choice');

  const mine = e.json(['owner']).waiting.find((w) => w.label === 'Q2').cmd;
  const out = e.ok(printed(mine, { '<n>|none': 'none', '"…"': '"neither, take c"' }));
  assert.match(out, new RegExp(`B2 \\(cards ${open}\\) was built under it: held, back to its worker`));
  assert.match(out, new RegExp(`B1 \\(cards ${landed}\\) was built under it and has landed`));
  assert.equal(e.thing('B2').state, 'back');
  assert.match(e.ok(['brief', 'B2']), /neither, take c/);
  const undo = out.match(/minions add [^)]*/g);
  assert.equal(undo.length, 2);
  undo.forEach((cmd, i) => e.ok([...printed(cmd, { '<requirement>.<n>': `${e.leaf(`the page takes form ${i}`)}.1` }), '--words', 'undo it']));
}));

test('a choice the owner\'s question offers in no such words is kept by no pick of his, and the pass says so', withEnv({ git: false }, (e) => {
  e.board();
  const no = work(e, 'a page');
  e.ok(toLead('--meanwhile', '1', '--allowed-by', SENTENCE, '--blocks', String(no)));
  e.ok(['dispatch', String(no)]);
  e.ok(toOwner());
  assert.match(e.ok(['answer', 'Q1', 'asked the owner: Q2']), /offers no option in those words: whatever he picks sends back what was built under it/);
  assert.match(e.ok(['answer', 'Q2', '--pick', '1', '--words', 'as planned']), /B1 .* held, back to its worker/);
}));

test('a default with cards of its own, asked while they are in work, sends the work back also through the owner', withEnv({ git: false }, (e) => {
  e.board();
  const no = work(e, 'a page');
  e.ok(['dispatch', String(no)]);
  e.ok(toLead('--default', 'a', '--blocks', String(no)));
  e.ok(toOwner({ options: ['a', 'b'] }));
  e.ok(['answer', 'Q1', 'asked the owner: Q2']);
  assert.match(e.run(['answer', 'Q2', 'the second', '--words', 'b']).all, /names the option picked/);
  assert.match(e.ok(['answer', 'Q2', '--pick', '2', '--words', 'b']), /B1 .* held, back to its worker/);
}));

test('a question about finished work beyond the order is asked with the command the lead is given, and that settles the entry', withEnv({}, (e) => {
  e.board('the goal', e.passing());
  const no = e.card('login', '[see] it works');
  const wt = wtOf(e.ok(['dispatch', String(no)]));
  commitFile(wt, 'login.txt', 'login\n', `${no}: login`);
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  const code = codeOf(e.ok(['review', '--debt']));
  const inbox = path.join(e.dir, '.minions', 'local', 'inbox');
  fs.mkdirSync(inbox, { recursive: true });
  const drift = [{ question: 'The login page changed: keep the change?', context: 'Nobody asked for it.', options: ['keep it => it stays', 'undo it => it goes back'], recommend: 1, because: 'nothing broke' }];
  fs.writeFileSync(path.join(inbox, 'V1.json'), JSON.stringify({ findings: [], covered: 'all', drift }));
  e.ok(['verdict', 'V1', '--code', code]);
  assert.equal(e.thing(no).column, 'done');
  const cmd = e.json(['board']).matters.find((m) => m.kind === 'drift').cmd;
  const [ask, settle] = cmd.match(/: (minions ask .*), then (minions drift .*)$/).slice(1);
  assert.match(e.ok(printed(ask)), /^Q1 asked to the owner: holds nothing: card \d+ finished before it was asked$/m);
  assert.match(e.ok(['owner']), /The login page changed: keep the change\?/, 'it stands on his list although its card is done');
  assert.match(e.ok(printed(settle, { '<Q>': 'Q1', '<why, one line>': 'he sees it' })), /asked the owner as Q1/);
  e.ok(['answer', 'Q1', '--pick', '2', '--words', 'undo it']);
}));

test('a question is not passed to one put off until a card it holds, and the command that brings that one back lets the pass through', withEnv({ git: false }, (e) => {
  e.board();
  const no = work(e, 'a page', ['--tag', 'rel']);
  const behind = work(e, 'a page after it', ['--after', String(no)]);
  e.ok(toLead('--blocks', String(no)));
  for (const [q, until] of [['Q2', String(no)], ['Q3', 'rel'], ['Q4', String(behind)]]) {
    e.ok(toOwner({}, '--not-before', until));
    let r;
    assert.equal(e.wrote(() => { r = e.run(['answer', 'Q1', `asked the owner: ${q}`]); }), false, until);
    assert.equal(r.code, 1, until);
    assert.match(r.all, /never comes; nothing is recorded/, until);
    e.ok(printed(tried(r), { "<the owner's exact words>": 'show me' }));
  }
  assert.match(e.ok(['answer', 'Q1', 'asked the owner: Q2']), new RegExp(`card ${no} waits on Q2`));
  assert.match(e.ok(['owner']), /Which way for him\?/);
}));

test('a question put off until a card that comes to wait for it is shown to him again', withEnv({ git: false }, (e) => {
  e.board();
  const no = work(e, 'a page');
  e.ok(toOwner({ blocks: 'jira:A-1' }, '--not-before', String(no)));
  assert.doesNotMatch(e.ok(['owner']), /Which way for him\?/);
  e.ok(['edit', String(no), '--ref', 'jira:A-1', '--words', 'w']);
  assert.equal(blocked(e, no), true);
  assert.match(e.ok(['owner']), /Which way for him\?/);
}));

test('a card or a tag an option acts on, or the answer will hold for, waits without being named again', withEnv({ git: false }, (e) => {
  e.board();
  const ask = (...more) => e.ok(['ask', 'Should that work be dropped?', ...parts().filter((x) => x !== '--nothing-waits'), ...more]);
  const other = work(e, 'another card');
  const cases = [
    (no) => ['--scope', 'once', '--act', `1 drop ${no}`],
    (no) => ['--scope', 'once', '--act', `1 drop ${no}`, '--blocks', String(other)],
    (no) => ['--scope', 'once', '--act', `1 drop ${no}`, '--blocks', 'jira:NO-9'],
    (no, tag) => ['--scope', 'once', '--act', `1 put away tag:${tag}`],
    (no) => ['--scope', `card:${no}`],
    (no, tag) => ['--scope', `tag:${tag}`],
  ];
  cases.forEach((flags, i) => {
    const no = work(e, `card of case ${i}`, ['--tag', `line${i}`]);
    ask(...flags(no, `line${i}`));
    assert.equal(blocked(e, no), true, `case ${i}`);
    assert.match(e.run(['dispatch', String(no)]).all, new RegExp(`is blocked by Q${i + 1}`), `case ${i}`);
  });
  const free = work(e, 'a card only waited for');
  const waits = work(e, 'a card that may wait');
  ask('--scope', 'once', '--act', `1 wait for ${free}`, '--blocks', String(waits));
  assert.equal(blocked(e, waits), true);
  assert.equal(blocked(e, free), false, 'no answer changes the card that is only waited for');
}));

test('a card or a tag a question only shows, or names only in its words to the owner, is asked for with --blocks or his sentence', withEnv({ git: false }, (e) => {
  e.board();
  const no = work(e, 'a page', ['--tag', 'plan:rel']);
  const shot = path.join(e.base, 'shot.png');
  fs.writeFileSync(shot, 'png');
  e.ok(['exhibit', String(no), shot, '--caption', 'the page']);
  const bare = parts().filter((x) => x !== '--nothing-waits');
  const said = ['ask', `Should card ${no} be dropped?`, '--scope', 'once', '--words', 'ask me'];
  const cases = [
    ['ask', 'Which colour?', ...bare, '--scope', 'once', '--look', `${no}/shot.png`],
    ['ask', 'Which colour?', ...bare, '--scope', 'once', '--look', 'plan:plan:rel'],
    ['ask', 'Which colour?', '--to', 'lead', '--look', `${no}/shot.png`],
    said,
    [...said, '--default', 'keep it'],
  ];
  for (const args of cases) {
    let r;
    assert.equal(e.wrote(() => { r = e.run(args); }), false);
    assert.equal(r.code, 1, args.join(' '));
    assert.match(r.all, /does not say what happens meanwhile: give what it is about with --blocks/, args.join(' '));
    assert.match(e.run([...args, '--nothing-waits']).all, /--nothing-waits is for a question about no card/, args.join(' '));
  }
  e.ok(printed(tried(e.run(cases[0])), { '<cards or references>': String(no) }));
  assert.equal(blocked(e, no), true);
  e.ok(['answer', 'Q1', 'gold', '--words', 'gold']);

  e.ok([...said, '--option', 'keep it', '--option', 'drop it', '--meanwhile', '1', '--allowed-by', SENTENCE]);
  assert.equal(blocked(e, no), false);
  e.ok(['dispatch', String(no)]);
  assert.match(e.ok(['answer', 'Q2', '--pick', '2', '--words', 'drop it']), /B1 .* held, back to its worker/, 'the work that went on is found by the card its words name');
}));

test('the command printed when --nothing-waits is refused asks the question as it stands', withEnv({ git: false }, (e) => {
  e.board();
  const no = work(e, 'a page');
  for (const more of [['--scope', `card:${no}`], ['--scope', 'once', '--act', `1 drop ${no}`], ['--scope', 'once', '--blocks', String(no)]]) {
    const r = e.run(['ask', 'Should it go?', ...parts(), ...more]);
    assert.match(r.all, /--nothing-waits is for a question about no card/);
    assert.match(e.ok(printed(tried(r))), new RegExp(`holds card ${no}$`, 'm'));
  }
}));

test('a question to someone outside names who is asked, needs no default when its cards wait, and its printed command records the answer with who gave it', withEnv({ git: false }, (e) => {
  e.board();
  const no = work(e, 'a page');
  assert.match(e.run(['ask', 'Which port?', '--to', 'outside', '--blocks', String(no)]).all, /names who: --who/);
  e.ok(['ask', 'Which port?', '--to', 'outside', '--who', 'the bank', '--blocks', String(no)]);
  e.ok(['ask', 'Which host?', '--to', 'outside', '--who', 'the bank', '--blocks', String(no), '--default', 'the old one']);
  assert.equal(blocked(e, no), true);
  assert.match(e.ok(['next']), /^waiting outside: 2 questions$/m, 'its cards wait, so no line says the work runs on');
  const board = e.json(['owner']);
  assert.deepEqual([board.waiting.filter((w) => w.kind === 'question'), board.outside.map((w) => w.label)], [[], ['Q1', 'Q2']]);
  assert.equal(e.json(['health']).defaults.value, 0);
  const [first, second] = board.outside.map((w) => w.cmd);
  e.ok(printed(first.replace('"…"', '"8443"').replace('"…"', '"Anna of the bank"')));
  assert.equal(blocked(e, no), true, 'the other question still holds it');
  e.ok(printed(second.replace('"…"', '"a new one"').replace('"…"', '"Anna of the bank"'), { '<n>|none': 'none' }));
  assert.equal(blocked(e, no), false);
  assert.equal(e.thing('Q1').answer.who, 'Anna of the bank');
  assert.match(e.ok(['show', String(no)]), /answered by the lead, given by Anna of the bank: "8443"/);
}));

test('a question is passed only to a question the owner can still answer, and the refusal gives the command that answers it', withEnv({ git: false }, (e) => {
  e.board();
  const no = work(e, 'a page');
  e.ok(toLead('--blocks', String(no)));
  e.ok(toLead('--blocks', String(no)));
  e.ok(toOwner());
  e.ok(['answer', 'Q3', 'the first', '--words', 'the first']);
  for (const [to, why] of [['Q2', /Q2 is asked to the lead/], ['Q3', /Q3 is answered: "the first"/], ['Q9', /there is no Q9/]]) {
    let r;
    assert.equal(e.wrote(() => { r = e.run(['answer', 'Q1', `asked the owner: ${to}`]); }), false);
    assert.match(r.all, why);
    assert.equal(blocked(e, no), true);
  }
  e.ok(printed(tried(e.run(['answer', 'Q1', 'asked the owner: Q3']))));
  assert.equal(e.thing('Q1').answer.text, 'the first');
}));

test('a question of two parts of the lead passed to one of the owner stands for both until he answers or takes it back', withEnv({ git: false }, (e) => {
  e.board();
  const [one, two, three] = ['one', 'two', 'three'].map((t) => work(e, t));
  e.ok(toLead('--blocks', String(one)));
  e.ok(toLead('--blocks', String(two)));
  e.ok(toOwner({ blocks: String(three) }));
  e.ok(['answer', 'Q1', 'asked the owner: Q3']);
  e.ok(['answer', 'Q2', 'asked the owner: Q3']);
  for (const no of [one, two, three]) assert.equal(blocked(e, no), true);
  e.ok(['withdraw', 'Q3', '--why', 'settled elsewhere', '--words', 'leave it']);
  for (const no of [one, two, three]) assert.equal(blocked(e, no), false);
}));
