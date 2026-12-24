import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from '../board.mjs';
import { withEnv as older } from '../helpers.mjs';
import { boardOn, say } from '../Say kit.mjs';

const PLAIN = 'Without it you lose an afternoon.';
const LATER = 'Bills go out at night, so nobody waits for them.';

const filed = (e, args) => Number(e.ok(['add', ...args]).match(/^(?:filed )?(\d+)\b/m)[1]);
const agreed = (e, title, more = []) => filed(e, [title, '--kind', 'requirement', '--plain', PLAIN, '--c', '[see] it holds', ...more, '--words', 'yes']);
const waits = (e) => e.json(['owner']).waits;
const item = (e, name) => waits(e).find((w) => w.item === String(name));
const show = (e, name) => e.json(['show', String(name)]);
const codes = (w) => w.shown.options.map((o) => o.code);
const change = (e, args) => {
  const name = e.ok(args).match(/^(C\d+) (?:proposed|filed)/m)[1];
  const left = show(e, name).account.filter((x) => !x.answer).map((x) => String(x.candidate));
  if (left.length) e.ok(['change', 'account', name, ...left, '--as', 'untouched', '--why', 'the same promise']);
  return name;
};
const moves = (e) => e.ok(['next']).split('\n');

test('a change or a pruning whose base moved leaves his list, next tells the lead to propose it anew with the command, say answers its old print with gone, and the board refuses a yes to it', withEnv({}, (e) => {
  e.board('g');
  const m = boardOn(e);
  const shop = agreed(e, 'the shop');
  const [bills, notes, news, offers, mail] = ['bills', 'notes', 'news', 'offers', 'mail'].map((x) => agreed(e, `it sends ${x}`, ['--from', String(shop)]));
  for (const above of [bills, notes]) agreed(e, `a leaf under ${above}`, ['--from', String(above)]);
  const [page, desk, shelf] = ['the page', 'the desk', 'the shelf'].map((x) => e.card(x, '[see] ok'));
  e.ok(['decide', 'Bills are in euro.', '--scope', 'all', '--words', 'in euro']);
  e.ok(['prune', String(shop), 'letters by post', '--why', 'none are sent', '--words', 'none']);
  const said = (args) => change(e, args);
  const first = said(['edit', String(bills), '--plain', LATER]);
  const lost = {
    reworded: [said(['edit', String(bills), '--title', 'it sends short bills']), (x) => ['change', 'apply', x], `requirement ${bills} changed since`],
    dropped: [said(['edit', String(notes), '--plain', LATER]), (x) => ['change', 'apply', x], `requirement ${notes} is dropped`],
    ruled: [said(['decide', 'Bills are in dollars.', '--replaces', 'D1', '--scope', 'all']), (x) => ['change', 'apply', x], 'the rule it would change has ended since'],
    lifted: [said(['prune', 'lift', 'X1', '--why', 'they are sent now']), (x) => ['change', 'apply', x], 'X1 is lifted already'],
    travels: [said(['edit', String(news), '--plain', LATER, '--with', String(page)]), (x) => ['change', 'agree', x], `requirement ${news} is dropped`],
    again: [said(['edit', String(offers), '--replace-c', '[see] it holds at night', '--with', String(desk)]), (x) => ['change', 'agree', x], 'it is to be read again'],
    fresh: [said(['add', 'it sends receipts', '--kind', 'requirement', '--from', String(shop), '--plain', PLAIN, '--c', '[see] it holds', '--with', String(shelf)]), null, 'is dropped'],
  };
  e.ok(['prune', String(mail), 'mail by post', '--why', 'nobody reads it']);
  lost.pruned = ['X2', (x) => ['prune', x], `requirement ${mail} is dropped`];
  const seen = Object.fromEntries(Object.entries(lost).map(([kind, [name]]) => [kind, item(e, name)]));
  for (const [kind, w] of Object.entries(seen)) assert.equal(codes(w)[0], 'approve', kind);

  assert.equal(say(m, item(e, first), 1).exit, 0);
  const receipts = e.json(['list', 'cards']).cards.find((c) => c.title === 'it sends receipts').no;
  e.ok(['drop', [notes, news, mail, receipts].join(','), '--why', 'not now', '--words', 'not now']);
  e.ok(['overturn', 'D1', '--words', 'no']);
  e.ok(['prune', 'lift', 'X1', '--words', 'they are sent']);
  e.ok(['edit', String(offers), '--replace-c', '[see] it holds by day', '--words', 'by day']);

  assert.deepEqual(waits(e).map((w) => w.item), []);
  const told = moves(e);
  for (const [kind, [name, command, why]] of Object.entries(lost)) {
    const w = seen[kind];
    let answer;
    let chat = null;
    assert.equal(e.wrote(() => {
      answer = say(m, w, 1);
      if (command) chat = e.run([...command(name), '--words', 'yes']);
    }), false, kind);
    assert.deepEqual([answer.code, answer.said], ['gone', null], kind);
    if (chat) assert.notEqual(chat.code, 0, kind);
    const line = told.find((l) => l.includes(` ${name} cannot be `));
    assert.ok(line?.includes(why), `${kind}: ${line}`);
    assert.match(line, kind === 'again' ? new RegExp(`write it again .*→ minions edit ${offers} .*--in ${name}`) : new RegExp(`→ minions (?:change|prune) drop ${name} --why "`), kind);
  }

  // proposed again on the text in force, it is his to answer; and what was dropped with its requirement comes back with it
  const anew = change(e, ['edit', String(bills), '--title', 'it sends short bills']);
  assert.equal(say(m, item(e, anew), 1).exit, 0);
  assert.deepEqual([show(e, bills).title, show(e, bills).plain], ['it sends short bills', LATER]);
  e.ok(['reopen', String(mail), '--words', 'after all']);
  assert.equal(say(m, item(e, 'X2'), 1).exit, 0);
}));

