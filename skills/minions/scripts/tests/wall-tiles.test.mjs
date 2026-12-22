import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { withEnv, script, parts, pagePiece } from './helpers.mjs';

const PAGE = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'page', 'index.html'), 'utf8').replace(/\r\n/g, '\n');
const words = ['--words', 'tak'];

// the wall's own code, run on a board's state outside a browser
function wall(st) {
  const code = PAGE.slice(PAGE.indexOf('const WL_PERIODS = '), PAGE.indexOf('const OPEN_RE = '));
  const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const cap = (s) => String(s).charAt(0).toUpperCase() + String(s).slice(1);
  const S = {};
  const storage = { getItem: () => 'day', setItem: () => {} };
  const pieces = ['itemName', 'itemTitle', 'buildModel', 'ownItem', 'stopItems', 'sessionLeads', 'viaWord', 'dayIntakeHtml'].filter((n) => !code.includes(`function ${n}(`)).map((n) => pagePiece(PAGE, n)).join('\n');
  const W = new Function('S', 'esc', 'cap', 'localStorage', 'location', 'prName', 'thingsOnYou', 'loopName', 'connWords', 'clock', 'ms', 'boardSheet', 'cardPlace', 'go',
    `${pieces}\n${code}\nS.M = buildModel(S.st);\nreturn { WL, wlData, wlNone, wlTile, wlHead, wlLook, vWallHome, vWallBranch };`);
  S.st = st;
  return W(S, esc, cap, storage, { pathname: '/' }, (u) => u, () => 0, () => 'board', () => '', () => '00:00', (x) => Date.parse(x), () => '', () => ({}), () => {});
}

const text = (html) => html.replace(/<[^>]+>/g, ' ').replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const tileOf = (html, no) => (html.match(new RegExp(`<a class="wl-tile[^"]*" href="#/wall/${no}"[\\s\\S]*?</a>`)) ?? [null])[0];

// one top branch 1 with three requirements under it (2, 3, 6), and a top branch 4 with one (5); 1 is the requirement that holds them
function tree(e) {
  e.ok(['init', 'a shop that sells', '--check', `fast=${script(e, 'check.mjs', 'process.exit(0)\n')}`, ...words]);
  e.ok(['add', 'money is right', '--kind', 'requirement', '--plain', 'Planowane. Every amount the shop shows adds up to the cent.', ...words]);
  e.ok(['add', 'invoices add up', '--kind', 'requirement', '--from', '1', '--plain', 'Every invoice adds up.', '--c', '[owner] every invoice adds up', ...words]);
  e.ok(['add', 'receipts print', '--kind', 'requirement', '--from', '1', '--plain', 'Receipts print.', '--c', '[owner] receipts print', ...words]);
  e.ok(['add', 'the menu opens', '--kind', 'requirement', '--from', '1', '--plain', 'The menu opens.', '--c', '[owner] the menu opens', ...words]);
  e.ok(['add', 'the shop opens', '--kind', 'requirement', '--plain', 'The shop opens.', ...words]);
  e.ok(['add', 'doors open', '--kind', 'requirement', '--from', '5', '--plain', 'The doors open.', '--c', '[owner] the doors open', ...words]);
}

test('a tile names its branch by the requirement\'s title, so a branch whose owner\'s line starts with "Planowane." is not named that word, and the owner\'s line is not on the wall', withEnv({}, (e) => {
  tree(e);
  const W = wall(e.json(['board']));
  W.WL.period = 'day';
  const D = W.wlData();
  assert.ok(D, 'the board has a tree');
  const first = tileOf(W.vWallHome(D), 1);
  assert.ok(first, 'the branch has a tile');
  assert.match(first, /<span class="wl-name" aria-hidden="true">money is right<\/span>/);
  assert.doesNotMatch(W.vWallHome(D), /Planowane|Every amount the shop shows/, 'the owner\'s line waits for a click on the tile');
  assert.match(W.wlTile(W.wlNone(D), false), /<span class="wl-name" aria-hidden="true">No place yet<\/span>/, 'the tile of the cards with no place keeps its name');
}));

