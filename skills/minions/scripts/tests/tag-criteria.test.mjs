import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from './helpers.mjs';

const OLD_WORD = /\bseries\b/i;
const silent = (text, what) => assert.doesNotMatch(text, OLD_WORD, what);

test('the commands of earlier versions are refused with the command to run in their place and record nothing', withEnv({ git: false }, (e) => {
  e.ok(['init', 'g', '--words', 'go']);
  const before = e.events().length;
  const refused = [
    [['list', 'series'], /^do: .* list tags$/m],
  ];
  for (const [args, hint] of refused) {
    const r = e.run(args);
    assert.equal(r.code, 1, args.join(' '));
    assert.match(r.err, hint, args.join(' '));
    silent(r.err.replace(/^do: .*$/m, ''), args.join(' '));
  }
  assert.equal(e.events().length, before);
  silent(e.ok(['help']), 'help');
}));
