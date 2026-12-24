import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, makeRepo, commitFile, wtOf } from '../board.mjs';
import { commit, letPush, world } from '../sync-kit.mjs';
import { asked, boardOn, callOf, inProcess, say, told } from '../Say kit.mjs';

const PLAIN = 'Without it you lose an afternoon.';

const filed = (e, args, opts) => Number(e.ok(['add', ...args], opts).match(/^(?:filed )?(\d+) /m)[1]);
const matter = (e, title) => filed(e, [title, '--result', 'record', '--c', '[see] ok', '--plain', PLAIN]);
const proposed = (e, title, from) => filed(e, [title, '--kind', 'requirement', '--from', String(from), '--c', '[see] it holds', '--plain', PLAIN]);
const waiting = (e) => e.json(['owner']).waits;
const item = (e, name) => waiting(e).find((w) => w.item === String(name));
const show = (e, no) => e.json(['show', String(no)]);
const codes = (w) => w.shown.options.map((o) => o.code);

test('owner and the session start name each item the same way, and the answers owner prints are numbered as the options are, so "<name>: <n>" from him is his pick of option n', withEnv({}, (e) => {
  e.board('g');
  const top = e.leaf('it sends mail', '[see] ok');
  const tidy = matter(e, 'tidy the shelf');
  const news = proposed(e, 'it sends news', top);
  const list = e.json(['owner', '--json']).waits;
  const names = list.map((w) => w.item);
  assert.deepEqual(names.toSorted(), [String(tidy), String(news)].toSorted());
  const out = e.ok(['owner']);
  for (const n of names) assert.ok(out.includes(`he answers an agent with: ${n}: 1 · ${n}: 2 · ${n}: 3`), out);
  assert.deepEqual(codes(item(e, tidy)), ['take', 'put_away', 'drop']);
  assert.deepEqual(codes(item(e, news)), ['approve', 'put_away', 'drop']);
  assert.ok(out.includes(`If you say "1", it goes into the work that is ready to start.`), out);
}));

test('say takes a matter and a proposed requirement with the act of the picked option, tells what still waits, and gives a repeated call the answer the act keeps', withEnv({}, (e) => {
  e.board('g');
  const m = boardOn(e);
  const top = e.leaf('it sends mail', '[see] ok');
  const things = [matter(e, 'tidy the shelf'), matter(e, 'paint the door'), matter(e, 'sweep the floor'), proposed(e, 'it sends news', top), proposed(e, 'it sends offers', top), proposed(e, 'it sends bills', top)];
  const seen = things.map((n) => item(e, n));
  const picks = [1, 2, 3, 1, 2, 3];
  const first = seen.map((w, i) => say(m, w, picks[i]));
  assert.deepEqual(first.map((r) => [r.exit, r.said.pick, r.said.ends]), [[0, 1, true], [0, 2, false], [0, 3, true], [0, 1, true], [0, 2, false], [0, 3, true]]);
  assert.deepEqual(waiting(e).map((w) => [w.item, w.now.later.person, w.now.later.until]), [things[1], things[4]].map((n) => [String(n), 'Anna Nowak', null]), 'what he put away stays, as put off');
  assert.deepEqual(things.map((n) => show(e, n).column), ['ready', 'parked', 'dropped', 'agreed', 'parked', 'dropped']);
  e.ok(['edit', String(things[0]), '--title', 'tidy the top shelf', '--words', 'w']);
  seen.forEach((w, i) => {
    let again;
    assert.equal(e.wrote(() => { again = say(m, w, picks[i]); }), false, w.item);
    assert.deepEqual([again.code, again.said], ['answered', first[i].said], w.item);
  });
}));

test('say refuses a matter that reads otherwise than in the print, and accept refuses the mark of a text he did not read', withEnv({}, (e) => {
  e.board('g');
  const m = boardOn(e);
  const tidy = matter(e, 'tidy the shelf');
  const seen = item(e, tidy);
  const mark = seen.shown.options[0].act[1].split('@')[1];
  e.ok(['edit', String(tidy), '--title', 'tidy every shelf']);
  let refused;
  assert.equal(e.wrote(() => { refused = say(m, seen, 1); }), false);
  assert.deepEqual([refused.code, refused.said, refused.waits.shown.text], ['changed', null, 'tidy every shelf']);
  let run;
  assert.equal(e.wrote(() => { run = e.run(['accept', String(tidy), '--read', mark, '--words', `${tidy}: 1`]); }), false);
  assert.match(run.all, new RegExp(`card ${tidy} does not read as he read it`));
  const now = item(e, tidy).shown.options[0].act[1].split('@')[1];
  assert.ok(e.ok(['owner']).includes(`accept ${tidy} --read ${now} --words`));
  e.ok(['accept', String(tidy), '--read', now, '--words', `${tidy}: 1`]);
  assert.equal(show(e, tidy).column, 'ready');
  const after = say(m, item(e, tidy) ?? refused.waits, 1);
  assert.deepEqual([after.code, after.said.pick, after.said.person], ['answered', 1, null]);
}));

