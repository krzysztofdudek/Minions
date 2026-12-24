import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { cloneRepo, git, withEnv, wtOf } from '../board.mjs';
import { ON_TRIAL, WORDS } from '../Shared present kit.mjs';
import { brings, builds, holds, lands, reports, shopsWithTwoCards, tipOf } from '../Two shops kit.mjs';

test('with deliver push a batch dispatched on one clone after a card landed on another starts from code that holds that card, and each landing is on the branch of the remote', withEnv(ON_TRIAL, (e) => {
  const { one, two, code, cards: [opens, shuts] } = shopsWithTwoCards(e);
  const before = tipOf(two.shop);
  brings(one, 'by hand.txt');
  lands(e, one, opens, 'opens.txt');
  assert.ok(holds(code, 'opens.txt', 'main'));
  assert.equal(tipOf(one.shop), tipOf(code), 'the branch of the machine that landed goes along');
  assert.ok(fs.existsSync(path.join(one.shop, 'opens.txt')), 'and so does its checkout');

  assert.equal(tipOf(two.shop), before, 'nobody pulled on the other machine');
  const wt = builds(two, shuts, 'shuts.txt');
  assert.ok(holds(wt, 'opens.txt'));
  assert.ok(holds(wt, 'by hand.txt'));
  assert.match(reports(e, wt).all, /^B1 landed at/m);
  assert.deepEqual(['opens.txt', 'shuts.txt'].filter((f) => !holds(code, f, 'main')), []);
  assert.equal(tipOf(two.shop), tipOf(code));
}));

test('with deliver pr a batch dispatched on one clone after a card landed on another starts from code that holds that card', withEnv(ON_TRIAL, (e) => {
  const { one, two, code, cards: [opens, shuts] } = shopsWithTwoCards(e, 'pr');
  const before = tipOf(two.shop);
  const wt = builds(one, opens, 'opens.txt');
  reports(e, wt);
  one.ok('pr', 'B1', 'https://forge.example/pull/1');
  const forge = cloneRepo(code, path.join(e.base, 'forge'));
  git(forge, 'fetch', '-q', wt, 'HEAD');
  git(forge, 'merge', '--no-ff', '-q', '-m', 'Merge pull request #1', 'FETCH_HEAD');
  git(forge, 'push', '-q', 'origin', 'main');
  assert.match(one.ok('land', 'B1'), /^B1 landed at/m);

  assert.equal(tipOf(two.shop), before, 'nobody pulled on the other machine');
  assert.match(two.refused('dispatch', '--here', String(shuts)), /goes through no pull request, so no other machine of this board would get it/);
  assert.ok(holds(wtOf(two.ok('dispatch', String(shuts))), 'opens.txt'));
}));

test('on a shared board a card of a repository that keeps its landings on one machine is not dispatched, and the refusal prints the commands that take the owner\'s words for push and for pr', withEnv(ON_TRIAL, (e) => {
  const { one, there, cards: [opens] } = shopsWithTwoCards(e, 'local');
  const was = there();
  const said = one.refused('dispatch', String(opens));
  assert.match(said, new RegExp(`shop keeps its landings on one machine \\(deliver local\\), and the machines of this board share their code: card ${opens} stays in Ready`));
  for (const gate of ['push', 'pr']) assert.match(said, new RegExp(`minions set deliver\\.shop ${gate} --words "<the owner's exact words>"`));
  assert.match(one.refused('dispatch', '--here', String(opens)), /keeps its landings on one machine/);
  assert.match(one.refused('land', '--here', String(opens)), /keeps its landings on one machine/);
  assert.equal(there(), was, 'nothing is recorded');
  assert.equal(git(one.shop, 'worktree', 'list').split('\n').length, 1);

  for (const [name, value] of [['engine.tags', 'feature:work'], ['runner.worker.cmd', 'node -e 0 {prompt}']]) one.ok('set', name, value, ...WORDS);
  one.ok('edit', String(opens), '--tag', 'feature:work', ...WORDS);
  assert.match(one.ok('next'), new RegExp(`card ${opens} stays in Ready: shop keeps its landings on one machine .* → minions set deliver\\.shop <push or pr> --words`));
  one.ok('engine', 'on', ...WORDS);
  one.ok('_engine', '--once');
  assert.equal(one.card(opens).column, 'ready', 'the engine passes it over');
  one.ok('engine', 'off', ...WORDS);

  const [, printed] = /set (deliver\.shop push) --words/.exec(said);
  one.ok('set', ...printed.split(' '), ...WORDS);
  assert.match(one.ok('dispatch', String(opens)), /^B1 open/m);
}));

test('no card of a shared board starts while the remote of its code cannot be fetched', withEnv(ON_TRIAL, (e) => {
  const { one, code, cards: [opens] } = shopsWithTwoCards(e);
  fs.renameSync(code, `${code}.away`);
  assert.match(one.refused('dispatch', String(opens)), new RegExp(`git could not fetch main from origin \\(.*\\), so nobody can tell what other machines landed: card ${opens} stays in Ready`));
  assert.equal(one.card(opens).column, 'ready');
  assert.equal(git(one.shop, 'worktree', 'list').split('\n').length, 1);
  fs.renameSync(`${code}.away`, code);
  assert.match(one.ok('dispatch', String(opens)), /^B1 open/m);
}));
