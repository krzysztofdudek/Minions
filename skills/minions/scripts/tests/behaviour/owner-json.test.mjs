import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, commitFile, git, wtOf } from '../board.mjs';
import { jargonProblem } from '../../lib/plain.mjs';
import { printOf } from '../../lib/print.mjs';
import { PRESENT } from '../sync-kit.mjs';

const PLAIN = 'Without it you lose an afternoon.';
const NEW = 'The mail goes out at night, so nobody waits for it.';

const answer = (e) => e.json(['owner']);
const waits = (e) => answer(e).waits;
const item = (e, name) => waits(e).find((w) => w.item === String(name));
const filed = (e, args) => Number(e.ok(['add', ...args]).match(/^(\d+) /m)[1]);
const matter = (e, title, flags = []) => filed(e, [title, '--result', 'record', '--c', '[see] ok', '--plain', PLAIN, '--by', 'agentA', ...flags]);
const task = (e, title) => filed(e, [title, '--for', 'owner', '--plain', PLAIN, '--why', 'the slip', '--by', 'agentA']);
const codes = (w) => w.shown.options.map((o) => o.code);
const bare = (act) => act?.map((x) => x.replace(/@[0-9a-f]{8}$/, '@'));
const printed = (e, w) => printOf(answer(e).board.key, w.item, w.kind, w.since, w.shown);

const asking = (e, data, flags) => {
  fs.writeFileSync(path.join(e.dir, 'q.json'), JSON.stringify(data));
  return e.ok(['ask', '--file', 'q.json', ...flags]);
};
const whole = () => ({
  short: 'Old orders', text: 'Should the export leave out old orders?', context: 'The export reads every order.', details: 'The export is one long read of every order there is, and the oldest ones are opened by almost nobody any more.',
  options: [{ choice: 'Leave them out', leads: 'The export is quick.', recommended: 'Nobody asked for them.', preview: [['time', 'short']] }, { choice: 'Keep them', leads: 'The export stays slow.' }],
  links: ['https://example.com/export'], weight: 2, stands: 'One piece waits.', stands_short: 'the export', meanwhile: 'The rest goes on.', without: 'It stays slow.', by: '2090-01-31T10:00+01:00', permanent: true,
});

// a pull request of one card that only the owner can merge
function pullRequest(e) {
  const origin = path.join(e.base, 'origin.git');
  git(e.base, 'clone', '-q', '--bare', e.dir, origin);
  git(e.dir, 'remote', 'add', 'origin', origin);
  git(e.dir, 'fetch', '-q', 'origin');
  e.board('the goal', ['--words', 'go', '--local', ...e.passing()]);
  e.ok(['set', 'deliver', 'pr', '--words', 'w']);
  const page = e.card('a page', '[run] green');
  const wt = wtOf(e.ok(['dispatch', String(page)]));
  commitFile(wt, 'page.txt', 'the page\n', `${page}: page`);
  e.ok(['report', 'B1', '--done', 'all'], { cwd: wt });
  e.ok(['pr', 'B1', 'https://forge.example/pull/1']);
  e.ok(['pr', 'B1', '--seen', '--gates', 'green', '--mergeable', 'yes']);
  return page;
}

