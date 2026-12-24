import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { commitFile, git, withEnv, wtOf } from '../board.mjs';
import { ON_TRIAL, WORDS } from '../Shared present kit.mjs';
import { gitCalls, holds, lands, reports, tipOf, twoShops } from '../Two shops kit.mjs';

const TITLES = ['The door opens', 'The door shuts', 'The door locks'];
// one shop with the first card landed on the machine alone, before the other machine joins and the shop's work goes to the remote
function landedAlone(e) {
  let cards;
  const shops = twoShops(e, {
    deliver: 'local',
    before: (m) => {
      cards = TITLES.map((title) => String(e.card(title, '[see] it does', [], { cwd: m.dir })));
      lands(e, m, cards[0], 'opens.txt');
    },
  });
  return { ...shops, cards };
}
// the git commands of a refusal or of a line of advice, as they are printed
const does = (all) => gitCalls(all).forEach((args) => git('.', ...args));
const batches = (m) => m.json('list', 'batches').batches.length;

for (const deliver of ['push', 'pr']) {
  test(`when a repository goes over to ${deliver}, no batch starts on any machine until the cards that landed before are on the branch of the remote`, withEnv(ON_TRIAL, (e) => {
    const { one, two, cards: [opens, shuts] } = landedAlone(e);
    const landed = tipOf(one.shop).slice(0, 7);
    const said = one.ok('set', 'deliver.shop', deliver, ...WORDS);
    assert.match(said, new RegExp(`^origin/main at [0-9a-f]{7} does not hold a landed card: card ${opens} \\(${landed}, B1\\); no work starts until it does$`, 'm'));
    assert.match(said, new RegExp(`^do: git -C .+ push origin ${landed}:refs/heads/main`, 'm'));

    two.ok('sync');
    const there = two.run('dispatch', shuts);
    assert.notEqual(there.code, 0, there.all);
    assert.match(there.all, new RegExp(`does not hold a landed card: card ${opens} \\(${landed}, \\S+ on \\S+\\); whoever starts from it starts without that work: card ${shuts} stays in Ready`));
    assert.match(there.all, new RegExp(`do: in the checkout of the machine it landed on, git push origin ${landed}:refs/heads/main`));
    const here = one.run('dispatch', shuts);
    assert.notEqual(here.code, 0, here.all);
    assert.match(here.all, new RegExp(`card ${opens} \\(${landed}, B1\\)`));
    assert.equal(/merge commit, never squashed/.test(here.all), deliver === 'pr');
    assert.deepEqual([one, two].map((m) => m.card(shuts).column), ['ready', 'ready']);

    does(here.all);
    assert.ok(holds(wtOf(two.ok('dispatch', shuts)), 'opens.txt'));
  }));
}

test('a branch of the remote that somebody moved back stops the next batch, and the engine starts nothing', withEnv(ON_TRIAL, (e) => {
  const { one, code, cards: [opens, shuts, locks] } = landedAlone(e);
  const start = tipOf(code);
  does(one.ok('set', 'deliver.shop', 'push', ...WORDS));
  lands(e, one, shuts, 'shuts.txt');
  git(code, 'update-ref', 'refs/heads/main', start);
  const r = one.run('dispatch', locks);
  assert.notEqual(r.code, 0, r.all);
  assert.match(r.all, new RegExp(`does not hold 2 landed cards: card ${opens} \\([^)]+\\), card ${shuts} \\(`));

  for (const [name, value] of [['engine.tags', 'feature:work'], ['runner.worker.cmd', 'node -e 0 {prompt}']]) one.ok('set', name, value, ...WORDS);
  one.ok('engine', 'on', ...WORDS);
  one.ok('_engine', '--once');
  one.ok('engine', 'off', ...WORDS);
  assert.equal(batches(one), 2, 'the engine passes the repository over');

  does(r.all);
  assert.ok(holds(code, 'shuts.txt', 'main'));
}));

test('a branch of the remote that went its own way is merged first, and the command takes both along', withEnv(ON_TRIAL, (e) => {
  const { one, two, code, cards: [, shuts] } = landedAlone(e);
  commitFile(one.shop, 'mine.txt', 'mine\n', 'my own');
  assert.match(one.ok('set', 'deliver.shop', 'push', ...WORDS), /push origin/);
  commitFile(two.shop, 'theirs.txt', 'theirs\n', 'theirs');
  git(two.shop, 'push', '-q', 'origin', 'main');
  const r = one.run('dispatch', shuts);
  assert.notEqual(r.code, 0, r.all);
  assert.deepEqual(gitCalls(r.all).map((args) => args.slice(2)), [['merge', 'origin/main'], ['push', 'origin', 'main']]);
  does(r.all);
  const wt = wtOf(one.ok('dispatch', shuts));
  assert.ok(holds(wt, 'opens.txt') && holds(wt, 'theirs.txt'));
  assert.ok(holds(code, 'opens.txt', 'main'));
}));

test('git is asked once whether the branch holds what landed, and again when the branch moved', withEnv(ON_TRIAL, (e) => {
  const { one, cards: [, shuts, locks] } = landedAlone(e);
  does(one.ok('set', 'deliver.shop', 'push', ...WORDS));
  const note = path.join(one.dir, '.minions', 'local', 'landed-there.json');
  const wt = wtOf(one.ok('dispatch', shuts));
  const asked = fs.readFileSync(note, 'utf8');
  // the answer is read from the note while the branch and the landings stay as they are
  const [[key, kept]] = Object.entries(JSON.parse(asked));
  assert.deepEqual(kept.lacks, { here: [], absent: [] });
  fs.writeFileSync(note, JSON.stringify({ [key]: { ...kept, lacks: { here: [kept.landed], absent: [] } } }));
  assert.notEqual(one.run('dispatch', locks).code, 0);
  commitFile(wt, 'shuts.txt', 'it does\n', 'shuts');
  assert.match(reports(e, wt).all, /^B2 landed at/m);
  one.ok('dispatch', locks);
}));
