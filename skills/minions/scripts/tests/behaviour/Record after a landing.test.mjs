import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { codeOf, commitFile, git, inlineScript, script, withEnv, wtOf } from '../board.mjs';

// a card whose batch was reported, sent back by its review with a finding, mended, and landed with its second report, with a run of the check before each
function landedOnTheSecondReport(e) {
  e.board('a shop', e.passing(script(e, 'loud.mjs', "console.log('the output of the run');\n")));
  const no = e.card('login', '[see] it is safe', ['--class', 'critical', '--area', 'auth', '--words', 'make login']);
  const wt = wtOf(e.ok(['dispatch', String(no)]));
  const report = (text) => e.ok(['report', 'B1', '--done', 'all', '--note', text], { cwd: wt });
  const verdict = (label, open, data) => {
    fs.writeFileSync(path.join(e.dir, '.minions', 'local', 'inbox', `${label}.json`), JSON.stringify(data));
    return e.ok(['verdict', label, '--code', codeOf(open)], { cwd: wt });
  };
  const commits = [commitFile(wt, 'login.txt', 'login\n', `${no}: login`)];
  e.ok(['run', 'fast'], { cwd: wt });
  report('the words of the first report');
  const probe = inlineScript("import fs from 'node:fs';\nprocess.exit(fs.existsSync('safe.txt') ? 0 : 1);\n");
  const first = e.ok(['review', 'B1']);
  assert.match(verdict('V1', first, { findings: [{ breaks: { card: no, quote: 'it is safe' }, plain: 'The owner would lose time.', title: 'the door stands open', why: 'the words of the reviewer', blocks: true, about: no, probe }], covered: 'what the reviewer looked at' }), /V1 changes: B1 back to w1/);
  commits.push(commitFile(wt, 'safe.txt', 'safe\n', `${no}: safe`));
  e.ok(['run', 'fast'], { cwd: wt });
  report('the words of the second report');
  assert.equal(e.json(['show', 'B1']).state, 'landed');
  return { no, wt, commits };
}

