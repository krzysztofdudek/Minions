import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, makeRepo } from '../board.mjs';
import { PRESENT, commit, letPush, world } from '../sync-kit.mjs';
import { boardOn, say } from '../Say kit.mjs';

const PLAIN = 'Without it you lose an afternoon.';
const LATER = 'Bills go out at night, so nobody waits for them.';
const HOLDS = [{ by: 'see', check: null, text: 'it holds' }];

const filed = (e, args) => Number(e.ok(['add', ...args]).match(/^(?:filed |C\d+ proposed: .*?requirement )?(\d+)\b/m)[1]);
const agreed = (e, title, more = []) => filed(e, [title, '--kind', 'requirement', '--plain', PLAIN, '--c', '[see] it holds', ...more, '--words', 'yes']);
const waiting = (e) => e.json(['owner']).waits;
const item = (e, name) => waiting(e).find((w) => w.item === String(name));
const show = (e, name) => e.json(['show', String(name)]);
const codes = (w) => w.shown.options.map((o) => o.code);
const pickOf = (w, code) => codes(w).indexOf(code) + 1;
const markOf = (w) => w.shown.options[0].act[1].split('@')[1];
const text = (title, plain = PLAIN) => ({ title, plain, criteria: HOLDS, doc: null });
const rule = (plain) => ({ title: null, plain, criteria: [], doc: null });

// one thing of each kind that changes what was agreed, each waiting for his yes
function board(e) {
  e.board('g');
  const shop = agreed(e, 'the shop');
  const bills = agreed(e, 'it sends bills', ['--from', String(shop)]);
  const news = agreed(e, 'it sends news', ['--from', String(shop)]);
  const offers = agreed(e, 'it sends offers', ['--from', String(news)]);
  const notes = agreed(e, 'it sends notes', ['--from', String(shop)]);
  agreed(e, 'it signs notes', ['--from', String(notes)]);
  const page = e.card('the page', '[see] ok');
  const mail = e.card('the mail', '[see] ok');
  e.ok(['decide', 'Bills are in euro.', '--scope', 'all', '--words', 'in euro']);
  e.ok(['prune', String(notes), 'notes by post', '--why', 'none are sold', '--words', 'none']);
  const change = (args) => e.ok(args).match(/^(C\d+) (?:proposed|filed)/m)[1];
  const above = change(['edit', String(notes), '--plain', LATER]);
  const ruled = change(['decide', 'Bills are in dollars.', '--replaces', 'D1', '--scope', 'all']);
  const lift = change(['prune', 'lift', 'X1', '--why', 'they are sold now']);
  const fresh = change(['add', 'it sends receipts', '--kind', 'requirement', '--from', String(shop), '--plain', PLAIN, '--c', '[see] it holds', '--with', String(page)]);
  const travels = change(['edit', String(bills), '--plain', LATER, '--with', String(mail)]);
  e.ok(['prune', String(offers), 'offers by post', '--why', 'nobody reads them']);
  e.ok(['prune', '--branch', String(news), 'the news', '--why', 'nobody reads it']);
  e.ok(['edit', String(shop), '--title', 'the shop, day and night', '--in', travels]);
  for (const c of [above, ruled, lift, fresh, travels]) {
    const left = show(e, c).account.filter((x) => !x.answer).map((x) => String(x.candidate));
    if (left.length) e.ok(['change', 'account', c, ...left, '--as', 'untouched', '--why', 'the same promise']);
  }
  const receipts = e.json(['list', 'cards']).cards.find((c) => c.title === 'it sends receipts').no;
  return { shop, bills, news, offers, notes, page, receipts, above, ruled, lift, fresh, travels, situation: 'X2', branch: 'X3' };
}
// in this order no answer moves what stands after it
const KINDS = ['above', 'ruled', 'lift', 'travels', 'fresh', 'situation', 'branch'];


const parts = (e, name) => item(e, name).shown.approves.parts;
const part = (what, of, title, before, after, says = null) => ({ what, of, title, before, after, says });