test('owner --json gives a question with every part its asker wrote, what each option runs with the mark of the text it is about, whom the answer reaches and what waits for it, each field there and empty as null, and the print of it', withEnv({ git: false }, (e) => {
  e.board('g');
  const page = e.matter('the export page', ['--c', '[see] ok']);
  const slow = e.matter('the slow export', ['--c', '[see] ok']);
  fs.writeFileSync(path.join(e.dir, 'shot.png'), 'x');
  e.ok(['exhibit', String(page), 'shot.png', '--caption', 'the page today']);
  const q = whole();
  asking(e, { ...q, files: [`${page}/shot.png`] }, ['--blocks', String(page), '--act', `1 drop ${slow}`]);

  const got = answer(e);
  assert.deepEqual([got.form, got.board.name, Object.keys(got)], [1, path.basename(e.dir), ['form', 'at', 'board', 'waits']]);
  const [w] = got.waits;
  assert.deepEqual([w.item, w.kind, w.asks, w.for, w.instead], ['Q1', 'question', null, null, null]);
  const [first, second] = w.shown.options;
  assert.match(first.act[1], new RegExp(`^${slow}@[0-9a-f]{8}$`));
  assert.deepEqual({ ...w.shown, options: null, files: null }, {
    short: q.short, text: q.text, context: q.context, details: q.details, options: null, reach: { scopes: [[`card:${page},${slow}`]], says: `cards ${page}, ${slow}` }, agree: null, approves: null, steps: null, files: null, links: q.links,
    weight: 2, stands: q.stands, stands_short: q.stands_short, meanwhile: q.meanwhile, without: q.without, permanent: true, by: q.by,
  });
  assert.deepEqual({ ...first, act: bare(first.act) }, { choice: 'Leave them out', code: null, leads: 'The export is quick.', act: ['drop', `${slow}@`], does: `drops card ${slow} (the slow export)`, recommended: 'Nobody asked for them.', preview: [['time', 'short']] });
  assert.deepEqual(second, { choice: 'Keep them', code: null, leads: 'The export stays slow.', act: null, does: null, recommended: null, preview: null });
  assert.deepEqual(w.shown.files, [{ sha256: '2d711642b726b04401627ca9fbac32f5c8530fb1903cc4db02258717921a4881', bytes: 1, type: 'image/png', name: 'shot.png', says: 'the page today', goes_out: false }]);
  assert.deepEqual(w.now, { holds: [{ card: String(page), title: 'the export page' }, { card: String(slow), title: 'the slow export' }], later: null });
  assert.equal(w.print, printed(e, w));
}));

test('the print changes when anything he is shown changes, the text an option acts on included, and stays when a card the question only holds is rewritten, another comes under its tag, or he puts it off', withEnv({ git: false }, (e) => {
  e.board('g');
  e.matter('the first page', ['--c', '[see] ok', '--tag', 'pages']);
  const slow = e.matter('the slow export', ['--c', '[see] ok']);
  const q = whole();
  asking(e, q, ['--blocks', 'tag:pages', '--act', `1 drop ${slow}`]);
  const print = () => item(e, 'Q1').print;
  const before = print();
  const second = e.matter('the second page', ['--c', '[see] ok', '--tag', 'pages']);
  e.ok(['edit', String(second), '--title', 'the second page, in colour', '--words', 'w']);
  assert.equal(item(e, 'Q1').now.holds.length, 3);
  e.ok(['later', 'Q1', '--until', '2999-01-01', '--words', 'not now']);
  assert.deepEqual({ ...item(e, 'Q1').now.later, since: null }, { person: null, until: '2999-01-01', since: null, why: 'not now' });
  assert.equal(print(), before);
  e.ok(['edit', String(slow), '--add-c', '[see] it takes a second', '--words', 'w']);
  assert.notEqual(print(), before);
  asking(e, { ...q, text: 'Should the mail leave out old orders?' }, ['--scope', 'once', '--nothing-waits']);
  assert.deepEqual(item(e, 'Q2').shown.reach, { scopes: [['once']], says: 'nothing beyond this question' });
}));

