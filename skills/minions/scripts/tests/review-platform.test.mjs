import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchSpec } from '../lib/runners.mjs';
import { withEnv } from './helpers.mjs';

const todo = (why) => (process.env.MINIONS_REVIEW_STRICT ? {} : { todo: why });
const PAGE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'page');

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

test('a runner that resolves to a .cmd file gets every argument through cmd.exe as one argument', todo('winQuote escapes a double quote as \\" which cmd.exe does not honour, so text after it is run as cmd syntax'), () => {
  const prog = path.join(path.sep === '\\' ? 'C:\\tools' : '/tools', 'claude.cmd');
  const model = 'sonnet" & echo injected & "';
  const spec = launchSpec([prog, '-p', 'You are a Minions worker. Run: minions brief B3.', '--model', model], { PATH: '' }, 'win32');
  assert.equal(spec.argv[1], '/d');
  const line = spec.argv[spec.argv.length - 1].replace(/^"|"$/g, '');
  assert.equal(cmdBreaksOut(line), null, line);
});

test('a refusal\'s try: line keeps the caller\'s --root, so it works when run as printed', todo('ctx.retry drops --root, so from outside the record the printed command finds no record'), withEnv({ git: false }, (e) => {
  e.ok(['init', 'the goal']);
  const r = e.run(['goal', 'a sharper goal', '--root', e.dir], { cwd: e.base });
  assert.equal(r.code, 1, r.all);
  const tryLine = r.err.match(/^try: (.*)$/m)?.[1] ?? '';
  assert.match(tryLine, /--root/, tryLine);
}));

test('the board page is the six-screen application and ships its two fonts with their licences', todo('page/index.html is a placeholder with counts only, and page/fonts/ does not exist'), () => {
  const html = fs.readFileSync(path.join(PAGE, 'index.html'), 'utf8');
  for (const screen of ['Your turn', 'Board', 'Live', 'Series', 'Rules', 'Health']) assert.ok(html.includes(screen), `no screen ${screen}`);
  const fonts = fs.existsSync(path.join(PAGE, 'fonts')) ? fs.readdirSync(path.join(PAGE, 'fonts')) : [];
  assert.ok(fonts.some((f) => /inter/i.test(f)) && fonts.some((f) => /jetbrains/i.test(f)), `fonts: ${fonts.join(', ') || 'none'}`);
  assert.ok(fonts.some((f) => /(licen[cs]e|ofl)/i.test(f)), 'no licence file');
});