test('a tile reads how many of its requirements are delivered out of how many, with a bar of that share; a branch fully delivered reads done, and one with none delivered is dimmed and reads not started', withEnv({}, (e) => {
  tree(e);
  e.ok(['tick', '2', '--words', 'ok']);
  e.ok(['tick', '3', '--words', 'ok']);
  let W = wall(e.json(['board']));
  W.WL.period = 'day';
  let D = W.wlData();
  let home = W.vWallHome(D);
  const partial = tileOf(home, 1);
  assert.match(partial, /<span class="wl-count" aria-hidden="true"><b>2<\/b> of 3<\/span>/, 'two of its three requirements are delivered');
  assert.match(partial, /<span class="wl-prog" aria-hidden="true"><i style="width:67%"><\/i><\/span>/, 'a bar of the share delivered');
  assert.doesNotMatch(partial, /class="wl-tile[^"]* done"|class="wl-tile[^"]* todo"/);
  const none = tileOf(home, 5);
  assert.match(none, /<span class="wl-count" aria-hidden="true">not started<\/span>/, 'none delivered reads not started');
  assert.match(none, /class="wl-tile todo"/, 'and the tile is dimmed');

  e.ok(['tick', '4', '--words', 'ok']);
  W = wall(e.json(['board']));
  W.WL.period = 'day';
  D = W.wlData();
  home = W.vWallHome(D);
  assert.match(tileOf(home, 1), /<span class="wl-count" aria-hidden="true">done<\/span>/, 'all of them delivered reads done');
  assert.match(tileOf(home, 1), /class="wl-tile[^"]* done"/);
  assert.match(tileOf(home, 1), /<i style="width:100%"><\/i>/);
}));

test('a tile shows a mark only when its count is above zero, as a short word and not a bare symbol: waiting on the owner, at work, red', withEnv({}, (e) => {
  tree(e);
  e.ok(['ask', 'Is the menu right?', ...parts(), '--card', '2']);
  const W = wall(e.json(['board']));
  W.WL.period = 'day';
  const D = W.wlData();
  const home = W.vWallHome(D);
  assert.match(tileOf(home, 1), /<span class="wl-m wl-m-wait">1 waits on you<\/span>/, 'the branch holding the question says one thing waits on the owner');
  assert.doesNotMatch(tileOf(home, 1), /wl-m-live|wl-m-red/, 'no agent works and no check went red, so those marks are not shown');
  assert.doesNotMatch(tileOf(home, 5), /wl-m-/, 'a branch with nothing waiting shows no mark at all');
  assert.doesNotMatch(home, /[○●▲]/, 'no bare symbol stands for a mark');
}));

test('agent time, the share that grew, the days and the owner\'s line are not on a tile; the branch page shows the owner\'s line and its agent time after the click', withEnv({}, (e) => {
  tree(e);
  const W = wall(e.json(['board']));
  W.WL.period = 'day';
  const D = W.wlData();
  const tile = tileOf(W.vWallHome(D), 1);
  assert.doesNotMatch(tile, /of agent time|grown|wl-days|wl-plain|wl-spark|wl-hours|wl-foot|wl-truth|wl-gauge/, 'no detail on the tile');
  const page = W.vWallBranch(D, D.nodes.get('1'));
  assert.match(page, /<p class="wl-plain" data-k="wl-plain">Planowane\. Every amount the shop shows adds up to the cent\.<\/p>/, 'the owner\'s line is on the branch\'s page');
  assert.match(text(page), /The last 24 hours: 0 h of agent time · 0 open faults\./, 'its agent time is on the branch\'s page');
  assert.doesNotMatch(page, /data-k="wl-days"/, 'no days without agent time');
}));

test('the top of the wall says how many requirements are delivered out of all, with one bar, and how many checks are red in the period, beside the period\'s name', withEnv({}, (e) => {
  tree(e);
  e.ok(['tick', '2', '--words', 'ok']);
  e.ok(['tick', '3', '--words', 'ok']);
  const W = wall(e.json(['board']));
  W.WL.period = 'day';
  const D = W.wlData();
  const head = W.wlHead(D, null);
  assert.match(head, /<span class="wl-stat" data-k="wl-strip"><b>2<\/b> of <b>4<\/b> delivered · <b>0<\/b> checks red · <span class="wl-period">24 h<\/span><\/span>/);
  assert.match(head, /<span class="wl-allbar" aria-hidden="true"><i style="width:50%"><\/i><\/span>/, 'one bar for the whole board');
  assert.doesNotMatch(head, /went red|new ·|done ·/, 'the counts of the period\'s cards are no longer on the top line');
}));