test('of a rule that changes says tells whom it holds for, until when and whether it stands above the others, as it holds now and as it would, also when its sentence stays', withEnv({}, (e) => {
  e.board('g');
  const rule = (args, words = ['--words', 'yes']) => e.ok(['decide', ...args, ...words]);
  const proposed = (args) => item(e, change(e, args)).shown.approves.parts[0];
  rule(['News on Friday.', '--scope', 'all', '--boundary']);
  const narrower = proposed(['decide', 'News on Friday.', '--scope', 'lead', '--replaces', 'D1']);
  assert.deepEqual([narrower.what, narrower.before, narrower.before.plain], ['rewords', narrower.after, 'News on Friday.']);
  assert.equal(narrower.says, 'Until now it held for everybody and above every other rule; from now on for the lead, no longer above the other rules.');
  assert.ok(e.ok(['owner']).includes(narrower.says));

  rule(['Offers on Monday.', '--scope', 'worker', '--until', '2099-01-01']);
  assert.equal(proposed(['decide', 'Offers on Monday.', '--scope', 'worker', '--until', '2099-02-01', '--replaces', 'D2']).says, 'Until now it held for every worker, until 2099-01-01; from now on for every worker, until 2099-02-01.');
  assert.equal(proposed(['decide', 'Offers on Tuesday.', '--scope', 'worker', '--replaces', 'D2']).says, 'It holds for every worker. It holds until 2099-01-01.', 'what stays is told once');
  assert.equal(proposed(['overturn', 'D1']).says, 'Until now it held for everybody and above every other rule.');
  rule(['Bills in euro.', '--scope', 'reviewer']);
  assert.equal(proposed(['decide', 'One rule.', '--scope', 'all', '--replaces', 'D1', '--replaces', 'D3']).says,
    'Until now “News on Friday.” held for everybody and above every other rule. Until now “Bills in euro.” held for every reviewer. From now on for everybody, no longer above the other rules.');
}));

