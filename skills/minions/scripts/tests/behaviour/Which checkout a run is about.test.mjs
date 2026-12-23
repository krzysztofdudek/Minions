import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, commitFile, git, inlineScript, makeRepo, wtOf } from '../board.mjs';

const repo = (at) => { fs.mkdirSync(at, { recursive: true }); return makeRepo(at); };
const folder = (at) => { fs.mkdirSync(at, { recursive: true }); return at; };

// where the board lies, as seen from the product shop, and how it names it
const LAYOUTS = [
  { at: 'at the top of its product', board: (e, shop) => shop },
  { at: 'in a folder below the top of its product', board: (e, shop) => folder(path.join(shop, 'board')), named: true },
  { at: 'in a plain folder beside its product', board: (e) => folder(path.join(e.base, 'topic')), named: true },
  { at: 'in a folder of another repository', board: (e) => folder(path.join(repo(path.join(e.base, 'notes')), 'topic')), named: true },
  { at: 'at the top of its product, with a second repository named', board: (e, shop) => shop, second: true },
];

// each run writes down the folder it runs in and whether the file nobody committed is there
const notes = (file, check) => inlineScript(`import fs from 'node:fs';
fs.appendFileSync(${JSON.stringify(file)}, JSON.stringify({ check: '${check}', cwd: process.cwd(), draft: fs.existsSync('draft.txt') }) + '\\n');
`);
const LEANS = inlineScript(`import fs from 'node:fs';
process.exit(fs.existsSync('draft.txt') ? 0 : 1);
`);

for (const layout of LAYOUTS) {
  test(`a run of a board ${layout.at} is about the product: run, report, landing, interval and gate`, withEnv({}, (e) => {
    const shop = repo(path.join(e.base, 'shop'));
    const root = layout.board(e, shop);
    const log = path.join(e.base, 'ran.jsonl');
    const at = { cwd: shop };
    const on = (args) => [...args, '--root', root];
    let seen = 0;
    const ran = (who, checks) => {
      const all = fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n').map(JSON.parse) : [];
      const fresh = all.slice(seen);
      seen = all.length;
      assert.deepEqual([...new Set(fresh.map((r) => r.check))].sort(), checks, `the checks ${who} ran`);
      for (const r of fresh) {
        assert.notEqual(path.resolve(r.cwd), path.resolve(shop), `${who} ran in the main checkout`);
        assert.equal(r.draft, false, `${who} saw a file nobody committed`);
      }
    };
    e.board('the goal', ['--check', `fast=${notes(log, 'fast')}`, '--check', `lands=${notes(log, 'lands')}`, '--check', `gates=${notes(log, 'gates')}`, '--check', `leans=${LEANS}`], { cwd: root });
    if (layout.named) {
      e.ok(on(['repo', 'add', 'shop', shop]), at);
      e.ok(on(['set', 'product', 'shop', '--words', 'go']), at);
    }
    if (layout.second) e.ok(on(['repo', 'add', 'api', repo(path.join(e.base, 'api'))]), at);
    e.ok(on(['set', 'checks.fast.when', '1', '--words', 'go']), at);
    e.ok(on(['set', 'checks.lands.when', 'landing', '--words', 'go']), at);
    e.ok(on(['set', 'checks.gates.when', 'release', '--words', 'go']), at);
    e.ok(on(['set', 'checks.leans.when', 'release', '--words', 'go']), at);
    const card = e.card('the page', '[see] ok', [], { cwd: root });
    fs.writeFileSync(path.join(shop, 'draft.txt'), 'x\n');
    const before = git(shop, 'status', '--porcelain');

    e.ok(on(['run', 'fast']), at);
    ran('a run', ['fast']);
    assert.equal(e.run(on(['run', 'leans']), at).code, 1, 'a file nobody committed proved a run green');

    const wt = wtOf(e.ok(on(['dispatch', String(card)]), at));
    commitFile(wt, 'new.txt', 'y\n', 'the new page');
    e.ok(on(['report', 'B1', '--done', 'all', '--note', 'done']), { cwd: wt });
    ran('the report, by its landing check and the interval check after it,', ['fast', 'lands']);
    assert.equal(e.run(on(['gate']), at).code, 1, 'a file nobody committed passed the gate');
    ran('the gate', ['gates']);
    assert.equal(git(shop, 'status', '--porcelain'), before);
  }));
}

test('a board that cannot tell which checkout is its product says so and the run proves nothing', withEnv({}, (e) => {
  const shop = repo(path.join(e.base, 'shop'));
  const root = folder(path.join(e.base, 'topic'));
  e.board('the goal', ['--check', `fast=${notes(path.join(e.base, 'ran.jsonl'), 'fast')}`], { cwd: root });
  const out = e.ok(['run', 'fast', '--root', root], { cwd: shop });
  assert.match(out, /^R1 proves nothing: /m);
}));
