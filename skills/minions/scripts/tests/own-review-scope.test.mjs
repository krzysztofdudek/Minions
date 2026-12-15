import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withEnv, makeRepo, git, oneLocalDay } from './helpers.mjs';

const TOPIC = ['Topics', '2026.12.14 - Notes'];
const REPORT = JSON.stringify({ cards: { 1: { state: 'done', proof: 'Note.md holds what we found' } }, not_covered: 'nothing' });

test("a review before finishing a batch worked in place on a board with no code repository names what changed in the board's checkout", oneLocalDay(withEnv({ git: false }, (e) => {
  e.ok(['init', 'notes', '--words', 'go']);
  e.ok(['set', 'review.standard', 'before', '--words', 'w']);
  e.ok(['add', 'write what we found', '--c', '[see] the note says what we found', '--words', 'w']);
  e.ok(['dispatch', '1']);
  fs.writeFileSync(path.join(e.dir, 'Note.md'), 'what we found\n');
  e.ok(['report', 'B1', '-'], { cwd: e.dir, input: REPORT });
  e.ok(['review', 'B1'], { cwd: e.dir });
  const brief = e.ok(['brief', 'V1'], { cwd: e.dir });
  assert.ok(brief.includes(`what changed in ${fs.realpathSync(e.dir)} since B1 was dispatched: Note.md`), brief);
  assert.ok(!/-\.\.-|null\.\.null/.test(brief), brief);
})));

test("a review before finishing a batch worked in place in a workspace that carries its record names what changed in the board's folder", oneLocalDay(withEnv({ git: false }, (e) => {
  const workspace = makeRepo(path.join(e.base, 'Workspace'));
  const folder = path.join(workspace, ...TOPIC);
  fs.mkdirSync(folder, { recursive: true });
  e.ok(['init', 'notes of a topic', '--words', 'go', '--shared'], { cwd: folder });
  e.ok(['set', 'review.standard', 'before', '--words', 'w'], { cwd: folder });
  e.ok(['add', 'write what we found', '--c', '[see] the note says what we found', '--words', 'w'], { cwd: folder });
  git(workspace, 'add', '-A');
  git(workspace, 'commit', '-q', '-m', 'board');
  e.ok(['dispatch', '1'], { cwd: folder });
  fs.writeFileSync(path.join(folder, 'Note.md'), 'what we found\n');
  git(workspace, 'add', '-A');
  git(workspace, 'commit', '-q', '-m', 'note');
  e.ok(['report', 'B1', '-'], { cwd: folder, input: REPORT });
  e.ok(['review', 'B1'], { cwd: folder });
  const brief = e.ok(['brief', 'V1'], { cwd: folder });
  assert.ok(brief.includes(`what changed in ${fs.realpathSync(folder)} since B1 was dispatched: Note.md`), brief);
  assert.ok(!/-\.\.-|null\.\.null/.test(brief), brief);
})));
