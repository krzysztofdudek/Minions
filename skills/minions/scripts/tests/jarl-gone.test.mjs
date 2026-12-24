import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from './helpers.mjs';

test('help lists no import of a Jarl loop and no series command', withEnv({}, (e) => {
  const help = e.ok(['help']);
  assert.doesNotMatch(help, /^ {2}import\b/m, 'no command brings a loop over');
  assert.doesNotMatch(help, /^ {2}series\b/m, 'the old name of the tag command is not listed');
  assert.match(help, /^ {2}tag \[<tag>\]/m, 'the tag command is still listed');
  for (const args of [['import', 'jarl', e.dir], ['series', 'rel']]) {
    const r = e.run(args);
    assert.notEqual(r.code, 0, args.join(' '));
    assert.match(r.all, new RegExp(`unknown command ${args[0]}\\n`), args.join(' '));
  }
}));
