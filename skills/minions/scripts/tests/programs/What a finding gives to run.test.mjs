import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { withEnv } from '../board.mjs';
import { commitFile, wtOf } from '../helpers.mjs';

const CHECK = "import fs from 'node:fs';\nprocess.exit(fs.readFileSync(new URL('../app.txt', import.meta.url), 'utf8') === 'closed\\n' ? 0 : 1);\n";

// a batch that a command showing its finding sent back
function sentBack(e, probe) {
  e.board('a shop', ['--check', 'fast=node -e 0']);
  e.ok(['set', 'review.standard', 'before', '--words', 'yes']);
  const no = e.card('it is safe', '[see] a stranger sees no order', ['--class', 'critical']);
  const wt = wtOf(e.ok(['dispatch', String(no)]));
  for (const [name, text] of Object.entries({ 'app.txt': 'open\n', 'checks/Is it closed.mjs': CHECK })) commitFile(wt, name, text, `add ${name}`);
  e.ok(['report', 'B1', '--done', 'all', '--note', 'app.txt'], { cwd: wt });
  const code = e.ok(['review', 'B1']).match(/--code ([a-z0-9]+)/)[1];
  const finding = { title: 'the page is open', plain: 'The owner sends a page that is not safe.', why: 'anyone reads it', blocks: true, about: no, breaks: { card: no, quote: 'a stranger sees no order' }, done: ['[see] it is closed'], probe };
  fs.mkdirSync(path.join(e.dir, '.minions', 'local', 'inbox'), { recursive: true });
  fs.writeFileSync(path.join(e.dir, '.minions', 'local', 'inbox', 'V1.json'), JSON.stringify({ findings: [finding], covered: 'all' }));
  assert.match(e.ok(['verdict', 'V1', '--code', code]), /^V1 changes/m);
  return wt;
}

for (const [what, command] of [
  ['that leaves the checkout', 'cd checks && node "{dir}/checks/Is it closed.mjs"'],
  ['with quotes and a dollar sign', 'node "{dir}/checks/Is it closed.mjs" --as "two \'words\'" --cost \'$5\''],
  ['with a line break', 'cd checks\nnode "{dir}/checks/Is it closed.mjs"'],
]) {
  test(`a command ${what} is given whole in the three places and runs as given from the checkout, red until the mend`, withEnv({}, (e) => {
    const wt = sentBack(e, command);
    const shown = e.ok(['show', 'B1']).match(/its command is `([\s\S]*?)`\n/)[1];
    assert.ok(!shown.includes('{dir}') && shown.includes(wt.split(path.sep).join('/')), shown);
    for (const text of [e.ok(['brief', 'B1'], { cwd: wt }), e.ok(['takeover', 'B1', '--worker', 'w2', '--why', 'the first one is gone'])]) assert.ok(text.includes(`its command is \`${shown}\``), text);
    const run = () => spawnSync('sh', ['-c', shown], { cwd: wt }).status;
    assert.equal(run(), 1);
    fs.writeFileSync(path.join(wt, 'app.txt'), 'closed\n');
    assert.equal(run(), 0);
  }));
}

