import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from '../board.mjs';

const OLD_WORD = /\bseries\b/i;
const silent = (text, what) => assert.doesNotMatch(text, OLD_WORD, what);

test('the commands of earlier versions are refused with the command to run in their place and record nothing', withEnv({ git: false }, (e) => {
  e.board('g');
  const refused = [
    [['list', 'series'], /^do: .* list tags$/m],
  ];
  for (const [args, hint] of refused) {
    let r;
    assert.equal(e.wrote(() => { r = e.run(args); }), false, args.join(' '));
    assert.equal(r.code, 1, args.join(' '));
    assert.match(r.err, hint, args.join(' '));
    silent(r.err.replace(/^do: .*$/m, ''), args.join(' '));
  }
  silent(e.ok(['help']), 'help');
}));
