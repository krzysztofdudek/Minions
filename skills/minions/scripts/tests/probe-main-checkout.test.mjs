import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, script, git } from './helpers.mjs';

const wtOf = (out) => out.match(/^B\d+ open: .* · (.+)$/m)[1];

test('a probe that names the main checkout is refused on a card not yet landed, with the way to write it; the same probe written against the current directory is registered', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  e.ok(['add', 'the search box jumps', '--kind', 'defect', '--c', '[run] green', '--words', 'w']);
  const refused = e.run(['probe', '1', `node ${e.dir}/check.mjs`]);
  assert.equal(refused.code, 1);
  assert.match(refused.all, /the probe names the main checkout, /);
  assert.match(refused.all, /do: write the command against \{dir\}, the checkout the probe runs in, instead of /);
  assert.equal(e.events().filter((x) => x.do === 'probe.add').length, 0);
  assert.match(e.ok(['probe', '1', 'node {dir}/check.mjs']), /^P1 guards card 1: red now/m);
}));

test('a card filed with a probe that names the main checkout is refused before anything is recorded', withEnv({}, (e) => {
  e.ok(['init', 'the goal', '--words', 'go', '--check', `fast=${script(e, 'ok.mjs', 'process.exit(0)\n')}`]);
  const filing = e.run(['add', 'the search box jumps', '--kind', 'defect', '--c', '[run] green', '--probe', `node ${e.dir}/check.mjs`, '--words', 'w']);
  assert.equal(filing.code, 1);
  assert.match(filing.all, /the probe names the main checkout, /);
  assert.equal(e.events().filter((x) => x.do === 'card.add').length, 0);
}));

test('a probe a worker reports that names the main checkout does not refuse the report: its card is filed without the probe, and the report says why', withEnv({}, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'page', '--c', '[see] looks right', '--area', 'ui', '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '1']));
  fs.mkdirSync(path.join(wt, 'shots'));
  fs.writeFileSync(path.join(wt, 'shots', 'pin.png'), 'png');
  git(wt, 'add', '-A');
  git(wt, 'commit', '-q', '-m', '1: page');
  const input = JSON.stringify({
    cards: { 1: { state: 'done', proof: 'shots/pin.png' } },
    found: [{ plain: 'The owner would lose time.', title: 'header overlaps', why: 'on small screens', kind: 'defect', area: 'ui', probe: `node ${e.dir}/check.mjs` }],
  });
  const out = e.ok(['report', 'B1', '-'], { cwd: wt, input });
  assert.match(out, /the probe names the main checkout, .*card filed without it: write the command against \{dir\}, the checkout the probe runs in/);
  assert.ok(e.events().some((x) => x.do === 'card.add' && x.title === 'header overlaps'));
  assert.equal(e.events().filter((x) => x.do === 'probe.add').length, 0);
}));

test('a relative path that holds the board folder name inside a longer path does not name the main checkout', async () => {
  const { namesMainCheckout } = await import('../lib/probes.mjs');
  assert.equal(namesMainCheckout('/app', 'node src/app/check.mjs'), false);
  assert.equal(namesMainCheckout('/workspace', 'node packages/workspace/check.mjs'), false);
  assert.equal(namesMainCheckout('/app', 'node /app/check.mjs'), true);
});
