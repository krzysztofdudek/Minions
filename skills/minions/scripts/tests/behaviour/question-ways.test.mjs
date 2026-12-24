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
  assert.match(e.ok(['answer', 'Q1', 'asked the owner: Q2', '--same-as', '1']), /^the work goes on until he answers: option 1 “a” of “Which way\?” \(Q1\) = option 1 “a” of “Which way for him\?” \(Q2\); any other pick of his sends it back$/m);
  e.ok(['dispatch', String(open)]);
  assert.match(e.ok(['brief', 'B2']), /Q1: Which way\? → a/, 'work started after the question was passed on goes on with the same choice');

  const mine = tried(e.run(['answer', 'Q2', '--read', 'rule', '--words', 'neither, take c']));
  const out = e.ok(printed(mine, { '<n>|none': 'none' }));
  assert.match(out, new RegExp(`B2 \\(cards ${open}\\) was built under it: held, back to its worker`));
  assert.match(out, new RegExp(`B1 \\(cards ${landed}\\) was built under it and has landed`));
  assert.equal(e.thing('B2').state, 'back');
  assert.match(e.ok(['brief', 'B2']), /neither, take c/);
  const undo = out.match(/minions add [^)]*/g);
  assert.equal(undo.length, 2);
  undo.forEach((cmd, i) => e.ok([...printed(cmd, { '<requirement>.<n>': `${e.leaf(`the page takes form ${i}`)}.1` }), '--words', 'undo it']));
}));

for (const [pick, state, said] of [['1', 'back', 'the same word, which means the opposite, sends the work back'], ['2', 'open', 'the other word, which means the same, keeps the work'], ['none', 'back', 'none of these sends the work back']]) {
  test(`whoever passes a question on says which option of the owner's is the choice the work went on with: ${said}`, withEnv({ git: false }, (e) => {
    e.board();
    const no = work(e, 'a page with a footer');
    e.ok(['ask', 'Keep the old footer?', '--to', 'lead', '--option', 'yes', '--option', 'no', '--meanwhile', '1', '--allowed-by', SENTENCE, '--blocks', String(no)]);
    e.ok(['dispatch', String(no)]);
    e.ok(['ask', 'Should the footer change?', '--scope', 'once', ...parts({ options: ['yes', 'no'] })]);
    let r;
    for (const more of [[], ['--same-as', '3'], ['--same-as', 'yes']]) {
      assert.equal(e.wrote(() => { r = e.run(['answer', 'Q1', 'asked the owner: Q2', ...more]); }), false, more.join(' '));
      assert.match(r.all, /work went on with option 1 “yes” of “Keep the old footer\?” \(Q1\), and “Should the footer change\?” \(Q2\) offers 1 “yes”, 2 “no”: say which of them means the same, or none, in --same-as/);
    }
    assert.match(e.ok(printed(tried(r), { '<n>|none': '2' })), /^the work goes on until he answers: option 1 “yes” of “Keep the old footer\?” \(Q1\) = option 2 “no” of “Should the footer change\?” \(Q2\); any other pick of his sends it back$/m);
    e.ok(['answer', 'Q2', ...(pick === 'none' ? ['--read', 'rule'] : []), '--pick', pick, '--words', 'as I said']);
    assert.equal(e.thing('B1').state, state);
  }));
}

test('two questions passed as one each name their own option, and a question of his without options is the same as none', withEnv({ git: false }, (e) => {
  e.board();
  const [mail, bill, page] = ['the mail', 'the bill', 'the page'].map((t) => work(e, t));
  const lead = (what, colour, no) => e.ok(['ask', `Which colour has the ${what}?`, '--to', 'lead', '--default', colour, '--blocks', String(no)]);
  for (const no of [mail, bill, page]) e.ok(['dispatch', String(no)]);
  lead('mail', 'blue', mail);
  lead('bill', 'red', bill);
  e.ok(['ask', 'Which colour do we use?', '--scope', 'once', ...parts({ options: ['red', 'blue'] })]);
  e.ok(['answer', 'Q1', 'asked the owner: Q3', '--same-as', '2']);
  e.ok(['answer', 'Q2', 'asked the owner: Q3', '--same-as', '1']);
  e.ok(['answer', 'Q3', '--pick', '2', '--words', 'blue']);
  assert.deepEqual(['B1', 'B2'].map((x) => e.thing(x).state), ['open', 'back']);

  lead('page', 'green', page);
  e.ok(['ask', 'What about the page?', '--scope', 'once', '--words', 'ask me']);
  const r = e.run(['answer', 'Q4', 'asked the owner: Q5', '--same-as', '1']);
  assert.match(r.all, /“What about the page\?” \(Q5\) offers no options/);
  assert.match(e.ok(printed(tried(r))), /= no option of “What about the page\?” \(Q5\); whatever he picks sends it back$/m);
  assert.match(e.run(['answer', 'Q5', 'green', '--pick', '1', '--words', 'green']).all, /Q5 has no options, so give none/);
  e.ok(['answer', 'Q5', '--read', 'rule', '--pick', 'none', '--words', 'green']);
  assert.equal(e.thing('B3').state, 'back');
}));