test('a change and a pruning show him every part his yes agrees, whole, and the list in the chat prints the same texts', withEnv({}, (e) => {
  const x = board(e);
  assert.deepEqual(parts(e, x.above), [part('rewords', 'requirement', 'it sends notes', text('it sends notes'), text('it sends notes', LATER))]);
  assert.deepEqual(parts(e, x.ruled), [part('rewords', 'rule', null, rule('Bills are in euro.'), rule('Bills are in dollars.'), 'It holds for everybody.')]);
  assert.deepEqual(parts(e, x.lift), [part('brings_back', 'requirement', 'it sends notes', text('it sends notes'), text('it sends notes'), 'What comes back: notes by post.')]);
  assert.deepEqual(parts(e, x.fresh), [part('adds', 'requirement', 'it sends receipts', null, text('it sends receipts'))]);
  assert.deepEqual(parts(e, x.travels), [
    part('rewords', 'requirement', 'it sends bills', text('it sends bills'), text('it sends bills', LATER)),
    part('rewords', 'requirement', 'the shop', text('the shop'), text('the shop, day and night')),
  ]);
  assert.deepEqual(parts(e, x.situation), [part('prunes', 'requirement', 'it sends offers', text('it sends offers'), text('it sends offers'), 'What is left out: offers by post. The reason: nobody reads them.')]);
  assert.deepEqual(parts(e, x.branch), [
    part('prunes', 'requirement', 'it sends news', text('it sends news'), null, 'What is left out: the news. The reason: nobody reads it.'),
    part('prunes', 'requirement', 'it sends offers', text('it sends offers'), null),
  ]);
  const list = e.ok(['owner']);
  for (const line of ['It rewords the requirement “the shop”:', 'It adds the requirement “it sends receipts”:', 'It leaves out of the product the requirement “it sends offers”:', '  the shop, day and night', '  Bills are in dollars.']) assert.ok(list.includes(line), `${line}\n${list}`);
  for (const kind of KINDS) {
    const w = item(e, x[kind]);
    assert.deepEqual(codes(w), ['approve', 'not_yet', 'drop'], kind);
    assert.ok(list.includes(`--read ${markOf(w)} --words`), kind);
    assert.ok(list.includes(`he answers an agent with: ${w.item}: 1 · ${w.item}: 2 · ${w.item}: 3`), kind);
  }
}));

test('say approves a change of each kind and a pruning with the act the board has for it, and a repeated call gets the answer that act keeps', withEnv({}, (e) => {
  const x = board(e);
  const m = boardOn(e);
  for (const kind of KINDS) {
    const w = item(e, x[kind]);
    const first = say(m, w, 1);
    assert.deepEqual([first.exit, first.said?.pick, first.said?.ends, first.said?.print, first.said?.person], [0, 1, true, w.print, 'Anna Nowak'], `${kind} ${JSON.stringify(first)}`);
    assert.equal(item(e, x[kind]), undefined, kind);
    let again;
    assert.equal(e.wrote(() => { again = say(m, w, 1); }), false, kind);
    assert.deepEqual([again.code, again.said], ['answered', first.said], kind);
    assert.deepEqual(say(m, w, 3).said, first.said, 'the first answer counts');
  }
  assert.equal(show(e, x.notes).plain, LATER);
  assert.ok(show(e, x.ruled).applied && show(e, x.lift).applied && show(e, x.travels).travels.agreed);
  assert.equal(show(e, x.receipts).column, 'agreed');
  assert.deepEqual([show(e, x.situation).inForce, show(e, x.branch).inForce], [true, true]);
  assert.deepEqual(e.json(['list', 'decisions']).decisions.map((d) => d.text), ['Bills are in dollars.']);
}));

test('say drops a change of each kind and a pruning, and each stays readable with its texts after that', withEnv({}, (e) => {
  const x = board(e);
  const m = boardOn(e);
  for (const kind of KINDS) {
    const w = item(e, x[kind]);
    const first = say(m, w, 3);
    assert.deepEqual([first.exit, first.said?.pick, first.said?.ends], [0, 3, true], `${kind} ${JSON.stringify(first)}`);
    assert.equal(item(e, x[kind]), undefined, kind);
    assert.deepEqual([say(m, w, 3).code, say(m, w, 3).said], ['answered', first.said], kind);
  }
  assert.deepEqual([show(e, x.bills).plain, show(e, x.notes).plain], [PLAIN, PLAIN]);
  const read = (name) => e.ok(['show', name]);
  for (const kind of ['above', 'travels']) assert.ok(read(x[kind]).includes(LATER), read(x[kind]));
  assert.ok(read(x.ruled).includes('Bills are in dollars.') && read(x.fresh).includes('it sends receipts'));
  assert.ok(read(x.situation).includes('offers by post') && read(x.branch).includes('the news'));
}));

test('a change and a pruning he puts off stay in owner --json with who, when and until when, and are answered from there', withEnv({}, (e) => {
  const x = board(e);
  const m = boardOn(e);
  for (const [name, pick] of [[x.above, 1], [x.travels, 3], [x.situation, 3], [x.fresh, 1]]) {
    const w = item(e, name);
    const off = say(m, w, 2);
    assert.deepEqual([off.exit, off.said?.pick, off.said?.ends], [0, 2, false], JSON.stringify(off));
    const now = item(e, name);
    assert.equal(now.print, w.print);
    assert.deepEqual([now.now.later.person, now.now.later.why], ['Anna Nowak', null]);
    assert.ok(now.now.later.until && now.now.later.since);
    assert.equal(waiting(e).at(-1).item, name, 'what he put off stands last');
    assert.deepEqual([say(m, w, 2).code, say(m, w, 2).said], ['answered', off.said]);
    const answer = say(m, w, pick);
    assert.deepEqual([answer.exit, answer.said?.pick, answer.said?.ends], [0, pick, true], JSON.stringify(answer));
    assert.equal(item(e, name), undefined);
  }
}));

