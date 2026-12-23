import assert from 'node:assert/strict';
import test from 'node:test';
import { script, withEnv } from '../board.mjs';
import { FIXED, PATTERNS } from '../../lib/config.mjs';

const PACE = { wip: '2', 'batch.max': '4', attempts: '5', rounds: '3', stale: '45', 'engine.gap': '7', 'remote.pause': '9', 'pr.open': '2', 'pr.visit': '20', 'pr.visit.max': '100', product: 'api' };

const OTHER = {
  intake: 'open', mode: 'fast', 'review.routine': 'none', 'review.standard': 'before', 'review.critical': 'none', 'review.clears': 'true',
  target: 'next', 'land.check': 'full', 'probes.container': 'false', 'land.auto': 'false', 'land.size': '2048', 'protect.paths': 'spec/**',
  'protect.skips': '.skip(', 'land.join': 'squash', branches: 'work/{name}', deliver: 'pr', 'deliver.remote': 'up',
  'sync.push': 'true', 'sync.keep': '10', 'sync.timeout': '100', 'push.branch': 'next', 'pr.depth': '3', 'pr.status': 'node status.mjs',
  'push.ci': 'node ci.mjs', 'merge.by': 'worker', 'checkpoint.cards': '3', 'checkpoint.lines': '100', 'checkpoint.look': '60',
  'checkpoint.check': 'full', takeovers: '4', 'wait.limit': '40', 'agent.silent': '50', 'lead.silent': '50', worktrees: 'wt/{name}',
  'dispatch.bring': 'true', shell: 'bash', 'budget.agents.day': '500', 'credit.pause': '10', 'remote.timeout': '30', 'engine.tags': 'rel',
  'sift.cmd': 'node sift.mjs', 'sift.timeout': '60', 'sift.beyond': '0.5', 'surface.cmd': 'node surface.mjs', description: 'docs/spec.md', 'log.days': '10',
  'merge.by.api': 'worker', 'target.api': 'next', 'deliver.api': 'pr', 'push.branch.api': 'next', 'land.join.api': 'ff', 'branches.api': 'work/{name}',
  'checks.fast.cmd': 'node -e 0', 'checks.fast.heavy': 'true', 'checks.fast.exclusive': 'true', 'checks.fast.queues': 'true', 'checks.fast.ci': 'true', 'checks.fast.retries': '1',
  'checks.fast.timeout': '60', 'checks.fast.when': 'release', 'checks.fast.outcomes': 'junit out/junit.xml', 'checks.fast.only': 'node test.mjs {tests}',
  'models.worker.standard': 'any', 'agents.worker.hard': 'one effort=low', 'runner.worker.cmd': 'node -e 0 {prompt}', 'runner.worker.output': 'text',
  'runner.worker.timeout': '60', 'runner.worker.session': 'remote', 'runner.worker.limit': 'out of credit', 'runner.worker.stop': 'node stop.mjs {run}',
};

test('a pace setting or the product repository is set by any caller without words, and every other key is refused without the owner\'s words with nothing recorded', withEnv({ git: false }, (e) => {
  e.board('g');
  const every = [...Object.keys(PACE), ...Object.keys(OTHER)];
  assert.deepEqual(Object.keys(FIXED).filter((k) => !every.includes(k)), [], 'a new key has no kind here');
  assert.deepEqual(PATTERNS.filter(([re]) => !every.some((k) => re.test(k))).map(([re]) => String(re)), [], 'a new kind of key has no kind here');

  for (const [key, value] of Object.entries(PACE)) {
    for (const by of [[], ['--by', 'agentA']]) assert.match(e.ok(['set', key, value, ...by]), new RegExp(`^${key} = ${value}`, 'm'));
  }
  for (const [key, value] of Object.entries(OTHER)) {
    let lead;
    let agent;
    assert.equal(e.wrote(() => { lead = e.run(['set', key, value]); agent = e.run(['set', key, value, '--by', 'agentA']); }), false, key);
    assert.equal(lead.code, 1, key);
    assert.match(lead.err, /is the owner's: it needs his exact words\ntry: .*--words "<the owner's exact words>"/, key);
    assert.equal(agent.code, 1, key);
  }
  for (const [key, value] of Object.entries(OTHER)) assert.equal(e.run(['set', key, value, '--words', 'set it']).code, 0, key);
}));

test('a runner is refused without the owner\'s words, and runner test shows what the agent answers before any work is handed out', withEnv({ git: false }, (e) => {
  e.board('g');
  const cmd = `${script(e, 'agent.mjs', "console.log('ready and waiting');\n")} {prompt}`;
  let refused;
  let preset;
  assert.equal(e.wrote(() => { refused = e.run(['set', 'runner.worker.cmd', cmd]); preset = e.run(['runner', 'preset', 't3-workflow']); }), false);
  for (const r of [refused, preset]) {
    assert.equal(r.code, 1);
    assert.match(r.err, /needs his exact words/);
  }
  e.ok(['set', 'runner.worker.cmd', cmd, '--words', 'start them with my script']);
  assert.match(e.ok(['runner', 'test', 'worker']), /ready and waiting/);
  assert.equal(e.ok(['list', '--json']).includes('"B1"'), false);
}));

test('a setting given in the words of a rule names the rule, and review.clears prints the sentence it rests on', withEnv({ git: false }, (e) => {
  e.board('g');
  const words = 'a reviewer may clear a changed test';
  const rule = e.ok(['decide', 'reviewers clear changed tests', '--scope', 'all', '--words', words]).match(/\bD\d+\b/)[0];
  assert.match(e.ok(['set', 'review.clears', 'true', '--words', words]), new RegExp(`^on his words of rule ${rule}$`, 'm'));
  assert.match(e.ok(['config']), new RegExp(`^review\\.clears = true   \\(on his words "${words}" \\(rule ${rule}\\)\\)$`, 'm'));
}));
