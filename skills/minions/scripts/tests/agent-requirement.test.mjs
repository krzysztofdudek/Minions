import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, commitFile, codeOf, wtOf, beforeTracing } from './helpers.mjs';

const PLAIN = 'Invoices could go out by post, so a customer without e-mail gets one too.';

function inbox(e, label, data) {
  const dir = path.join(e.dir, '.minions', 'local', 'inbox');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${label}.json`), JSON.stringify(data));
}

const requirements = (e) => e.events().filter((x) => x.do === 'card.add' && x.kind === 'requirement').map((x) => x.title);

test('a requirement from a worker is refused with nothing recorded, and a finding of a reviewer beyond what is written that names the kind requirement is a task on the list of findings', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  beforeTracing(e);
  e.ok(['add', 'invoices are right', '--kind', 'requirement', '--c', '[owner] for every invoice, its total is the sum of its lines', '--words', 'we promise this']);
  e.ok(['add', 'invoice totals', '--from', '1', '--c', '[see] the total of an invoice adds up every line', '--area', 'a', '--words', 'make it']);
  const wt = wtOf(e.ok(['dispatch', '2']));

  const before = e.events().length;
  const refused = e.run(['add', 'invoices go out by post', '--kind', 'requirement', '--plain', PLAIN, '--c', '[see] an invoice can be posted'], { cwd: wt });
  assert.equal(refused.code, 1, refused.all);
  assert.match(refused.err, /a requirement is filed by the session that leads the board or by the owner: this call comes from w1, an agent of this board, which files what the product should promise as a finding; nothing is recorded/);
  assert.match(refused.err, /^try: .*add "invoices go out by post" --plain .* --c .*$/m);
  assert.doesNotMatch(refused.err, /--kind/);
  assert.equal(e.events().length, before);

  commitFile(wt, 'card-2.txt', 'x\n', '2: work');
  e.ok(['report', 'B1', '--done', 'all', '--note', 'card-2.txt'], { cwd: wt });
  const debt = e.ok(['review', '--debt']);
  inbox(e, 'V1', { covered: 'all', findings: [{ title: 'invoices could go out by post', plain: PLAIN, why: 'some customers have no e-mail', blocks: false, about: 2, beyond: true, kind: 'requirement', done: ['[see] an invoice can be posted'] }] });
  const out = e.ok(['verdict', 'V1', '--code', codeOf(debt)]);
  assert.doesNotMatch(out, /proposed as a requirement/);
  const filed = e.events().filter((x) => x.do === 'card.add').at(-1);
  assert.equal(filed.title, 'invoices could go out by post');
  const card = e.json(['show', String(filed.no)]);
  assert.equal(card.kind, 'task');
  assert.equal(card.column, 'ideas');
  assert.ok(e.json(['list', 'findings']).findings.some((c) => c.no === filed.no), 'it waits on the list of findings');
  assert.deepEqual(requirements(e), ['invoices are right'], 'no requirement but the owner\'s');
}));