test('a task he takes is told as answered and still waiting, what follows stands under Done, and a text an agent withdrew is gone', withEnv({}, (e) => {
  e.board('g');
  const m = boardOn(e);
  const sign = filed(e, ['sign the form', '--for', 'owner', '--plain', PLAIN, '--why', 'only you can', '--parts', '-'], { input: '{"leads":"The export starts."}' });
  const proposedTask = item(e, sign);
  assert.deepEqual(proposedTask.shown.options.map((o) => o.leads), ['It becomes your task.', 'The card is dropped.']);
  const took = say(m, proposedTask, 1);
  assert.deepEqual([took.exit, took.said.pick, took.said.ends, took.said.print], [0, 1, false, proposedTask.print]);
  assert.deepEqual([say(m, proposedTask, 1).code, say(m, proposedTask, 1).said], ['answered', took.said]);
  const mine = item(e, sign);
  assert.deepEqual([codes(mine), mine.shown.options[0].leads], [['done', 'not_mine'], 'The export starts.']);

  const held = e.matter('announce it', ['--plain', PLAIN]);
  e.ok(['duty', 'add', String(held), 'It is out.', '--place', 'the channel', '--to', 'the team']);
  const text = item(e, 'O1');
  e.ok(['duty', 'skip', 'O1', '--why', 'nobody asks for it any more']);
  const gone = say(m, text, 2);
  assert.deepEqual([gone.code, gone.said], ['gone', null]);
}));

test('a proposed requirement, filed by a finding or with add, says that his yes agrees the text and cards can be cut from it, and a matter and an idea keep their own sentences', withEnv({}, (e) => {
  e.board('g');
  const top = e.leaf('it sends mail', '[see] ok');
  const tidy = matter(e, 'tidy the shelf');
  const news = proposed(e, 'it sends news', top);
  const page = e.card('the page', '[see] ok');
  const wt = wtOf(e.ok(['dispatch', String(page)]));
  commitFile(wt, 'p.txt', 'p\n', `${page}: page`);
  e.ok(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { [page]: 'done' }, found: [{ requirement: top, title: 'it sends offers', plain: PLAIN, criteria: ['[see] it holds'] }] }) });
  const idea = filed(e, ['a calendar', '--kind', 'idea', '--result', 'record', '--c', '[see] ok', '--plain', PLAIN]);
  const found = e.json(['list', 'cards']).cards.find((c) => c.title === 'it sends offers');
  assert.equal(found.kind, 'requirement');
  assert.equal(item(e, found.no), undefined, 'a requirement a finding proposed waits on the list of findings, so no sentence of an answer is said of it');
  const { shown } = item(e, news);
  assert.deepEqual([codes(item(e, news))[0], shown.options[0].leads], ['approve', 'It is agreed, and cards can be cut from it.']);
  const told = e.ok(['owner']);
  assert.equal(told.match(/A proposed requirement, not agreed yet/g).length, 1, told);
  assert.ok(e.ok(['next']).includes(`${news} proposed requirement "`), 'the list by name calls it a proposed requirement');
  for (const no of [tidy, idea]) assert.equal(item(e, no).shown.options[0].leads, 'It goes into the work that is ready to start.', String(no));
}));

