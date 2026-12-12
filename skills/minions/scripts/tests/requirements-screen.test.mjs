import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { withEnv, commitFile, codeOf, boardOf } from './helpers.mjs';
import { makeServer, listenFree } from '../lib/server.mjs';

const chromium = (() => {
  try {
    return createRequire(import.meta.url)('playwright').chromium;
  } catch {
    return null;
  }
})();

const wtOf = (out) => out.match(/^B\d+ open: .* · (.+)$/m)[1];
const PLAIN = 'Invoices would go out on paper, so a customer waits for the post.';

async function serve(e, fn) {
  const { server } = makeServer(e.dir);
  const port = await listenFree(server, '127.0.0.1', 0);
  const base = `http://127.0.0.1:${port}/`;
  const get = async (p) => {
    const r = await fetch(new URL(p, base));
    return { status: r.status, text: await r.text() };
  };
  const json = (p) => boardOf(async () => JSON.parse((await get(p)).text));
  try {
    await fn({ base, get, json });
  } finally {
    server.closeAllConnections?.();
    await new Promise((r) => server.close(r));
  }
}

// requirement 1 holds card 2, landed, and a proposal a review filed, which the owner's pruning X1 closes unless the board is made with pruned: false; requirement 4 holds a task the owner's question waits on and an accepted defect
function board(e, { pruned = true } = {}) {
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['tag', 'feature:work', '--title', 'Work', '--words', 'w']);
  e.ok(['add', '--tag', 'feature:work', 'invoices are right', '--kind', 'requirement', '--plain', 'Each invoice adds up.', '--c', '[owner] for every invoice, its total is the sum of its lines', '--words', 'we promise this']);
  e.ok(['add', '--tag', 'feature:work', 'invoice totals', '--from', '1', '--c', '[see] the total of an invoice adds up every line', '--area', 'a', '--words', 'make it']);
  const wt = wtOf(e.ok(['dispatch', '2']));
  commitFile(wt, 'card-2.txt', 'x\n', '2: work');
  e.ok(['report', 'B1', '--done', 'all', '--note', 'card-2.txt'], { cwd: wt });
  const d = e.ok(['review', '--debt']);
  const inbox = path.join(e.dir, '.minions', 'local', 'inbox');
  fs.mkdirSync(inbox, { recursive: true });
  fs.writeFileSync(path.join(inbox, 'V1.json'), JSON.stringify({ covered: 'all', findings: [{ plain: PLAIN, title: 'invoices could be sent by post', why: 'some customers ask', blocks: false, about: 2, kind: 'defect', beyond: true }] }));
  assert.match(e.ok(['verdict', 'V1', '--code', codeOf(d)]), /^3 proposed as a requirement under requirement 1/m);
  if (pruned) e.ok(['prune', '--branch', '1', 'sending invoices on paper', '--why', 'every customer gets them by e-mail', '--words', 'papieru nie wysyłamy']);
  e.ok(['add', '--tag', 'feature:work', 'credit notes', '--kind', 'requirement', '--plain', 'A credit note lowers what is owed.', '--words', 'agreed']);
  e.ok(['add', 'a credit note screen', '--from', '4', '--c', '[see] shown', '--words', 'w']);
  e.ok(['add', 'a credit note doubles the discount', '--kind', 'defect', '--from', '4', '--c', '[see] the discount counts once', '--words', 'fix it']);
  e.ok(['ask', 'Which number does a credit note take?', '--option', 'its own => a series of its own', '--option', 'the invoice\'s => the same series', '--blocks', '5', '--words', 'w']);
}

const without = (n) => { const { children, ...rest } = n; return rest; };

