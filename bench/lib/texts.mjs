import fs from 'node:fs';
import path from 'node:path';
import { jarlPaths } from './jarl-driver.mjs';
import { MINIONS_ROOT } from './minions-driver.mjs';

export function description(text) {
  const m = text.replace(/\r\n/g, '\n').match(/^---\n([\s\S]*?)\n---/);
  if (!m) return '';
  const line = m[1].split('\n').find((l) => l.startsWith('description:'));
  return line ? line.slice('description:'.length).trim() : '';
}

const read = (f) => fs.readFileSync(f, 'utf8');

export function measureTexts(jarlDir) {
  const out = { minions: {}, jarl: null };
  const skill = read(path.join(MINIONS_ROOT, 'skills', 'minions', 'SKILL.md'));
  out.minions.skill = skill.length;
  out.minions.skillDescription = description(skill).length;
  out.minions.agents = {};
  for (const role of ['worker', 'reviewer', 'lead']) {
    const t = read(path.join(MINIONS_ROOT, 'agents', `${role}.md`));
    out.minions.agents[role] = { file: t.length, description: description(t).length };
  }
  if (jarlDir) {
    const p = jarlPaths(jarlDir);
    const s = read(p.skill);
    out.jarl = { skill: s.length, skillDescription: description(s).length, reference: read(p.reference).length };
  }
  return out;
}