test('the explanatory sentences of the wall stay behind one click: the reasons of where to look, and how to read the page', withEnv({}, (e) => {
  tree(e);
  for (const n of ['a', 'b', 'c']) e.ok(['add', `a card ${n}`, '--kind', 'requirement', '--from', '1', '--plain', `Card ${n} is new.`, '--c', `[owner] card ${n}`, ...words]);
  const W = wall(e.json(['board']));
  W.WL.period = 'day';
  const D = W.wlData();
  let home = W.vWallHome(D);
  assert.match(home, /data-arg="why"/, 'the reasons of where to look are behind one click');
  assert.doesNotMatch(home, /wl-look-why/, 'and they are not shown before it');
  assert.doesNotMatch(home, /A tile is a top branch/, 'the way to read the page is not shown before its click');
  assert.match(home, /class="wl-look" href="#\/wall\/1"[\s\S]*?<span class="wl-look-name">money is right<\/span>/, 'a row of where to look names its branch');

  W.WL.open.why = true;
  W.WL.open.key = true;
  home = W.vWallHome(D);
  assert.match(home, /<span class="wl-look-why">[^<]+<\/span>/, 'after the click the reasons show');
  assert.match(home, /A tile is a top branch of your requirement tree/, 'and the way to read the page');
}));

// money is right is ordered by the owner's words; invoices show the tax and receipts come out by a line of a source; a change on its way and a cut go under each
function ordered(e) {
  e.ok(['init', 'a shop that sells', '--check', `fast=${script(e, 'check.mjs', 'process.exit(0)\n')}`, ...words]);
  e.ok(['add', 'money is right', '--kind', 'requirement', '--plain', 'Money adds up.', ...words]);
  const file = path.join(e.dir, 'shop-7.txt');
  fs.writeFileSync(file, 'Invoices\n\nEvery invoice shows its tax.\nReceipts come out.\n');
  try {
    e.ok(['source', 'jira:SHOP-7', '--file', file, '--day', '2026-12-01']);
  } finally {
    fs.rmSync(file, { force: true });
  }
  e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--from', '1', '--plain', 'Every invoice shows its tax.', '--c', '[run] the tax shows']);
  e.ok(['quote', '2', 'jira:SHOP-7#3']);
  e.ok(['accept', '2', '--words', 'tak']);
  e.ok(['add', 'credit notes', '--kind', 'requirement', '--from', '1', '--plain', 'Credit notes cancel an invoice.', '--c', '[run] cancelled', ...words]);
  e.ok(['add', 'receipts come out', '--kind', 'requirement', '--from', '1', '--plain', 'Receipts come out.', '--c', '[run] receipts come out']);
  e.ok(['quote', '4', 'jira:SHOP-7#4']);
  e.ok(['accept', '4', '--words', 'tak']);
  e.ok(['add', 'the menu opens', '--kind', 'requirement', '--from', '1', '--plain', 'The menu opens.', '--c', '[run] the menu opens', ...words]);
  e.older(['add', 'the tax line', '--from', '2', '--c', '[see] ok', '--plain', 'The invoice shows the tax.', ...words]);
  e.older(['add', 'the cancel line', '--from', '3', '--c', '[see] ok', '--plain', 'The credit note cancels.', ...words]);
  e.older(['add', 'the receipt line', '--from', '4', '--c', '[see] ok', '--plain', 'The receipt shows its line.', ...words]);
  e.older(['add', 'the menu line', '--from', '5', '--c', '[see] ok', '--plain', 'The menu shows its line.', ...words]);
  e.ok(['edit', '2', '--plain', 'Every invoice shows its tax in euro.', '--add-c', '[run] the tax is in euro', '--with', '6', ...words]);
  e.ok(['edit', '3', '--plain', 'Credit notes cancel an invoice in full.', '--add-c', '[run] cancelled in full', '--with', '7', ...words]);
  const cutSource = /^(C\d+) proposed/m.exec(e.ok(['edit', '4', '--plain', 'Receipts come out in full.']))[1];
  e.ok(['change', 'drop', cutSource, '--why', 'receipts are out for now', '--words', 'nie']);
  const cutOwner = /^(C\d+) proposed/m.exec(e.ok(['edit', '5', '--plain', 'The menu opens at nine.']))[1];
  e.ok(['change', 'drop', cutOwner, '--why', 'the menu stays', '--words', 'nie']);
  return { cutSource, cutOwner };
}

