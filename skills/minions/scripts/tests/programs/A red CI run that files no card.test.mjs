import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, git } from '../board.mjs';

const JOB = 'test (ubuntu-latest)';
const X = 'the hub restarts';
const Y = 'the landing keeps the tip';

function redCi(e) {
  const bare = path.join(e.base, 'remote.git');
  git(e.base, 'init', '-q', '--bare', bare);
  git(e.dir, 'remote', 'add', 'origin', bare);
  e.board();
  const answer = path.join(e.base, 'ci.json');
  e.ok(['set', 'push.branch', 'next', '--words', 'push it on next']);
  e.ok(['set', 'push.ci', script(e, 'ci.mjs', `import fs from 'node:fs';\nprocess.stdout.write(fs.readFileSync(${JSON.stringify(answer)}, 'utf8'));\n`), '--words', 'go']);
  e.ok(['set', 'runner.worker.cmd', script(e, 'worker.mjs', ''), '--words', 'use the script']);
  e.ok(['engine', 'on', '--words', 'drive']);
  return (...tests) => {
    fs.writeFileSync(answer, JSON.stringify({ state: 'not answering', ended: false }));
    git(e.dir, 'commit', '--allow-empty', '-q', '-m', `red on ${tests.join(', ')}`);
    e.round();
    fs.writeFileSync(answer, JSON.stringify({ state: 'red', failed: [{ name: 'CI', jobs: [JOB], tests }] }));
    return e.round();
  };
}

const defects = (e) => e.json(['list', 'cards']).cards.filter((c) => /^CI fails/.test(c.title));

test('a red CI run that files no card says why beside its result, in health and in show of the run', withEnv({}, (e) => {
  const red = redCi(e);
  e.ok(['set', 'checks.full.cmd', script(e, 'full.mjs', 'process.exit(1);\n'), '--words', 'go']);
  e.ok(['set', 'checks.full.ci', 'true', '--words', 'go']);
  const first = red(X);
  assert.match(first, /is red: no new card/);
  const why = new RegExp(`no new card: "${X}" waits for the next concluded run: a card comes if it fails there again; no agreed criterion names it, name one with .* probe <requirement> --test "${X}" --criterion <n>`);
  assert.match(e.ok(['health']), why);
  e.round();
  const run = e.json(['runs']).last.find((r) => r.check === 'full');
  assert.match(e.ok(['show', run.run]), new RegExp(`"${X}" waits for the next concluded run`));

  e.ok(['probe', String(e.leaf('the shop works', '[run] the whole suite passes')), '--test', 'full']);
  assert.match(red(X), /is red: filed card/);
  const [card] = e.json(['list', 'cards']).cards.filter((c) => c.kind === 'defect');
  assert.match(card.title, /^the shop works \(criterion 1\): the test "the hub restarts" fails/);
  assert.doesNotMatch(e.ok(['health']), /no new card/);
  assert.match(red(X), /holds it already/);
  assert.match(e.ok(['health']), new RegExp(`CI red, card ${card.no} · no new card: "${X}" card ${card.no} holds it already`));
}));

test('a failing test goes to the open defect about that test and to no other', withEnv({}, (e) => {
  const red = redCi(e);
  red(X);
  red(X);
  assert.equal(defects(e).length, 1);
  red(X, Y);
  assert.equal(defects(e).length, 1, 'the first red result of the second test waits');
  red(Y);
  assert.equal(defects(e).length, 2, 'the second test has a defect of its own');
}));