test('the document and the criteria stand in what he is shown and in the list in the chat, and a document edited after he was shown it refuses his yes', withEnv({}, (e) => {
  e.board('g');
  const m = boardOn(e);
  const top = e.leaf('it sends mail', '[see] ok');
  fs.writeFileSync(path.join(e.dir, 'd.md'), 'Only to people who asked for it.');
  const news = filed(e, ['it sends news', '--kind', 'requirement', '--from', String(top), '--c', '[see] it holds', '--plain', PLAIN, '--doc', 'd.md']);
  const seen = item(e, news);
  assert.deepEqual(seen.shown.approves, { title: 'it sends news', plain: PLAIN, criteria: [{ by: 'see', check: null, text: 'it holds' }], doc: 'Only to people who asked for it.' });
  const list = e.ok(['owner']);
  assert.ok(list.includes('done when: it holds') && list.includes('Only to people who asked for it.'), list);
  fs.writeFileSync(path.join(e.dir, 'd.md'), 'To everybody, asked or not.');
  e.ok(['edit', String(news), '--doc', 'd.md']);
  const refused = say(m, seen, 1);
  assert.deepEqual([refused.code, show(e, news).column], ['changed', 'ideas']);
  assert.equal(e.run(['accept', String(news), '--read', seen.shown.options[0].act[1].split('@')[1], '--words', 'yes']).code, 1);
}));

test('a requirement edited on a computer that is away and approved in the earlier text on another waits for his yes again, and next says why', withEnv({ git: false }, (e) => {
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
  const top = one.ok(['add', 'the shop', '--kind', 'requirement', '--plain', 'The shop sells.', '--words', 'yes']).match(/(\d[\w-]*)/)[1];
  const q = one.ok(['add', 'it sends news', '--kind', 'requirement', '--from', top, '--plain', 'People hear of new things.', '--c', '[see] ok']).match(/^(?:filed )?([\w-]+) /m)[1];
  one.ok(['sync']);
  two.ok(['sync']);
  fs.renameSync(w.origin, `${w.origin}.away`);
  one.run(['edit', q, '--plain', 'Everybody hears of new things.']);
  fs.renameSync(`${w.origin}.away`, w.origin);
  assert.equal(say(two, two.json(['owner']).waits.find((x) => x.item === q), 1).exit, 0);
  for (const m of [one, two, one, two]) m.run(['sync']);
  for (const m of [one, two]) {
    assert.match(m.ok(['show', q]), /for the owner: Everybody hears of new things\.[\s\S]*its text changed while he said yes to an earlier one/);
    assert.ok(m.ok(['next']).includes(`requirement ${q} waits for him again`));
    assert.equal(m.json(['owner']).waits.find((x) => x.item === q)?.shown.approves.plain, 'Everybody hears of new things.');
  }
}));

test('a yes to a matter or a requirement made at the same moment as an edit of it on one computer is seen by both', withEnv({}, async (e) => {
  e.board('g');
  const m = boardOn(e);
  const top = e.leaf('it sends mail', '[see] ok');
  for (const n of [1, 2, 3, 4, 5, 6]) {
    const thing = n % 2 ? matter(e, `tidy shelf ${n}`) : proposed(e, `it sends news of kind ${n}`, top);
    const call = callOf({ item: String(thing), print: item(e, thing).print }, 1);
    const [answer, edit] = await Promise.all([inProcess(e, m, call), inProcess(e, m, ['edit', String(thing), '--plain', `Without it you lose day ${n}.`])]);
    const said = told(answer);
    assert.equal(edit.code, 0, edit.all);
    if (said.code) {
      assert.equal(said.code, 'changed', answer.all);
      assert.equal(show(e, thing).column, 'ideas', answer.all);
    } else assert.equal(said.said.pick, 1, answer.all);
  }
}));

test('every kind that waits shows both the text that goes out and what his yes approves, null where one does not apply, and an answer to a question says that it ends it', withEnv({}, (e) => {
  e.board('g');
  const m = boardOn(e);
  const top = e.leaf('it sends mail', '[see] ok');
  const tidy = matter(e, 'tidy the shelf');
  const news = proposed(e, 'it sends news', top);
  const q = asked(m, 'Should the export leave out old orders?');
  const text = m.ok(['duty', 'add', String(tidy), 'Dear Anna, the price is 12.', '--place', 'e-mail', '--to', 'Anna Nowak']).match(/O\d+/)[0];
  const of = (name) => item(e, name).shown;
  assert.deepEqual([of(q.item).agree, of(q.item).approves, of(text).approves, of(tidy).agree, of(news).agree], [null, null, null, null, null]);
  assert.deepEqual(of(tidy).approves, { title: 'tidy the shelf', plain: PLAIN, criteria: [{ by: 'see', check: null, text: 'ok' }], doc: null });
  assert.equal(say(m, item(e, q.item), 1).said.ends, true);
}));