test('--same-as is refused where no work went on and where nothing is passed on', withEnv({ git: false }, (e) => {
  e.board();
  e.ok(toLead('--blocks', String(work(e, 'a page'))));
  e.ok(toOwner());
  assert.match(e.run(['answer', 'Q1', 'asked the owner: Q2', '--same-as', '1']).all, /no work went on under Q1/);
  assert.match(e.run(['answer', 'Q1', 'a', '--same-as', '1']).all, /--same-as goes with passing a question on/);
}));

test('a card cut from a requirement a question is about, by its number, its reference or its tag, waits with it, comes back with it and gets its answer', withEnv({}, (e) => {
  e.board();
  e.ok(['set', 'wip', '100']);
  let q = 0;
  for (const by of ['number', 'reference', 'tag']) {
    for (const to of ['lead', 'owner']) {
      const name = `${by} ${to}`;
      const mark = `line-${by}-${to}`;
      const leaf = e.leaf(`the page of ${name}`, '[see] it shows', by === 'reference' ? ['--ref', `jira:${mark}`] : by === 'tag' ? ['--tag', mark] : []);
      const cut = Number(e.ok(['add', '--under', `${leaf}.1`, '--words', 'do it']).match(/^(\d+) /m)[1]);
      const about = { number: String(leaf), reference: `jira:${mark}`, tag: `tag:${mark}` }[by];
      const ask = (...more) => (to === 'lead' ? toLead(...more) : toOwner({ options: ['a', 'b'] }, ...more).filter((x) => x !== '--nothing-waits'));
      const said = (text) => (to === 'owner' ? ['--read', 'rule', '--words', text] : [text]);
      e.ok(ask('--blocks', about));
      assert.equal(blocked(e, cut), true, name);
      e.ok(['answer', `Q${++q}`, ...said(`form ${name}`)]);
      assert.equal(blocked(e, cut), false, name);
      e.ok(ask('--meanwhile', '1', '--allowed-by', SENTENCE, '--blocks', about));
      const batch = e.ok(['dispatch', String(cut)]).match(/^B(\d+) open/m)[1];
      assert.ok(e.ok(['brief', `B${batch}`]).includes(`form ${name}`), `${name}: the first answer`);
      e.ok(['answer', `Q${++q}`, ...said(`another form ${name}`), '--pick', 'none']);
      assert.equal(e.thing(`B${batch}`).state, 'back', name);
      assert.ok(e.ok(['brief', `B${batch}`]).includes(`another form ${name}`), `${name}: the answer that sent it back`);
    }
  }
}));

test('a rule asked for a tag in one area leaves the other cards of the tag a rule of their own', withEnv({ git: false }, (e) => {
  e.board();
  const [ui, api] = ['ui', 'api'].map((area) => work(e, `the ${area}`, ['--tag', 'rel', '--area', area]));
  e.ok(['ask', 'Which way for him?', ...parts({ blocks: 'tag:rel' }), '--scope', 'tag:rel', '--scope', 'area:ui']);
  for (const no of [ui, api]) assert.equal(blocked(e, no), true);
  e.ok(['answer', 'Q1', '--read', 'rule', '--words', 'the short form']);
  for (const no of [ui, api]) {
    const b = e.ok(['dispatch', String(no)]).match(/^B(\d+) open/m)[1];
    assert.match(e.ok(['brief', `B${b}`]), /the short form/);
  }
  const other = work(e, 'another area', ['--tag', 'line', '--area', 'api']);
  const its = work(e, 'its area', ['--tag', 'line', '--area', 'ui']);
  e.ok(['ask', 'Which line for him?', ...parts().filter((x) => x !== '--nothing-waits'), '--blocks', String(work(e, 'the named one')), '--scope', 'tag:line', '--scope', 'area:ui']);
  assert.deepEqual([blocked(e, other), blocked(e, its)], [false, true], 'a scope holds the cards its rule will reach');
}));