test('owner --json lists what waits on him in the order of his list, each kind with the options the tool writes and what each runs, and last what he put off', withEnv({}, (e) => {
  e.board('g');
  e.leaf('it sends invoices');
  const proposed = filed(e, ['it sends reminders', '--kind', 'requirement', '--from', '1', '--c', '[see] ok', '--plain', 'It reminds them.']);
  const tidy = matter(e, 'tidy the shelf');
  const sign = task(e, 'sign the paper');
  const taken = task(e, 'call the bank');
  e.ok(['accept', String(taken), '--words', 'mine']);
  const held = e.matter('announce it', ['--after', String(sign), '--plain', PLAIN]);
  e.ok(['duty', 'add', String(held), 'The release is out.', '--place', 'the channel', '--to', 'the team']);
  asking(e, whole(), ['--scope', 'once', '--nothing-waits']);
  e.ok(['edit', '2', '--plain', 'It sends them at night.', '--with', String(filed(e, ['--under', '2.1', '--again', '--by', 'agentA']))]);
  e.ok(['prune', '2', 'reminders by post', '--why', 'nobody reads them']);
  e.ok(['later', String(taken), '--until', '2999-01-01', '--words', 'not now']);

  const all = waits(e);
  const list = e.ok(['owner']);
  const at = all.slice(0, -1).map((w) => list.search(new RegExp(`^\\d+\\. ${w.item}\\b`, 'm')));
  assert.ok(at.every((x, i) => x >= 0 && (!i || x > at[i - 1])), list);
  assert.equal(all[0].item, String(sign), 'the task that holds a card stands first');
  assert.deepEqual([all.at(-1).item, all.at(-1).now.later.until], [String(taken), '2999-01-01']);
  const form = Object.fromEntries(all.map((w) => [w.item, [w.kind, ...w.shown.options.map((o) => [o.code, ...(bare(o.act) ?? [])].join(' '))]]));
  assert.deepEqual(form, {
    Q1: ['question', '', ''],
    [proposed]: ['requirement', `approve agree ${proposed}@`, `put_away put away ${proposed}@`, `drop drop ${proposed}@`],
    [tidy]: ['idea', `take accept ${tidy}@`, `put_away put away ${tidy}@`, `drop drop ${tidy}@`],
    [sign]: ['task', `take accept ${sign}@`, `not_mine drop ${sign}@`],
    [taken]: ['task', `done done ${taken}@`, `not_mine drop ${taken}@`],
    O1: ['text', 'approve agree O1@', 'drop drop O1@'],
    C1: ['change', 'approve agree C1@', 'not_yet later C1', 'drop drop C1@'],
    X1: ['pruning', 'approve agree X1@', 'not_yet later X1', 'drop drop X1@'],
  });
  const text = item(e, 'O1').shown;
  assert.deepEqual(text.agree, { text: 'The release is out.', place: 'the channel', to: 'the team' });
  assert.ok(e.ok(['owner']).includes(`--read ${text.options[0].act[1].split('@')[1]} `), 'his yes in the chat names the same mark');
  for (const w of all) assert.equal(w.print, printed(e, w), w.item);
}));

test('a proposal, a change above, a pull request to merge and a matter are told in owner --json in sentences that say what it is, what changed and what each answer does, with no number, label or file name', withEnv({}, (e) => {
  const page = pullRequest(e);
  const told = [
    matter(e, 'B12 breaks views.mjs in card 7', ['--why', 'see card 7 and views.mjs']),
    matter(e, 'send the mail at night', ['--why', 'it is quiet then']),
    filed(e, ['requirement 2 reads the orders', '--kind', 'requirement', '--from', '1', '--c', '[see] lib/a.mjs holds', '--plain', 'It reads the orders.']),
  ];
  e.ok(['edit', String(page - 1), '--plain', NEW, '--with', String(filed(e, ['--under', `${page - 1}.1`, '--again', '--by', 'agentA']))]);
  const all = waits(e);
  assert.deepEqual(all.map((w) => w.kind).sort(), ['change', 'idea', 'idea', 'merge', 'requirement']);
  for (const w of all) {
    const said = [w.shown.short, w.shown.text, w.shown.context, ...w.shown.options.flatMap((o) => [o.choice, o.leads, o.does])];
    for (const s of said) {
      assert.ok(s, `${w.item} says nothing`);
      assert.equal(jargonProblem(s), null, s);
      assert.doesNotMatch(s, /\d/, s);
    }
  }
  assert.equal(item(e, told[0]).shown.text, PLAIN);
  assert.equal(item(e, told[0]).shown.context, PLAIN);
  assert.deepEqual([item(e, told[1]).shown.text, item(e, told[1]).shown.context], ['send the mail at night', `${PLAIN}\n\nit is quiet then`]);
  const change = item(e, 'C1').shown.context;
  assert.ok(change.includes('a page.') && change.includes(`It would read: ${NEW}`) && change.includes('what you agreed holds'), change);
  const merge = item(e, 'B1');
  assert.deepEqual([codes(merge), merge.shown.options[0].act, merge.shown.links], [['not_yet'], ['later', 'B1'], ['https://forge.example/pull/1']]);
  assert.match(merge.shown.context, /ready for you to merge.*Its checks passed/);
  e.clock.shift(60 * 60 * 1000);
  e.ok(['pr', 'B1', '--seen', '--gates', 'green', '--mergeable', 'yes']);
  assert.equal(item(e, 'B1').print, merge.print, 'another look that finds it as it was changes nothing he sees');
}));