test('after two reports, a review that sent the batch back, several runs and a landing, the record holds one line of the finished card, and neither a file nor a line of its history holds a run, a report, a verdict or an agent', withEnv({}, (e) => {
  const { no, wt, commits } = landedOnTheSecondReport(e);
  const record = path.join(e.dir, '.minions', 'record');
  const finished = git(record, 'show', 'board:finished/0.jsonl').split('\n').filter(Boolean).map((line) => JSON.parse(line));
  assert.deepEqual(finished.map((line) => [line.no, line.ended.how, line.commits, line.serves.flatMap((one) => one.criteria.map(({ text }) => text))]), [[no, 'landed', commits, ['it is safe']]]);
  assert.doesNotMatch(git(record, 'ls-tree', '-r', '--name-only', 'board'), /^cards\//m);
  // every version of every file, and every line of the history
  const all = git(record, 'log', '--all', '-p', '--format=%B');
  assert.match(all, /make login/);
  for (const text of ['the output of the run', 'the words of the first report', 'the words of the second report', 'the words of the reviewer', 'what the reviewer looked at', wt, path.basename(wt)]) assert.ok(!all.includes(text), text);
  assert.deepEqual([...new Set(all.match(/(?<![\w-])[BRVAwr]\d+(?![\w-])/g))], []);
}));

test('an answered question, an ended rule and an applied change leave no file, and a finished and a dropped card each leave one line with its number, what it served, its commits or the reason, and its two days', withEnv({}, (e) => {
  const { no, commits } = landedOnTheSecondReport(e);
  const record = path.join(e.dir, '.minions', 'record');
  const files = () => git(record, 'ls-tree', '-r', '--name-only', 'board').split('\n').filter((name) => /^(questions|rules|changes|cards)\//.test(name));
  const other = e.card('logout', '[see] it ends the visit');
  assert.deepEqual(files(), [`cards/0/${other}.json`]);
  // the lead's own thread gives the answer, so it has heard it
  fs.writeFileSync(path.join(e.dir, '.minions', 'local', 'lead-thread.json'), JSON.stringify({ thread: 't1', title: 'Shop • Lead' }));
  e.ok(['ask', 'Which colour?', '--context', 'The page has none.', '--option', 'gold => it is warm', '--option', 'blue => it is cold', '--recommend', '1', '--because', 'it is warm', '--nothing-waits', '--scope', 'all']);
  e.ok(['decide', 'reviews name the line', '--scope', 'all', '--words', 'name the line']);
  // the card and the requirement it serves are filed one after the other
  e.ok(['edit', String(no - 1), '--title', 'login is quick']);
  assert.deepEqual(files(), [`cards/0/${other}.json`, 'changes/1.json', 'questions/0/1.json', 'rules/0/1.json']);
  e.ok(['answer', 'Q1', '--pick', '1', '--words', 'gold'], { env: { T3CODE_THREAD_ID: 't1' } });
  e.ok(['decide', 'reviews name the file', '--scope', 'all', '--replaces', 'D1', '--words', 'the file is enough']);
  e.ok(['change', 'apply', 'C1', '--words', 'yes']);
  e.ok(['drop', String(other), '--why', 'nobody asks for it', '--words', 'drop it']);
  // the rule his answer made and the one that took the place of the first
  assert.deepEqual(files(), ['rules/0/2.json', 'rules/0/3.json']);
  const lines = git(record, 'show', 'board:finished/0.jsonl').split('\n').filter(Boolean).map((line) => JSON.parse(line)).sort((a, b) => a.no - b.no);
  const day = /^\d{4}-\d\d-\d\dT/;
  assert.deepEqual(lines.map((line) => [line.no, line.ended.how, line.commits ?? null, line.ended.why ?? null, line.serves.map((one) => one.criteria.length)]), [
    [no, 'landed', commits, null, [1]], [other, 'dropped', null, 'nobody asks for it', [1]],
  ]);
  for (const line of lines) assert.ok(day.test(line.at) && day.test(line.ended.at));
}));

test('a run is one entry in the log of the machine that made it, with its commit, whether the tree was dirty, its exit code and its seconds, its whole output is there to read, a red one exits 1, and no machine gets any of it', withEnv({}, (e) => {
  const check = script(e, 'lines.mjs', "import fs from 'node:fs';\nfor (let i = 1; i <= 300; i++) console.log(`line ${i} of the check`);\nprocess.exit(fs.readFileSync('state.txt', 'utf8') === 'red' ? 3 : 0);\n");
  e.board('a shop', ['--check', `fast=${check}`]);
  commitFile(e.dir, 'state.txt', 'green', 'the state');
  const cwd = wtOf(e.ok(['dispatch', String(e.card('login', '[see] it is safe'))]));
  const commit = git(cwd, 'rev-parse', 'HEAD');
  assert.equal(e.run(['run', 'fast'], { cwd }).code, 0);
  fs.writeFileSync(path.join(cwd, 'state.txt'), 'red');
  assert.equal(e.run(['run', 'fast'], { cwd }).code, 1);
  const own = path.join(e.dir, '.minions', 'local', 'own');
  const files = fs.readdirSync(own).filter((name) => name.endsWith('.json'));
  assert.equal(files.length, 1);
  const kept = JSON.parse(fs.readFileSync(path.join(own, files[0]), 'utf8'));
  const runs = Object.entries(kept).filter(([name]) => /\/R\d+\.json$/.test(name)).map(([, text]) => JSON.parse(text)).sort((a, b) => a.no - b.no);
  assert.deepEqual(runs.map((run) => [run.no, run.commit, !!run.dirty, run.exit]), [[1, commit, false, 0], [2, commit, true, 3]]);
  for (const run of runs) assert.equal(typeof run.secs, 'number');
  for (const no of [1, 2]) assert.match(e.ok(['log', `R${no}`]), /line 1 of the check\n(.*\n)*line 300 of the check/);
  assert.doesNotMatch(git(path.join(e.dir, '.minions', 'record'), 'log', '--all', '-p', '--format=%B'), /of the check/);
}));
