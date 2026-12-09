import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { withEnv, commitFile, boardOf } from './helpers.mjs';
import { makeServer, listenFree } from '../lib/server.mjs';

const chromium = (() => {
  try {
    return createRequire(import.meta.url)('playwright').chromium;
  } catch {
    return null;
  }
})();

async function serve(e, fn) {
  const { server } = makeServer(e.dir);
  const port = await listenFree(server, '127.0.0.1', 0);
  const base = `http://127.0.0.1:${port}/`;
  // during a rebuild the board held answers, marked as rebuilding; a read counts only once it is not marked
  const json = (p) => boardOf(async () => {
    const r = await fetch(new URL(p, base));
    return r.headers.get('x-minions-rebuilding') ? null : JSON.parse(await r.text());
  });
  try {
    await fn({ base, json });
  } finally {
    server.closeAllConnections?.();
    await new Promise((r) => server.close(r));
  }
}

// requirement 1 is delivered by cards 2 and 3 once they are done; card 4 is one of its cards too, but not done, so its commit adds no place
function board(e) {
  commitFile(e.dir, 'src/tax.mjs', 'export const rate = 0.23;\n', '2: the tax line');
  commitFile(e.dir, 'src/total.mjs', 'export const total = 1;\n', '3: the total');
  commitFile(e.dir, 'docs/notes.md', 'a note\n', '4: the tax note');
  e.ok(['init', 'the goal', '--words', 'go']);
  e.ok(['tag', 'feature:work', '--title', 'Work', '--words', 'w']);
  e.ok(['add', '--tag', 'feature:work', 'invoices show the tax', '--kind', 'requirement', '--plain', 'An invoice shows its tax.', '--c', '[see] an invoice shows the tax', '--words', 'agreed']);
  for (const title of ['the tax line', 'the total', 'the tax note']) e.ok(['add', title, '--from', '1', '--c', '[see] ok', '--words', 'w']);
}

function deliver(e, nos) {
  for (const no of nos) {
    e.ok(['done', no, '--note', 'built', '--by', 'w1']);
    e.ok(['see', no, '--note', 'looked', '--by', 'tester']);
  }
}

test('the branch of a requirement on the Requirements screen carries its places: the files changed by the commits of the cards that delivered it, and no others', withEnv({}, async (e) => {
  board(e);
  await serve(e, async ({ json }) => {
    assert.deepEqual((await json('state?requirements=1')).branch.places, { files: [], cards: [] }, 'nothing is delivered yet');
    deliver(e, ['2', '3']);
    const one = (await json('state?requirements=1')).branch;
    assert.deepEqual(one.places, { files: ['src/tax.mjs', 'src/total.mjs'], cards: [2, 3] });
    assert.equal((await json('state?requirements=tag:feature:work')).branch.places, null, 'a tag has no places of its own');
  });
}));

test('the Requirements screen shows a requirement\'s places in a Code tab beside its details, and a tag has no Code tab', { skip: chromium ? false : 'Playwright is not installed here', timeout: 300000 }, withEnv({}, async (e) => {
  board(e);
  await serve(e, async ({ base }) => {
    const browser = await chromium.launch();
    try {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      const sent = [];
      context.on('request', (r) => { if (r.method() !== 'GET') sent.push(r.url()); });
      const page = await context.newPage();
      const text = (k) => page.$eval(`[data-k="${k}"]`, (x) => x.innerText.replace(/\s+/g, ' ').trim());
      await page.goto(base + '#/requirements/-/1');
      await page.waitForSelector('[data-k="q-waits"]');
      assert.equal(await page.getAttribute('[data-k="qt-details"]', 'aria-pressed'), 'true');
      await page.click('[data-k="qt-code"]');
      await page.waitForSelector('[data-k="q-code"]');
      assert.match(await text('q-code'), /^PLACES IN CODE · 0 .*No file yet: no card that delivered this requirement has landed\.$/i);
      assert.equal(await page.$('[data-k="q-waits"]'), null, 'the details wait behind the Details tab');
      deliver(e, ['2', '3']);
      await page.reload();
      await page.waitForSelector('[data-k="qt-code"]');
      await page.click('[data-k="qt-code"]');
      await page.waitForSelector('[data-k="q-code"] .mono');
      assert.match(await text('q-code'), /^PLACES IN CODE · 2 .*src\/tax\.mjs src\/total\.mjs Changed by the commits of cards 2, 3\.$/i);
      assert.equal(await page.getAttribute('[data-k="qt-code"]', 'aria-pressed'), 'true');
      await page.click('[data-k="qt-details"]');
      await page.waitForSelector('[data-k="q-waits"]');
      assert.equal(await page.$('[data-k="q-code"]'), null);
      await page.goto(base + '#/requirements/feature:work');
      await page.waitForSelector('[data-k="q-waits"]');
      assert.equal(await page.$('[data-k="qt-code"]'), null, 'a tag has no Code tab');
      assert.deepEqual(sent, [], 'the tabs send nothing to the board');
      await context.close();
    } finally {
      await browser.close();
    }
  });
}));
