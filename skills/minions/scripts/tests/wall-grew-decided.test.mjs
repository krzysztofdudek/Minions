import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { withEnv, script, wtOf, parts, pagePiece } from './helpers.mjs';
import { fold } from '../lib/state.mjs';
import { wallJson } from '../lib/wall.mjs';

const PAGE = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'page', 'index.html'), 'utf8').replace(/\r\n/g, '\n');
const words = ['--words', 'tak'];
const HOUR = 3600 * 1000;
const ago = (ms) => new Date(Date.now() - ms).toISOString();

// the wall's own code, run on a board's state outside a browser
function wall(st) {
  const code = PAGE.slice(PAGE.indexOf('const WL_PERIODS = '), PAGE.indexOf('const OPEN_RE = '));
  const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const cap = (s) => String(s).charAt(0).toUpperCase() + String(s).slice(1);
  const S = {};
  const storage = { getItem: () => 'day', setItem: () => {} };
  const pieces = ['itemName', 'itemTitle', 'buildModel', 'ownItem', 'stopItems', 'sessionLeads', 'viaWord', 'dayIntakeHtml'].filter((n) => !code.includes(`function ${n}(`)).map((n) => pagePiece(PAGE, n)).join('\n');
  const W = new Function('S', 'esc', 'cap', 'localStorage', 'location', 'prName', 'thingsOnYou', 'loopName', 'connWords', 'clock', 'ms', 'boardSheet', 'cardPlace', 'go',
    `${pieces}\n${code}\nS.M = buildModel(S.st);\nreturn { WL, wlData, wlDecided, wlGrew, wlSheet, vWallHome };`);
  S.st = st;
  return W(S, esc, cap, storage, { pathname: '/' }, (u) => u, () => 0, () => 'board', () => '', () => '00:00', (x) => Date.parse(x), () => '', () => ({}), () => {});
}

