import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from './helpers.mjs';
import { COMMANDS } from '../lib/commands.mjs';

test('help lists every command and prints what each one is for and what it takes', withEnv({}, (e) => {
  const listed = e.ok(['help']).split('\n');
  for (const [name, spec] of Object.entries(COMMANDS)) {
    if (!spec.hidden) assert.ok(listed.includes(`  ${spec.usage}`), `help lists ${name}`);
    assert.match(spec.purpose, /^[A-Z].*\.$/, `${name} says what it is for in a sentence`);
    const shown = e.ok(['help', name]);
    assert.equal(shown, `minions ${spec.usage}\n  ${spec.purpose}\n`, `help ${name}`);
    if (name !== 'help') assert.equal(e.ok([name, '--help'], name === 'use' ? { processes: true } : {}), shown, `${name} --help`);
  }
}));