test('an own task he puts away stays in owner --json with since when and why, uncounted, and is answered from there', withEnv({}, (e) => {
  e.board('g');
  const m = boardOn(e);
  const own = (title, more = []) => filed(e, [title, '--for', 'owner', '--plain', PLAIN, ...more]);
  const taken = own('sign the contract', ['--words', 'mine']);
  const offered = own('call the bank', ['--why', 'the account is closed']);
  const seen = [taken, offered].map((no) => item(e, no));
  for (const no of [taken, offered]) e.ok(['defer', String(no), '--why', 'after the holidays', '--words', 'after the holidays']);
  for (const w of seen) {
    const now = item(e, w.item);
    assert.deepEqual([now.print, now.now.later.person, now.now.later.until, now.now.later.why], [w.print, null, null, 'after the holidays']);
    assert.ok(now.now.later.since);
  }
  assert.match(e.ok(['owner']), new RegExp(`^waiting on you: nothing[\\s\\S]*put off by you:[\\s\\S]*- ${taken} sign the contract · put away on `));
  const answers = seen.map((w) => say(m, w, 1));
  assert.deepEqual(answers.map((r) => [r.exit, r.said?.pick]), [[0, 1], [0, 1]], JSON.stringify(answers));
  assert.deepEqual([show(e, taken).column, show(e, offered).column, item(e, taken)], ['done', 'owner', undefined]);
  assert.equal(item(e, offered).now.later, null);
}));

test('a task of his with something still to go out is not offered as done until that is out or given up', withEnv({}, (e) => {
  e.board('g');
  const m = boardOn(e);
  const task = filed(e, ['send the letter', '--for', 'owner', '--plain', PLAIN, '--words', 'mine']);
  e.ok(['duty', 'add', String(task), 'We open at nine.', '--to', 'the customers', '--place', 'the door']);
  assert.deepEqual(codes(item(e, task)), ['not_mine']);
  assert.equal(say(m, waits(e).find((w) => w.kind === 'text'), 2).exit, 0);
  assert.deepEqual(codes(item(e, task)), ['done', 'not_mine']);
  assert.equal(say(m, item(e, task), 1).exit, 0);
}));

test('an idea that builds a change partly in the product is not offered to be dropped', older({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  const bills = agreed(e, 'it sends bills');
  const [page, desk] = ['the page', 'the desk'].map((x) => filed(e, [x, '--from', String(bills), '--c', '[see] ok', '--words', 'yes']));
  const idea = filed(e, ['a third way', '--kind', 'idea', '--from', String(bills), '--plain', PLAIN]);
  const name = change(e, ['edit', String(bills), '--replace-c', '[see] it holds at night', '--with', [page, desk, idea].join(',')]);
  assert.deepEqual(codes(item(e, idea)), ['take', 'put_away', 'drop']);
  e.ok(['change', 'agree', name, '--words', 'yes']);
  e.ok(['done', String(page), '--note', 'it is in', '--words', 'it is in']);
  assert.deepEqual(codes(item(e, idea)), ['take', 'put_away']);
}));

test('of two changes that cannot both hold as written the later one stays on his list without a yes to it, so he chooses which gives way', withEnv({}, (e) => {
  e.board('g');
  const m = boardOn(e);
  const bills = agreed(e, 'it sends bills');
  const [page, desk, shelf] = ['the page', 'the desk', 'the shelf'].map((x) => e.card(x, '[see] ok'));
  const reads = (words, more) => ['edit', String(bills), '--replace-c', `[see] it holds ${words}`, ...more];
  const first = change(e, reads('at night', ['--with', String(page)]));
  const second = change(e, reads('all night', ['--with', String(desk), '--onto', first]));
  const third = change(e, reads('all night long', ['--with', String(shelf), '--onto', second]));
  assert.equal(say(m, item(e, first), 3).exit, 0);
  assert.equal(item(e, second), undefined);
  e.ok(reads('every night', ['--in', second]));
  assert.deepEqual([codes(item(e, second)), codes(item(e, third))], [['approve', 'not_yet', 'drop'], ['not_yet', 'drop']]);
  assert.match(e.run(['change', 'agree', third, '--words', 'yes']).err, /it is to be read again/);
  assert.match(moves(e).find((l) => l.includes(`${third} cannot be agreed`)), new RegExp(`--in ${third}$`));
  assert.equal(say(m, item(e, third), 2).exit, 0);
  assert.equal(show(e, third).state, 'dropped');
}));
