import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from '../board.mjs';
import { ON_TRIAL } from '../Shared present kit.mjs';
import { holdsBoth, meetings } from '../Meeting acts kit.mjs';

test('of the acts that one machine makes without the remote, each that the board does not take after what the other machine wrote is set aside with who was first and named by next, and every other stands, whichever of the two was first', withEnv(ON_TRIAL, (e) => {
  const { apart, pairs } = meetings(e);
  for (const swapped of [false, true]) {
    const { machines: [one, two], there } = apart(`first ${swapped ? 'b' : 'a'}`);
    const played = pairs(swapped).filter(({ once }) => !once);
    one.goesAway();
    for (const { second } of played) one.ok(...second);
    for (const { first } of played) two.ok(...first);
    one.comesBack();
    const synced = one.ok('sync');
    const next = one.ok('next');
    const refused = played.filter(({ says }) => says);
    for (const said of [synced, next]) {
      const lines = said.split('\n').filter((line) => line.startsWith('set aside'));
      assert.equal(lines.length, refused.length, said);
      refused.forEach(({ name, says }, i) => assert.match(lines[i], says, name));
    }
    assert.match(synced, new RegExp(`sent ${played.length - refused.length} acts`));
    two.ok('sync');
    assert.deepEqual([one.tip(), two.tip()], [there(), there()]);
    assert.doesNotMatch(two.ok('next'), /set aside/);
    assert.deepEqual([one, two].flatMap((m) => holdsBoth(m, played)), []);
  }
}));
