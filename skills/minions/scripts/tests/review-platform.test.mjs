import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { launchSpec } from '../lib/runners.mjs';
import { withEnv } from './helpers.mjs';


function cmdBreaksOut(line) {
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') quoted = !quoted;
    else if (!quoted && ch === '^') i++;
    else if (!quoted && '&|<>'.includes(ch)) return line.slice(i);
  }
  return null;
}

test('a runner that resolves to a .cmd file gets every argument through cmd.exe as one argument', () => {
  const prog = path.join(path.sep === '\\' ? 'C:\\tools' : '/tools', 'claude.cmd');
  const model = 'sonnet" & echo injected & "';
  const spec = launchSpec([prog, '-p', 'You are a Minions worker. Run: minions brief B3.', '--model', model], { PATH: '' }, 'win32');
  assert.equal(spec.argv[1], '/d');
  const line = spec.argv[spec.argv.length - 1].replace(/^"|"$/g, '');
  assert.equal(cmdBreaksOut(line), null, line);
});

test('a refusal\'s try: line keeps the caller\'s --root, so it works when run as printed', withEnv({ git: false }, (e) => {
  e.ok(['init', 'the goal', '--words', 'go']);
  const r = e.run(['goal', 'a sharper goal', '--root', e.dir], { cwd: e.base });
  assert.equal(r.code, 1, r.all);
  const tryLine = r.err.match(/^try: (.*)$/m)?.[1] ?? '';
  assert.match(tryLine, /--root/, tryLine);
}));