test('a question leaves the list once what it is about is dropped or done, whichever part names it, and comes back when a card of it is reopened', withEnv({ git: false }, (e) => {
  e.board();
  const bare = parts().filter((x) => x !== '--nothing-waits');
  const ways = [
    (no, mark) => ['--blocks', `tag:${mark}`],
    (no, mark) => ['--blocks', `jira:${mark}`],
    (no) => ['--blocks', String(no)],
    (no) => ['--act', `1 accept ${no}`],
    (no, mark) => ['--act', `1 put away tag:${mark}`],
  ];
  ways.forEach((flags, i) => {
    const mark = `line${i}`;
    const no = work(e, `card ${i}`, ['--tag', mark, '--ref', `jira:${mark}`]);
    const more = flags(no, mark);
    e.ok(['ask', `Which way is ${mark}?`, ...bare, '--scope', 'once', ...more]);
    const waits = () => e.ok(['owner']).includes(`Which way is ${mark}?`);
    assert.equal(waits(), true, more.join(' '));
    e.ok(['drop', String(no), '--why', 'not wanted', '--words', 'drop it']);
    assert.equal(waits(), false, more.join(' '));
    e.ok(['reopen', String(no), '--why', 'wanted after all', '--words', 'back']);
    assert.equal(waits(), true, more.join(' '));
  });
  const no = work(e, 'a card of the lead', ['--tag', 'lead']);
  e.ok(toLead('--blocks', 'tag:lead'));
  e.ok(['drop', String(no), '--why', 'not wanted', '--words', 'drop it']);
  assert.doesNotMatch(e.ok(['next']), /answer Q7/);
}));

test('a question that asks him to tick a card or a tag leaves the list with his tick, also when only its option names it, and a tag done but not ticked keeps it', withEnv({ git: false }, (e) => {
  e.board();
  const bare = parts().filter((x) => x !== '--nothing-waits');
  const card = work(e, 'a page', ['--c', '[owner] I like it', '--tag', 'rel']);
  e.ok(['tag', 'rel', '--title', 'Release 1', '--c', '[owner] it ships', '--words', 'w']);
  e.ok(['ask', 'Is the page right?', ...bare, '--scope', 'once', '--act', `1 tick ${card}`]);
  e.ok(['ask', 'Is the release right?', ...bare, '--scope', 'once', '--act', '1 tick tag:rel']);
  e.ok(['ask', 'Does the release ship?', ...bare, '--tag', 'rel']);
  const asked = () => ['Is the page right?', 'Is the release right?', 'Does the release ship?'].filter((t) => e.ok(['owner']).includes(t));
  e.ok(['done', String(card), '--note', 'written']);
  e.ok(['see', String(card)], { env: { MINIONS_BY: 'someone' } });
  e.ok(['tick', String(card), '--words', 'ok']);
  assert.deepEqual(asked(), ['Is the release right?', 'Does the release ship?'], 'its cards are done, and its tick is still owed');
  e.ok(['tick', 'rel', '--words', 'ok']);
  assert.deepEqual(asked(), []);
}));

test('a default with cards of its own, asked while they are in work, sends the work back also through the owner', withEnv({ git: false }, (e) => {
  e.board();
  const no = work(e, 'a page');
  e.ok(['dispatch', String(no)]);
  e.ok(toLead('--default', 'a', '--blocks', String(no)));
  e.ok(toOwner({ options: ['a', 'b'] }));
  e.ok(['answer', 'Q1', 'asked the owner: Q2', '--same-as', '1']);
  assert.match(e.run(['answer', 'Q2', '--read', 'rule', '--words', 'b']).all, /names the option picked/);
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
  const cmd = e.state().matters.find((m) => m.kind === 'drift').cmd;
  const [ask, settle] = cmd.match(/: (minions ask .*), then (minions drift .*)$/).slice(1);
  assert.match(e.ok(printed(ask)), /^Q1 asked to the owner: holds nothing: what it is about was finished before it was asked$/m);
  assert.match(e.ok(['owner']), /The login page changed: keep the change\?/, 'it stands on his list although its card is done');
  assert.match(e.ok(printed(settle, { '<Q>': 'Q1', '<why, one line>': 'he sees it' })), /asked the owner as Q1/);
  e.ok(['answer', 'Q1', '--pick', '2', '--words', 'undo it']);
}));

