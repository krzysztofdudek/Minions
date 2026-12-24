import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { commitFile, git, withEnv } from '../board.mjs';
import { ON_TRIAL, WORDS } from '../Shared present kit.mjs';
import { checkoutOf, twoShops } from '../Two shops kit.mjs';

const HIS = ['--words', 'Anna is away, take it from her'];
const FREED = 'freed by two on \\S+ at \\S+, in the words "Anna is away, take it from her"';

// a page in an open pull request of the first machine, and a style of the same area in a batch that stands on it
function stacked(e) {
  const { one, two } = twoShops(e);
  one.ok('set', 'deliver', 'pr', ...WORDS);
  const [page, style] = ['The page opens', 'The page has a style'].map((title) => e.card(title, '[see] it does', ['--area', 'pages'], { cwd: one.dir }));
  one.ok('dispatch', String(page));
  const lower = checkoutOf(one, 1);
  const work = commitFile(lower, 'opens.txt', 'it does\n', 'the page opens');
  e.ok(['report', 'B1', '--done', 'all'], { cwd: lower });
  one.ok('pr', 'B1', 'https://forge.example/pull/1');
  one.ok('dispatch', String(style));
  const upper = checkoutOf(one, 2);
  assert.ok(git(upper, 'log', '--format=%H').split('\n').includes(work), 'the second batch stands on the first');
  commitFile(upper, 'style.txt', 'it does\n', 'the page has a style');
  return { one, two, page, style, upper, work };
}

// the next batch on the page starts from the target, though the batch of the style still holds the area with the ended work in it
function startsClean({ one, page, work }) {
  one.ok('dispatch', String(page));
  const wt = checkoutOf(one, 3);
  assert.equal(git(wt, 'rev-parse', 'HEAD'), git(one.shop, 'rev-parse', 'origin/main'));
  assert.ok(!git(wt, 'log', '--format=%H').split('\n').includes(work));
  assert.ok(!fs.existsSync(path.join(wt, 'opens.txt')));
}

const nextMove = (m, no) => m.ok('next').split('\n').find((line) => /^\d+\. /.test(line) && line.includes(`cancel B${no} `)) ?? '';

test('a batch that stands on a batch whose card was freed on another machine is refused by report, pr and land with who freed it, next and its brief name the move, and the freed card starts again from the target', withEnv(ON_TRIAL, (e) => {
  const s = stacked(e);
  const { one, two, page, style, upper } = s;
  e.ok(['report', 'B2', '--done', 'all'], { cwd: upper });
  two.ok('sync');
  two.ok('cancel', String(page), '--why', 'it stands', ...HIS);
  one.ok('sync');
  const why = new RegExp(`it stands on B1, which was ${FREED}, so its branch holds B1's work, which nobody will review or count and which would reach origin/main with it`);
  for (const said of [e.run(['report', 'B2', '--done', 'all'], { cwd: upper }), one.run('pr', 'B2', 'https://forge.example/pull/2', '--base', 'the-page-opens'), one.run('land', 'B2')]) {
    assert.notEqual(said.code, 0);
    assert.match(said.all, why);
    assert.match(said.all, /try: .*cancel B2 --why "B1, which it stood on, was freed"/);
  }
  assert.match(nextMove(one, 2), new RegExp(`B2 stands on B1, which was ${FREED}, and holds its work: cancel it so its cards start again from the target .*cancel B2 --why "B1, which it stood on, was freed"`));
  assert.match(one.ok('brief', 'B2'), new RegExp(`^B1 \\(cards ${page}\\), which this batch started on, was ${FREED}: .*stop, and end with this line; the console cancels it`, 'm'));
  assert.match(one.ok('show', String(style)), new RegExp(`someone to cancel it: B1, which it stands on, was ${FREED}`));
  assert.match(one.refused('pr', 'B1', 'https://forge.example/pull/3'), /B1 holds no card any more/);
  startsClean(s);
  one.ok('cancel', 'B2', '--why', 'B1, which it stood on, was freed');
  assert.equal(one.card(style).column, 'ready');
}));

test('a card whose batch was cancelled on its own machine starts again from the target, not on a batch that still holds the cancelled work', withEnv(ON_TRIAL, (e) => {
  const s = stacked(e);
  assert.match(s.one.ok('cancel', 'B1', '--why', 'the wrong way'), /B2 stands on B1 and holds its work/);
  startsClean(s);
}));

test('a batch freed after its pull request was merged is landed as it happened, and the batch on it goes on', withEnv(ON_TRIAL, (e) => {
  const { one, two, page, style, upper } = stacked(e);
  two.ok('sync');
  two.ok('cancel', String(page), '--why', 'it stands', ...HIS);
  const code = path.join(e.base, 'code');
  git(code, 'fetch', '-q', one.shop, 'the-page-opens');
  git(code, 'merge', '-q', '--no-ff', '-m', 'the page opens', 'FETCH_HEAD');
  git(code, 'push', '-q', path.join(e.base, 'code.git'), 'main');
  one.ok('sync');
  git(one.shop, 'fetch', '-q', 'origin');
  const early = e.run(['report', 'B2', '--done', 'all'], { cwd: upper });
  assert.notEqual(early.code, 0);
  assert.match(early.all, /it stands on B1, whose work is on the target at \S+ since before its cards were freed, and that landing is not in the record yet: B1 lands first/);
  assert.match(early.all, /try: .*land B1$/m);
  assert.match(one.ok('land', 'B1'), new RegExp(`^card ${page} was ${FREED}, after the target had moved to \\S+: the landing is recorded as it happened, and the card is finished by it$`, 'm'));
  assert.equal(one.card(page).column, 'checking');
  e.ok(['report', 'B2', '--done', 'all'], { cwd: upper });
  assert.equal(one.card(style).batch, 'B2');
}));