test('the ordered-by filter keeps on a branch only the changes on their way and the cuts of what the chosen origin ordered, its tile counts the same changes, and everyone shows them all again', withEnv({}, (e) => {
  const { cutSource, cutOwner } = ordered(e);
  const st = e.json(['board']);
  const W = wall(st);
  W.WL.period = 'day';
  const D = W.wlData();
  const top = D.nodes.get('1');
  const way = st.wall.places['1'].way;
  const onSource = way.find((w) => w.cards.some((c) => c.no === 6)).change;
  const onOwner = way.find((w) => w.cards.some((c) => c.no === 7)).change;
  const tile = (origin) => {
    W.WL.origin = origin;
    return W.wlTile(D.br.tops.find((t) => t.no === 1), false);
  };

  W.WL.origin = null;
  let page = W.vWallBranch(D, top);
  assert.ok(page.includes(`data-k="wl-way-${onSource}"`) && page.includes(`data-k="wl-way-${onOwner}"`), 'everyone: both changes on their way are listed');
  assert.ok(page.includes(`data-k="wl-cut-${cutSource}"`) && page.includes(`data-k="wl-cut-${cutOwner}"`), 'everyone: both cuts are listed');
  assert.match(page, /<div class="wl-h">On its way<span>2<\/span><\/div>/);
  assert.match(page, /<div class="wl-h">Cut<span>2<\/span><\/div>/);
  assert.match(tile(null), /<span class="wl-m wl-m-way">2 on their way<\/span>/);

  W.WL.origin = 'source';
  page = W.vWallBranch(D, top);
  assert.ok(page.includes(`data-k="wl-way-${onSource}"`) && !page.includes(`data-k="wl-way-${onOwner}"`), 'a line of a source: only the change to its requirement is on its way');
  assert.ok(page.includes(`data-k="wl-cut-${cutSource}"`) && !page.includes(`data-k="wl-cut-${cutOwner}"`), 'and only its cut is listed');
  assert.match(page, /<div class="wl-h">On its way<span>1<\/span><\/div>/);
  assert.match(page, /<div class="wl-h">Cut<span>1<\/span><\/div>/);
  assert.match(page, /Why: receipts are out for now/, 'the cut keeps its reason');
  assert.match(tile('source'), /<span class="wl-m wl-m-way">1 on its way<\/span>/, 'the tile counts the same change');
  assert.ok(W.vWallBranch(D, D.nodes.get('2')).includes(`data-k="wl-way-${onSource}"`), 'the branch of requirement 2 still lists the change to it');

  W.WL.origin = 'owner';
  page = W.vWallBranch(D, top);
  assert.ok(page.includes(`data-k="wl-way-${onOwner}"`) && !page.includes(`data-k="wl-way-${onSource}"`), 'your own words: only the change to its requirement is on its way');
  assert.ok(page.includes(`data-k="wl-cut-${cutOwner}"`) && !page.includes(`data-k="wl-cut-${cutSource}"`), 'and only its cut is listed');
  assert.match(page, /Why: the menu stays/, 'the cut keeps its reason');
  assert.match(tile('owner'), /<span class="wl-m wl-m-way">1 on its way<\/span>/);
  assert.doesNotMatch(W.vWallBranch(D, D.nodes.get('2')), /data-k="wl-way-/, 'a branch whose requirement the origin did not order shows no change on its way');

  W.WL.origin = null;
  page = W.vWallBranch(D, top);
  assert.match(page, /<div class="wl-h">On its way<span>2<\/span><\/div>/, 'switched off, the list holds both again');
  assert.match(tile(null), /<span class="wl-m wl-m-way">2 on their way<\/span>/);
}));