test('a question about finished work is asked as any other, holds nothing and waits for his answer', withEnv({ git: false }, (e) => {
  e.board();
  const done = work(e, 'a finished page', ['--ref', 'jira:A-1']);
  e.ok(['done', String(done), '--note', 'written']);
  e.ok(['see', String(done)], { env: { MINIONS_BY: 'someone' } });
  const grown = work(e, 'a page that came from it', ['--from', String(done)]);
  const open = work(e, 'an open page');
  [String(done), 'jira:A-1'].forEach((blocks, i) => {
    let r;
    assert.equal(e.wrote(() => { r = e.run(['ask', `Which way ${i}?`, ...parts({ blocks })]); }), false, blocks);
    assert.match(e.ok(printed(tried(r))), /holds nothing: what it is about was finished before it was asked$/m, blocks);
    assert.equal(blocked(e, grown), false, 'nor does it hold what came from the finished work');
    assert.ok(e.ok(['owner']).includes(`Which way ${i}?`), 'it stands on his list');
    e.ok(['answer', `Q${i + 1}`, `form ${i}`, '--read', 'rule', '--words', `form ${i}`]);
    assert.ok(!e.ok(['owner']).includes(`Which way ${i}?`));
  });
  e.ok(['return', String(done), '--words', 'once more']);
  const brief = e.ok(['brief', `B${e.ok(['dispatch', String(done)]).match(/^B(\d+) open/m)[1]}`]);
  for (const said of ['form 0', 'form 1']) assert.ok(brief.includes(said), said);

  const neither = ['ask', 'Which way for the open one?', ...parts().filter((x) => x !== '--nothing-waits'), '--scope', `card:${open}`];
  const refused = e.run(neither);
  assert.match(refused.all, /does not say what happens meanwhile/);
  assert.match(e.ok(printed(tried(refused))), new RegExp(`holds card ${open}$`, 'm'));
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

test('a card or a tag an option acts on waits without being named again, and so do those the answer will hold for beside the cards given', withEnv({ git: false }, (e) => {
  e.board();
  const ask = (...more) => e.ok(['ask', 'Should that work be dropped?', ...parts().filter((x) => x !== '--nothing-waits'), ...more]);
  const other = work(e, 'another card');
  const cases = [
    (no) => ['--scope', 'once', '--act', `1 drop ${no}`],
    (no) => ['--scope', 'once', '--act', `1 drop ${no}`, '--blocks', String(other)],
    (no) => ['--scope', 'once', '--act', `1 drop ${no}`, '--blocks', 'jira:NO-9'],
    (no, tag) => ['--scope', 'once', '--act', `1 put away tag:${tag}`],
    (no) => ['--scope', `card:${no}`, '--blocks', String(other)],
    (no, tag) => ['--scope', `tag:${tag}`, '--blocks', String(other)],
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
  e.ok(['ask', 'What of pull request #1?', '--scope', 'once', '--words', 'ask me about it']);
  e.ok(['answer', 'Q1', 'merge it', '--read', 'rule', '--words', 'merge it']);
  e.ok(printed(tried(e.run(cases[0])), { '<cards or references>': String(no) }));
  assert.equal(blocked(e, no), true);
  e.ok(['answer', 'Q2', 'gold', '--read', 'rule', '--words', 'gold']);

  e.ok([...said, '--option', 'keep it', '--option', 'drop it', '--meanwhile', '1', '--allowed-by', SENTENCE]);
  assert.equal(blocked(e, no), false);
  e.ok(['dispatch', String(no)]);
  assert.match(e.ok(['answer', 'Q3', '--pick', '2', '--words', 'drop it']), /B1 .* held, back to its worker/, 'the work that went on is found by the card its words name');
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
  const board = e.owner();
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
  e.ok(['answer', 'Q3', 'the first', '--read', 'rule', '--words', 'the first']);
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