test('the Requirements screen shows the tree and, for a chosen branch, what waits on the owner, the prunings with reason and count, the defects inside what is agreed, the requirements with their source, and what pruning it would touch', withEnv({}, async (e) => {
  board(e);
  await serve(e, async ({ json, get }) => {
    const top = await json('state?requirements=');
    assert.deepEqual(top.tree.map(without), [{ key: 'tag:feature:work', kind: 'tag', tag: 'feature:work', title: 'Work', state: 'open', marks: { you: 1, defects: 1, pruned: 1, requirements: 2 } }]);
    assert.deepEqual(top.tree[0].children.map((n) => [n.key, n.stage, n.marks]), [
      ['1', 'pruned', { you: 0, defects: 0, pruned: 1, requirements: 0 }],
      ['4', 'agreed', { you: 1, defects: 1, pruned: 0, requirements: 0 }],
    ], 'the closed proposal is gone from the tree; the pruning counts on its branch, the question and the defect on theirs');
    assert.equal(top.own, 0);
    assert.deepEqual(top.totals, { requirements: 2, stages: { pruned: 1, agreed: 1 }, you: 1, defects: 1, pruned: 1, own: 0 });
    assert.equal(top.branch.kind, 'top');
    assert.deepEqual(top.branch.prunings.map((p) => [p.label, p.knocks]), [['X1', 1]]);

    const one = (await json('state?requirements=1')).branch;
    assert.equal(one.kind, 'requirement');
    assert.deepEqual(one.up, [{ key: 'tag:feature:work', tag: 'feature:work' }]);
    assert.deepEqual(one.prunings.map((p) => ({ label: p.label, what: p.what, why: p.why, words: p.words, knocks: p.knocks, closed: p.closed.map((k) => [k.title, k.proposal]) })), [
      { label: 'X1', what: 'sending invoices on paper', why: 'every customer gets them by e-mail', words: 'papieru nie wysyłamy', knocks: 1, closed: [['invoices could be sent by post', 3]] },
    ]);
    assert.deepEqual(one.requirements.map((r) => [r.no, r.stage, r.source.by, r.source.words, r.source.agreed]), [[1, 'pruned', 'owner', 'we promise this', { by: 'owner', rule: 'owner' }]]);
    assert.equal(one.impact.already, true);

    const four = (await json('state?requirements=4')).branch;
    assert.deepEqual(four.waits.map((w) => [w.name, w.kind, w.cards]), [['Q1', 'question', [5]]]);
    assert.deepEqual(four.defects.map((x) => [x.no, x.column, x.inWork]), [[6, 'ready', false]]);
    assert.deepEqual(four.prunings, []);
    assert.deepEqual(four.above, []);
    assert.deepEqual(four.requirements.map((r) => [r.no, r.plain, r.source.words]), [[4, 'A credit note lowers what is owed.', 'agreed']]);
    assert.deepEqual(four.impact, { requirements: 1, requirementNos: [4], inWork: 0, waiting: 2, cardNos: [5, 6], checks: 0, already: false });

    const tag = (await json('state?requirements=tag:feature:work')).branch;
    assert.equal(tag.kind, 'tag');
    assert.deepEqual(tag.prunings.map((p) => p.label), ['X1'], 'a pruning on a requirement under the tag is in the tag\'s branch');
    assert.deepEqual(tag.requirements.map((r) => r.no), [1, 4]);
    assert.deepEqual(tag.defects.map((x) => x.no), [6]);
    assert.deepEqual(tag.impact.requirementNos, [4], 'a requirement pruned already is not withdrawn again');

    assert.equal((await get('state?requirements=99')).status, 404);
    assert.equal((await get('state?requirements=2')).status, 404, 'a task is no branch of the tree');
    assert.equal((await get('state?requirements=tag:nope')).status, 404);
  });
}));

test('the state the Requirements screen reads shows a finding\'s proposal that nobody has pruned under the requirement it came from, with the review that filed it', withEnv({}, async (e) => {
  board(e, { pruned: false });
  await serve(e, async ({ json }) => {
    const one = (await json('state?requirements=1')).branch;
    assert.deepEqual(one.requirements.map((r) => [r.no, r.stage, r.source.by]), [[1, 'agreed', 'owner'], [3, 'proposed', 'r1']]);
    assert.deepEqual(one.prunings, []);
  });
}));

test('the Requirements screen draws the tree and the details of a chosen branch, and nothing on it sends anything to the board', { skip: chromium ? false : 'Playwright is not installed here', timeout: 300000 }, withEnv({}, async (e) => {
  board(e);
  const before = e.events().length;
  await serve(e, async ({ base }) => {
    const browser = await chromium.launch();
    try {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      const sent = [];
      context.on('request', (r) => { if (r.method() !== 'GET') sent.push(r.url()); });
      const page = await context.newPage();
      await page.goto(base + '#/requirements');
      await page.waitForSelector('[data-k="q-tree"]');
      assert.match(await page.textContent('#h1'), /^2 requirements$/);
      assert.equal(await page.getAttribute('[data-k="nav-requirements"]', 'aria-current'), 'page');
      const rows = await page.$$eval('#req-b .trow', (xs) => xs.map((x) => x.getAttribute('data-k')));
      assert.deepEqual(rows, ['qb-tag:feature:work', 'qb-1', 'qb-4']);
      await page.click('[data-k="qb-4"]');
      await page.waitForSelector('[data-k="q-waits"] a');
      assert.equal(await page.evaluate(() => location.hash), '#/requirements/-/4');
      const text = (k) => page.$eval(`[data-k="${k}"]`, (x) => x.innerText.replace(/\s+/g, ' ').trim());
      assert.match(await text('q-waits'), /^WAITS ON YOU · 1 Q1 Which number does a credit note take\?/i);
      assert.match(await text('q-defects'), /^DEFECTS INSIDE WHAT IS AGREED · 1 6 a credit note doubles the discount Ready/i);
      assert.match(await text('q-reqs'), /4 A credit note lowers what is owed\. agreed your words “agreed”, \d{4}-\d{2}-\d{2} · agreed by you/);
      assert.match(await text('q-impact'), /1 requirement withdrawn 0 cards in work stop 2 waiting cards never start 0 checks retire/);
      assert.match(await page.$eval('#insp .tro', (x) => x.innerText), /tell an agent: requirement 4\./);
      await page.goto(base + '#/requirements/-/1');
      await page.waitForSelector('[data-k="qx-X1"]');
      assert.match(await text('qx-X1'), /X1 sending invoices on paper the whole branch is out · on card 1 · your words “papieru nie wysyłamy” · .* Why: every customer gets them by e-mail Knocked on once: each finding that fell under it closed here\. Invoices would go out on paper, so a customer waits for the post\. proposal 3, closed when you pruned, \d{4}-\d{2}-\d{2}$/);
      assert.match(await text('q-impact'), /It is pruned already\./);
      await page.goto(base + '#/requirements/feature:work');
      await page.waitForSelector('[data-k="q-pruned"] .qx');
      assert.equal((await page.textContent('#insp-title')).trim(), 'feature:work');
      assert.deepEqual(sent, [], 'reading the screen sends nothing');
      await context.close();
    } finally {
      await browser.close();
    }
  });
  assert.equal(e.events().length, before, 'the record is as it was');
}));
