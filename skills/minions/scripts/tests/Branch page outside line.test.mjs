import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { withEnv, script, wtOf, commitFile, git } from './helpers.mjs';
import { pageContext } from './Page context kit.mjs';

const words = ['--words', 'tak'];

function shop(e, surface = null) {
  e.ok(['init', 'a shop that sells', '--check', `fast=${script(e, 'check.mjs', 'process.exit(0)\n')}`, ...words]);
  e.ok(['add', 'money is right', '--kind', 'requirement', '--plain', 'Money adds up.', ...words]);
  e.ok(['add', 'invoices add up', '--kind', 'requirement', '--from', '1', '--plain', 'Every invoice adds up.', '--c', '[owner] every invoice adds up', ...words]);
  e.older(['add', 'build the invoice total', '--from', '2', '--c', '[see] the total shows', ...words]);
  if (surface) e.ok(['set', 'surface.cmd', surface, '--words', 'w']);
  const wt = wtOf(e.ok(['dispatch', '3']));
  fs.mkdirSync(path.join(wt, 'src'), { recursive: true });
  fs.writeFileSync(path.join(wt, 'src', 'total.mjs'), 'export const total = 1;\n');
  git(wt, 'add', '-A');
  git(wt, 'commit', '-q', '-m', 'the invoice total');
  const r = e.run(['report', 'B1', '-'], { cwd: wt, input: JSON.stringify({ cards: { 3: { state: 'done', proof: 'the total shows' } } }) });
  assert.equal(r.code, 0, r.all);
  e.ok(['see', '3', '--note', 'looked', '--by', 'tester']);
  if (e.json(['show', 'B1']).state !== 'landed') e.ok(['land', 'B1']);
  e.ok(['tick', '2', '--words', 'ok']);
  commitFile(e.dir, 'src/export.mjs', 'export const out = 1;\n', 'an export no card brought');
}

function branchPage(e, no) {
  const ctx = pageContext('index.html');
  ctx.STATE = e.json(['board']);
  ctx.NO = String(no);
  return vm.runInContext("(() => { S.st = STATE; S.M = buildModel(S.st); WL.period = 'day'; const D = wlData(); return vWallBranch(D, NO === 'none' ? wlNone(D) : D.nodes.get(NO)); })()", ctx);
}

test('the branch page says what no requirement claims under it, beside the requirement it holds with its proof; the place with no branch names the surface item that no requirement names', withEnv({}, (e) => {
  shop(e, script(e, 'surface.mjs', "console.log('invoice --void');\n"));
  const branch = branchPage(e, 2);
  assert.match(branch, /<p class="wl-sub" data-k="wl-outside">Not in the tree: 1 file nobody claims\.<\/p>/);
  assert.match(branch, /<b>2<\/b><span class="wl-row-t">Every invoice adds up\.<\/span><span class="wl-chip tick">your tick<\/span>/);
  assert.match(branch, /1 requirement, 1 proven/);
  assert.match(branchPage(e, 'none'), /data-k="wl-outside">Not in the tree: [^<]*1 thing the product shows that nobody describes/);
}));

test('with no surface command set the branch page says the board lists no surface; a surface command that ends with a failure says the surface is not measured, and why', withEnv({}, (e) => {
  shop(e);
  assert.match(branchPage(e, 2), /data-k="wl-outside">Not in the tree: 1 file nobody claims\. The board lists no surface\.<\/p>/);
  e.ok(['set', 'surface.cmd', script(e, 'broken.mjs', 'process.exit(3)\n'), '--words', 'w']);
  assert.match(branchPage(e, 2), /data-k="wl-outside">Not in the tree: 1 file nobody claims\. The surface is not measured: the surface command ended with 3\.<\/p>/);
}));