const text = (html) => html.replace(/<[^>]+>/g, ' ').replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const rows = (html) => [...html.matchAll(/<(button|div) [^>]*class="wl-row[^"]*"[^>]*>([\s\S]*?)<\/\1>/g)].map((m) => ({ handle: (m[2].match(/^<b>([^<]*)<\/b>/) ?? [])[1] ?? null, text: text(m[2].replace(/^<b>[^<]*<\/b>/, '')) }));

// two top branches: 1 holds 2, 3 holds 4
function tree(e) {
  e.ok(['init', 'a shop that sells', '--check', `fast=${script(e, 'check.mjs', 'process.exit(0)\n')}`, ...words]);
  e.ok(['add', 'money is right', '--kind', 'requirement', '--plain', 'Money adds up.', ...words]);
  e.ok(['add', 'invoices add up', '--kind', 'requirement', '--from', '1', '--plain', 'Every invoice adds up.', '--c', '[owner] every invoice adds up', ...words]);
  e.ok(['add', 'the shop opens', '--kind', 'requirement', '--plain', 'The shop opens.', ...words]);
  e.ok(['add', 'doors open', '--kind', 'requirement', '--from', '3', '--plain', 'The doors open.', '--c', '[see] the doors open', ...words]);
}

test('the board\'s state ranks the cards the owner ordered by the agent time of what grew from them in a period, for the whole board and for each branch, with the count of those cards', withEnv({}, (e) => {
  tree(e);
  e.ok(['add', 'invoice totals', '--from', '2', '--c', '[see] ok', '--plain', 'Invoices show their totals.', ...words]);
  e.ok(['add', 'a cent goes missing', '--plain', 'A cent goes missing on long invoices.', '--from', '5', '--c', '[see] ok'], { env: { MINIONS_BY: 'w1' } });
  e.ok(['add', 'the cent again on credit notes', '--plain', 'Credit notes lose a cent too.', '--from', '6', '--c', '[see] ok'], { env: { MINIONS_BY: 'w1' } });
  e.ok(['add', 'door sensor', '--from', '4', '--c', '[see] ok', ...words]);
  e.ok(['add', 'the sensor misses a door', '--plain', 'The sensor misses a door.', '--from', '8', '--c', '[see] ok'], { env: { MINIONS_BY: 'w1' } });
  e.ok(['add', 'a lone card', '--c', '[see] ok', '--plain', 'A lone card.']);
  e.ok(['accept', '6', '7', '9', ...words]);
  wtOf(e.ok(['dispatch', '6', '7']));
  wtOf(e.ok(['dispatch', '9']));
  const events = e.events();
  const [money, doors] = events.filter((x) => x.do === 'batch.open');
  const b0 = fold(events);
  let seq = 0;
  const extra = (x) => ({ id: `t.${++seq}`, n: b0.n + seq, by: 'engine', ...x });
  const b = fold([...events,
    extra({ do: 'agent.start', no: 1, at: ago(3 * 24 * HOUR), role: 'worker', ref: money.id }),
    extra({ do: 'agent.end', agent: 't.1', at: ago(3 * 24 * HOUR - 60000), secs: 4000 }),
    extra({ do: 'agent.start', no: 2, at: ago(2 * HOUR), role: 'worker', ref: doors.id }),
    extra({ do: 'agent.end', agent: 't.3', at: ago(HOUR), secs: 600 }),
    extra({ do: 'agent.start', no: 3, at: ago(2 * HOUR), role: 'worker', ref: money.id }),
    extra({ do: 'agent.end', agent: 't.5', at: ago(HOUR), secs: 200 })]);
  const { grew, kin } = wallJson(b);
  const pick = (k, key) => grew[k].filter((r) => !key || r.places.includes(key)).map((r) => [r.no, r.secs, r.n]);
  assert.deepEqual(pick('all'), [[5, 4200, 2], [8, 600, 1]], 'card 5 grew 6 and 7 (4,200 s between them), card 8 grew 9; no requirement and no lone card is ranked');
  assert.deepEqual(pick('day'), [[8, 600, 1], [5, 200, 2]], 'in the last day the doors grew more');
  assert.deepEqual(pick('week', '1'), [[5, 4200, 2]], 'branch 1 ranks only what grew in it');
  assert.deepEqual(pick('week', '2'), [[5, 4200, 2]], 'and so does the branch under it');
  assert.deepEqual(pick('week', '3'), [[8, 600, 1]]);
  assert.deepEqual(kin[5], [[6, 'doing']], 'the family of a card lists what grew from it with its state');
  assert.deepEqual(kin[6], [[7, 'doing']]);
  assert.equal(kin[2], undefined, 'a card cut from a requirement did not grow from it');
}));

const MODEL = `
const fs = require('fs');
const req = JSON.parse(fs.readFileSync(0, 'utf8'));
const asked = req.state.split('A question that an agent wants answered:')[1] || '';
const has = (m) => asked.includes('[' + m + ']');
const plan = {
  kind: [has('hard') ? 'outward' : has('tech') ? 'technical' : 'product', 0.85],
  differ: ['yes', 0.9],
  undo: has('hard') ? ['no', 0.8] : ['yes', 0.8],
  rule: ['none', 0.9],
  prior: ['none', 0.9],
  same: has('again') ? ['Q1', 0.9] : ['none', 0.9],
};
const answers = {};
for (const id of Object.keys(req.questions)) if (plan[id]) answers[id] = { choice: plan[id][0], probabilities: { [plan[id][0]]: plan[id][1] } };
process.stdout.write(JSON.stringify({ answers, usage: { input_tokens: 1000, output_tokens: 5 } }));
`;

test('the wall\'s "decided without you", its matter rows and the sheet of what waits on the owner are built from the board\'s state and name no number outside a row\'s handle, no file and none of the agents\' own text', withEnv({}, (e) => {
  tree(e);
  e.ok(['set', 'sift.cmd', script(e, 'model.cjs', MODEL), '--words', 'włącz model decyzyjny']);
  e.ok(['add', 'invoice totals', '--from', '2', '--c', '[see] ok', ...words]);
  e.ok(['add', 'receipts print', '--from', '2', '--c', '[see] ok', ...words]);
  e.ok(['ask', '[easy] show totals per lib/totals.mjs as in Q9 and card 6?', '--to', 'lead', '--blocks', '5']);
  e.ok(['ask', '[easy] [again] totals on receipts too, see B4 and D12?', '--to', 'lead', '--blocks', '6']);
  e.ok(['answer', 'Q1', 'yes per card 5', '--about', 'Whether the totals show on the receipt.', '--decided', 'They show, rounded to whole cents.', '--means', 'Your customers see the total on every receipt; you can turn it off later.']);
  e.ok(['answer', 'Q2', 'yes, see P3']);
  e.ok(['ask', '[hard] publish the price list from prices.json now?', '--to', 'lead', '--default', 'publish it, V2', '--about', 'Whether the price list goes on the website.', '--decided', 'It goes up now.', '--means', 'Customers see the new prices today.']);
  e.ok(['ask', '[tech] which library for the totals, per A7?', '--to', 'lead', '--blocks', '5']);
  e.ok(['answer', 'Q4', 'the small one']);
  e.ok(['add', 'receipts could print darker', '--plain', 'Receipts could print darker.', '--c', '[see] darker'], { env: { MINIONS_BY: 'w1' } });
  e.ok(['ask', '[easy] should receipts show the tax line?', ...parts({ meanwhile: 'go on as planned' })]);
  e.ok(['ask', '[hard] should the price list go on the website today?', ...parts({ meanwhile: 'go on as planned' })]);

  const st = e.json(['board']);
  const W = wall(st);
  W.WL.period = 'day';
  const D = W.wlData();
  assert.ok(D, 'the board has a tree');
  const home = W.vWallHome(D);
  assert.match(text(home), /2 matters decided without you · 1 hard to undo/, 'the pinned row');
  const dec = W.wlDecided(D, null);
  assert.match(text(dec), /Decided without you · the last 24 hours What this means/, 'the sentence about the matters waits behind one click');
  assert.doesNotMatch(text(dec), /look like yours/);
  assert.match(text(dec), /1 other question an agent could decide/);
  W.WL.open.dec = true;
  assert.match(text(W.wlDecided(D, null)), /2 matters look like yours, 1 of them hard to undo\./, 'after the click it reads as before');
  W.WL.open.dec = false;
  assert.match(dec, /data-act="wlfold" data-arg="r:product"/, 'one line per reason');
  W.WL.open['r:product'] = true;
  const open = W.wlDecided(D, null);
  const matters = rows(open);
  assert.deepEqual(matters.map((r) => r.handle), ['Q3', 'Q1'], 'the hard matter first, then the reason\'s matters in place');
  assert.match(matters[0].text, /^outward hard to undo \d\d-\d\d \d\d:\d\d Whether the price list goes on the website\. → It goes up now\.$/);
  assert.match(matters[1].text, /^asked twice \d\d-\d\d \d\d:\d\d Whether the totals show on the receipt\. → They show, rounded to whole cents\.$/);

  const waits = W.wlSheet(D, 'wait');
  const waiting = rows(waits);
  assert.deepEqual(waiting.map((r) => r.handle), ['Q6', 'Q5', '7'], `what is read as his and hard to undo first: ${JSON.stringify(waiting)}`);
  assert.match(waiting[0].text, /^hard to undo .*The decision model read it as yours and hard to undo · outward: .*Tell an agent: Q6: 1 \(/);
  assert.match(waiting[1].text, /The decision model read it as yours and easy to undo · product: /);
  assert.match(waiting[2].text, /Receipts could print darker\..*Tell an agent: 7: put away \(nobody works on it until you bring it back\) · 7: drop \(it leaves the board\)/, 'the idea waits on him, in its plain line, with what to tell an agent');
  assert.doesNotMatch(waiting[2].text, /7: accept/, 'no requirement stands behind the idea, so the door refuses it and the sheet offers no accept');

  for (const r of [...matters, ...waiting]) {
    const outside = r.text.split(/[^\w.]+/).filter((t) => t && t !== r.handle && /^(?:[QDBPVALRC]\d+|\d{2,})$/.test(t) && !/^\d\d$/.test(t));
    assert.deepEqual(outside, [], `no number outside the handle ${r.handle}: ${r.text}`);
    assert.doesNotMatch(r.text, /\bcard \d+|\b[\w-]+\.(?:mjs|js|cjs|json|md|html|txt)\b/i, `no card number and no file in ${r.handle}: ${r.text}`);
    assert.doesNotMatch(r.text, /lib\/totals|prices\.json|per A7|yes per card|see P3/, `none of the agents' own text in ${r.handle}`);
  }
}));
