import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withEnv } from './helpers.mjs';
import { append } from '../lib/store.mjs';

// no command of this copy writes such an edit without the line for him, and a clone with an older copy does
test('an edit a clone with an older copy wrote, which makes an accepted matter a requirement, reads here as waiting for his yes', withEnv({ traces: true }, (e) => {
  e.ok(['init', 'a shop that sells', '--words', 'go']);
  const no = Number(e.ok(['add', 'call them', '--result', 'record', '--words', 'do it']).match(/^(\d+) /m)[1]);
  const { id } = e.events().find((x) => x.do === 'card.add');
  append(e.dir, { by: 'lead' }, [{ do: 'card.edit', card: id, set: { kind: 'requirement', result: 'merge', criteria: [{ text: 'they are called', by: 'see' }] } }], e.env());
  const column = e.json(['show', String(no)]).column;
  assert.ok(!['agreed', 'delivered'].includes(column), `requirement ${no} reads ${column}`);
}));
