import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tmpDir } from './helpers.mjs';
import { dirLock } from '../lib/util.mjs';

test('a taker that moved away a fresh lock and cannot put it back does not delete it', { todo: 'takeStale removes the moved lock when the rename back fails, so a fresh holder loses its lock while a third process holds the place: two holders at once' }, () => {
  const base = tmpDir();
  const realRename = fs.renameSync;
  try {
    const dir = path.join(base, 'lock');
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, 'owner'), '999999\n2020-01-01T00:00:00Z\ndead\n');
    const fresh = `${process.pid}\nnow\nholder-a\n`;
    let calls = 0;
    fs.renameSync = (from, to) => {
      calls++;
      if (calls === 1) {
        fs.writeFileSync(path.join(dir, 'owner'), fresh);
        realRename(from, to);
        fs.mkdirSync(dir);
        fs.writeFileSync(path.join(dir, 'owner'), `${process.pid}\nnow\nholder-c\n`);
        return;
      }
      return realRename(from, to);
    };
    try {
      dirLock(dir, { waitMs: 200, staleMs: null, pidCheck: true });
    } catch {}
    fs.renameSync = realRename;
    const holders = fs.readdirSync(base).map((d) => {
      try {
        return fs.readFileSync(path.join(base, d, 'owner'), 'utf8');
      } catch {
        return null;
      }
    });
    assert.ok(holders.includes(fresh), `holder A's lock is gone: ${JSON.stringify(holders)}`);
  } finally {
    fs.renameSync = realRename;
    fs.rmSync(base, { recursive: true, force: true });
  }
});