test('a yes to a change or a pruning whose text moved since he was shown it is refused, by say and by the mark in the chat', withEnv({}, (e) => {
  const x = board(e);
  const m = boardOn(e);
  const [travels, fresh, branch] = [x.travels, x.fresh, x.branch].map((name) => item(e, name));
  e.ok(['edit', String(x.shop), '--title', 'the shop, always open', '--in', x.travels]);
  e.ok(['edit', String(x.receipts), '--plain', LATER]);
  e.ok(['edit', String(x.offers), '--plain', LATER, '--words', 'yes']);
  const commands = [[travels, ['change', 'agree', x.travels]], [fresh, ['accept', String(x.receipts)]], [branch, ['prune', x.branch]]];
  for (const [w, command] of commands) {
    let said;
    let chat;
    assert.equal(e.wrote(() => {
      said = say(m, w, 1);
      chat = e.run([...command, '--read', markOf(w), '--words', `${w.item}: 1`]);
    }), false, w.item);
    assert.deepEqual([said.code, said.said], ['changed', null], w.item);
    assert.match(chat.all, /does not read as he read it/, w.item);
  }
  for (const [w, command] of commands) e.ok([...command, '--read', markOf(item(e, w.item)), '--words', `${w.item}: 1`]);
  for (const [w] of commands) assert.equal(item(e, w.item), undefined);
}));

test('a yes given on one computer to a change and to a pruning that moved on another agrees nothing: both wait for him again, and next says why; so does an edit that comes after his yes from a computer that had not seen it', withEnv({ git: false }, (e) => {
  const w = world(e);
  const [one, two] = [w.one.m, w.two.m];
  letPush(one);
  for (const n of ['one', 'two']) {
    const shop = makeRepo(path.join(e.base, n, 'shop'));
    commit(shop, 'a.txt', 'a', 'a');
    w[n].m.ok(['repo', 'add', 'shop', shop]);
    if (n === 'one') one.ok(['set', 'product', 'shop', '--words', 'w']);
    for (const m of [one, two]) m.ok(['sync']);
  }
  const no = (out) => out.match(/^(?:filed )?([\w-]+) /m)[1];
  const top = no(one.ok(['add', 'the shop', '--kind', 'requirement', '--plain', PLAIN, '--words', 'yes']));
  const bills = no(one.ok(['add', 'it sends bills', '--kind', 'requirement', '--from', top, '--plain', PLAIN, '--c', '[see] ok', '--words', 'yes']));
  const news = no(one.ok(['add', 'it sends news', '--kind', 'requirement', '--from', top, '--plain', PLAIN, '--c', '[see] ok', '--words', 'yes']));
  const offers = no(one.ok(['add', 'it sends offers', '--kind', 'requirement', '--from', top, '--plain', PLAIN, '--c', '[see] ok', '--words', 'yes']));
  const card = no(one.ok(['add', '--under', `${bills}.1`, '--again', '--words', 'w']));
  const change = one.ok(['edit', bills, '--plain', LATER, '--add-c', '[see] it is quick', '--with', card]).match(/^(C[\w-]+) /m)[1];
  const pruning = one.ok(['prune', '--branch', news, 'the news', '--why', 'nobody reads it']).match(/^(X[\w-]+) /m)[1];
  one.ok(['sync']);
  two.ok(['sync']);
  const of = (m, name) => m.json(['owner']).waits.find((y) => y.item === name);
  const away = (acts) => {
    fs.renameSync(w.origin, `${w.origin}.away`);
    acts();
    fs.renameSync(`${w.origin}.away`, w.origin);
  };
  // the edit reaches the shared board first
  away(() => {
    one.run(['edit', news, '--plain', 'News of the week.', '--words', 'yes']);
    one.run(['edit', offers, '--plain', 'Offers go out at noon.', '--in', change]);
    two.run(['change', 'agree', change, '--read', markOf(of(two, change)), '--words', 'yes']);
    two.run(['prune', pruning, '--read', markOf(of(two, pruning)), '--words', 'yes']);
  });
  const synced = [one, two, one, two].map((m) => m.run(['sync']).all).join('\n');
  // the new form of the record takes no yes to another text in, and says so to who gave it
  if (PRESENT) assert.match(synced, /set aside, not on the board: change\.agree[\s\S]*set aside, not on the board: prune\.accept/);
  for (const m of [one, two]) {
    const next = m.ok(['next']);
    assert.equal(of(m, change)?.shown.approves.parts[1]?.after.plain, 'Offers go out at noon.');
    assert.equal(of(m, pruning)?.shown.approves.parts[0].before.plain, 'News of the week.');
    for (const name of [change, pruning]) assert.ok(next.includes(`${name} waits${PRESENT ? '' : ' for him again'}`), next);
  }

  // and an edit that reaches it after his yes, made on a computer that had not seen the yes
  away(() => one.run(['edit', offers, '--plain', 'Offers go out at night.', '--in', change]));
  assert.equal(say(two, of(two, change), 1).exit, 0);
  assert.equal(of(two, change), undefined);
  for (const m of [one, two, one, two]) m.run(['sync']);
  for (const m of [one, two]) assert.equal(of(m, change)?.shown.approves.parts[1].after.plain, 'Offers go out at night.');
}));
