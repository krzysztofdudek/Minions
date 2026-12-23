import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { SCRIPT, withEnv } from './helpers.mjs';

const HEAD = '\n## What a tag, an area and a kind of agent are for\n';
const argv = (line) => [...line.matchAll(/"([^"]*)"|(\S+)/g)].map((m) => m[1] ?? m[2]).slice(1);

// each code block of the section holds the commands of one example, run in order on an empty folder
function examples() {
  const guide = fs.readFileSync(path.join(path.dirname(SCRIPT), '..', '..', '..', 'docs', 'guide.md'), 'utf8');
  const start = guide.indexOf(HEAD);
  assert.ok(start >= 0, 'the guide has the section');
  const part = guide.slice(start, guide.indexOf('\n## One board per topic\n', start));
  const blocks = [...part.matchAll(/```\n([\s\S]*?)```/g)].map((m) => m[1].split('\n').filter((l) => l.startsWith('minions ')));
  assert.equal(blocks.length, 2, 'two examples: the release and the move');
  return blocks;
}

const [release, move] = examples();

test('the release example of the guide runs as written on an empty folder, and each of its three rules holds where its scope says', withEnv({}, (e) => {
  const outs = release.map((line) => e.ok(argv(line)));
  const [tag, area, lead, card] = outs.slice(-4);
  assert.match(tag, /Every release names each feature in its notes/);
  assert.match(tag, /\[tag release:0\.5\.0\]/);
  assert.match(area, /Prices in the cart include tax/);
  assert.match(area, /\[area cart\]/);
  assert.match(lead, /Every release names each feature in its notes/);
  assert.match(lead, /Prices in the cart include tax/);
  assert.match(card, /The old search box stays until the new one is confirmed/);
  assert.match(card, /\[card 4\]/);
}));

test('the move example of the guide runs as written on an empty folder, and the search rule lands on its area', withEnv({}, (e) => {
  const outs = move.map((line) => e.ok(argv(line)));
  assert.match(outs.at(-1), /\[area search\]: Search results link to the product page/);
  assert.match(outs.at(-1), /^## Rules on area search and above it/m);
}));
