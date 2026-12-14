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