test('an option that would act on a computer, and one that lets work in and agrees requirements at once, are refused when the question is asked, with what may stand there', withEnv({}, (e) => {
  e.board('g');
  const leaf = filed(e, ['it sends reminders', '--kind', 'requirement', '--c', '[see] ok', '--plain', 'It reminds them.']);
  const tidy = matter(e, 'tidy the shelf');
  const refused = (act) => {
    fs.writeFileSync(path.join(e.dir, 'q.json'), JSON.stringify(whole()));
    let r;
    assert.equal(e.wrote(() => { r = e.run(['ask', '--file', 'q.json', '--scope', 'once', '--act', act]); }), false);
    assert.equal(r.code, 1);
    return r.all;
  };
  for (const act of ['1 engine on', '1 run fast', '1 stop']) assert.match(refused(act), /is not one of the acts; an option may name one act: accept <cards>.*every act changes the board and nothing else/, act);
  assert.match(refused(`1 accept ${tidy},${leaf}`), new RegExp(`an option is one act: give one option accept ${tidy} and another accept ${leaf}`));
}));

test('a matter, a task and a text that come back to him unchanged wait as new requests with prints of their own', withEnv({ git: false }, (e) => {
  e.board('g');
  const tidy = matter(e, 'tidy the shelf');
  const held = e.matter('announce it', ['--plain', PLAIN]);
  e.ok(['duty', 'add', String(held), 'It is out.', '--place', 'the channel', '--to', 'the team']);
  const before = [item(e, tidy).print, item(e, 'O1').print];
  e.clock.shift(60 * 60 * 1000);
  e.ok(['defer', String(tidy), '--why', 'w', '--words', 'not now']);
  assert.equal(item(e, tidy).print, before[0], 'what he put away waits as it did');
  e.ok(['reopen', String(tidy), '--why', 'w', '--words', 'again']);
  e.ok(['duty', 'edit', 'O1', 'It was out.']);
  e.ok(['duty', 'edit', 'O1', 'It is out.']);
  const after = [item(e, tidy), item(e, 'O1')];
  assert.deepEqual(after.map((w) => w.shown.text), ['tidy the shelf', 'announce it']);
  after.forEach((w, i) => assert.notEqual(w.print, before[i]));
}));

test('a board keeps its key when it is shared, and owner --json says when this computer last saw the shared record, also after a sync that failed', withEnv({ git: false }, (e) => {
  const origin = path.join(e.base, 'origin.git');
  const top = path.join(e.base, 'workspace');
  const at = { cwd: path.join(top, 'Topics', 'Shop') };
  fs.mkdirSync(at.cwd, { recursive: true });
  git(e.base, 'init', '-q', '--bare', origin);
  git(e.base, 'init', '-q', top);
  e.board('g', ['--local'], at);
  const board = () => e.json(['owner'], at);
  const before = board();
  assert.equal(before.board.name, 'Shop');
  assert.match(before.at, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);
  git(top, 'remote', 'add', 'origin', origin);
  e.ok(['share', '--words', 'share it'], at);
  // a board of the new form is sent as it is shared, and then this computer has seen it there
  assert.deepEqual([board().at === null, board().board], [!PRESENT, before.board]);
  git(top, 'add', '--', 'Topics');
  git(top, 'commit', '-q', '-m', 'the board');
  e.ok(['sync'], at);
  const seen = board().at;
  assert.ok(seen);
  fs.renameSync(origin, `${origin}.away`);
  e.clock.shift(60 * 60 * 1000);
  for (let i = 0; i < 2; i++) assert.notEqual(e.run(['sync'], at).code, 0);
  assert.equal(board().at, seen);
}));

test("owner --json names the lead to tell of the answer by the title of its thread that this computer keeps, null while none is known, and another title leaves every print as it was", withEnv({ git: false }, (e) => {
  e.board('g');
  const page = matter(e, 'the export page');
  asking(e, whole(), ['--blocks', String(page)]);
  task(e, 'pay the bill');
  const lead = (kept) => fs.writeFileSync(path.join(e.dir, '.minions', 'local', 'lead-thread.json'), JSON.stringify(kept));
  const before = waits(e);
  const prints = before.map((w) => w.print);
  assert.deepEqual(before.map((w) => w.asks), [null, null, null]);
  for (const [kept, title] of [[{ thread: 't1' }, null], [{ thread: 't1', title: 'Shop • Lead' }, 'Shop • Lead'], [{ thread: 't2', title: 'Shop • New lead' }, 'Shop • New lead'], [{ thread: null }, null]]) {
    lead(kept);
    const now = waits(e);
    assert.deepEqual(now.map((w) => w.asks), [title, title, title]);
    assert.deepEqual(now.map((w) => w.print), prints);
  }
}));
