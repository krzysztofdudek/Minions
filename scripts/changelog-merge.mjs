import fs from 'node:fs';
import { spawnSync } from 'node:child_process';

const [base, ours, theirs, size = '7', ...names] = process.argv.slice(2);
const n = Number(size);
// an older git passes %S, %X and %Y through as they are
const [baseName, ourName, theirName] = ['base', 'ours', 'theirs'].map((d, i) => (names[i] && !/^%[SXY]$/.test(names[i]) ? names[i] : d));
const r = spawnSync('git', ['merge-file', '-p', '--diff3', `--marker-size=${n}`, '-L', ourName, '-L', baseName, '-L', theirName, ours, base, theirs], { encoding: 'utf8' });
if (r.status === null || r.status < 0 || r.error) {
  process.stderr.write(r.stderr || String(r.error));
  process.exit(2);
}

const marker = (ch) => new RegExp(`^\\${ch}{${n}}(?: |\\r?\\n|$)`);
const [open, mid, sep, close] = ['<', '|', '=', '>'].map(marker);
const lines = r.stdout.split(/(?<=\n)/);
const out = [];
let left = 0;
for (let i = 0; i < lines.length; i++) {
  if (!open.test(lines[i])) {
    out.push(lines[i]);
    continue;
  }
  const head = lines[i];
  const part = { ours: [], base: [], theirs: [] };
  let at = 'ours';
  let tail = '';
  for (i++; i < lines.length; i++) {
    if (at === 'ours' && mid.test(lines[i])) at = 'base';
    else if (at !== 'theirs' && sep.test(lines[i])) at = 'theirs';
    else if (at === 'theirs' && close.test(lines[i])) { tail = lines[i]; break; }
    else part[at].push(lines[i]);
  }
  if (part.base.length === 0) {
    out.push(...part.ours, ...part.theirs);
    continue;
  }
  left++;
  out.push(head, ...part.ours, `${'='.repeat(n)}\n`, ...part.theirs, tail);
}

fs.writeFileSync(ours, out.join(''));
process.exit(left ? 1 : 0);
