import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from '../board.mjs';
import { POSIX } from '../Say kit.mjs';
import { ON_TRIAL, beaten } from '../Shared present kit.mjs';
import { holdsBoth, meetings } from '../Meeting acts kit.mjs';

test('of two acts made at one moment on two machines the later one is refused, names who was first and leaves nothing where the board does not take it after the other, and both stand where it does, whichever of the two was first', POSIX, withEnv(ON_TRIAL, (e) => {
  const { apart, pairs } = meetings(e);
  for (const swapped of [false, true]) {
    const { origin, machines: [one, two], there } = apart(`first ${swapped ? 'b' : 'a'}`);
    const played = pairs(swapped);
    for (const { name, first, second, says, itself } of played) {
      const raced = beaten(e, origin, two, first);
      const r = one.run(...second);
      const told = `${name}\n${raced()}\n${r.all}`;
      assert.doesNotMatch(told, /^minions: .*\n[^]*^minions: /m, told);
      if (says) {
        assert.notEqual(r.code, 0, told);
        assert.match(r.all, itself ?? says, told);
        assert.match(r.all, /; nothing is (written|recorded)$/m, told);
        assert.equal(there(), two.tip(), `nothing but the first act is there: ${told}`);
      } else assert.equal(r.code, 0, told);
    }
    for (const m of [one, two]) m.ok('sync');
    assert.deepEqual([one.tip(), two.tip()], [there(), there()]);
    assert.doesNotMatch(one.ok('next'), /set aside/);
    assert.deepEqual([one, two].flatMap((m) => holdsBoth(m, played)), []);
  }
}));
