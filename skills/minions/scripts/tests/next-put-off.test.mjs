import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv } from './helpers.mjs';

const TEXT = ['Invoices', 'Every invoice shows the tax.', 'Invoices go out on paper.', 'Invoices go out by e-mail.', 'Prices are in euro.'].join('\n');

function copy(e, ref, text, more = []) {
  const file = path.join(e.dir, `copy-${Date.now()}-${Math.random().toString(36).slice(2)}.txt`);
  fs.writeFileSync(file, text);
  try {
    return e.ok(['source', ref, '--file', file, ...more]);
  } finally {
    fs.rmSync(file, { force: true });
  }
}

// requirement 1 shows the tax, requirement 2 is the paper invoices, card 3 hangs under requirement 2
function tree(e) {
  e.ok(['init', 'g', '--words', 'go']);
  e.ok(['add', 'invoices show the tax', '--kind', 'requirement', '--words', 'agreed']);
  e.ok(['add', 'invoices on paper', '--kind', 'requirement', '--words', 'agreed']);
  e.ok(['add', 'a paper invoice total', '--from', '2', '--c', '[see] shown', '--words', 'w']);
  copy(e, 'confluence:Billing', TEXT, ['--day', '2026-12-01']);
}

const waitingNames = (out) => [...out.matchAll(/^\d+\. ((?:C|X)\d+) waits:/gm)].map((m) => m[1]);

test('a proposed pruning and a change the owner puts off with later leave the next moves, and both come back with later --back', withEnv({ git: false }, (e) => {
  tree(e);
  // X1 is a proposal, then his words put it in force; lifting it is a change only he may apply (C1)
  e.ok(['prune', '--branch', '2', 'invoices on paper', '--why', 'every customer gets them by e-mail']);
  e.ok(['prune', 'X1', '--words', 'tak']);
  e.ok(['prune', 'lift', 'X1', '--why', 'the client prints them after all']);
  // X2 is a proposal the owner has not answered
  e.ok(['prune', '--branch', '1', 'invoices show the tax', '--why', 'nobody reads the tax line']);

  assert.deepEqual(waitingNames(e.ok(['next'])).sort(), ['C1', 'X2']);

  e.ok(['later', 'C1', '--words', 'później']);
  e.ok(['later', 'X2', '--words', 'później']);
  assert.deepEqual(waitingNames(e.ok(['next'])), [], 'put off, neither is in the next moves');
  assert.deepEqual(waitingNames(e.ok(['owner'])), [], 'put off, neither is on For you');

  e.ok(['later', 'C1', '--back', '--words', 'wracamy']);
  e.ok(['later', 'X2', '--back', '--words', 'wracamy']);
  assert.deepEqual(waitingNames(e.ok(['next'])).sort(), ['C1', 'X2'], 'brought back, both are in the next moves again');
}));
