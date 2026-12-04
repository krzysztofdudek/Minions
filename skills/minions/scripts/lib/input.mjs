import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Refusal, UsageError } from './util.mjs';
import { parseLabel } from './ids.mjs';

export function splitTokens(tokens) {
  return tokens.flatMap((t) => String(t).split(/[\s,]+/)).map((t) => t.trim()).filter(Boolean);
}

export function parseCards(ctx, tokens, { all, what = 'cards', allowEmpty = false } = {}) {
  const b = ctx.board();
  const parts = splitTokens(tokens);
  if (!parts.length && !allowEmpty) throw new UsageError(`which ${what}?`, ctx.retry('<cards>'));
  const out = [];
  const seen = new Set();
  let interpreted = false;
  const push = (c) => {
    if (!seen.has(c.id)) {
      seen.add(c.id);
      out.push(c);
    }
  };
  for (const raw of parts) {
    const t = raw.replace(/^#/, '');
    let m;
    if (t.toLowerCase() === 'all') {
      interpreted = true;
      (all ? all() : [...b.cards.values()]).forEach(push);
    } else if ((m = t.match(/^tag:(.+)$/i))) {
      interpreted = true;
      const list = [...b.cards.values()].filter((c) => c.tags.includes(m[1]) && (!all || all().includes(c)));
      if (!list.length) throw new Refusal(`no card carries the tag ${m[1]}`, ctx.cmd('list cards'));
      list.forEach(push);
    } else if ((m = t.match(/^(\d+)-(\d+)$/))) {
      interpreted = true;
      const [lo, hi] = [Number(m[1]), Number(m[2])].sort((x, y) => x - y);
      for (let i = lo; i <= hi; i++) {
        const c = b.find('card', i);
        if (c) push(c);
      }
    } else {
      const p = parseLabel(t);
      if (!p || p.kind !== 'card') throw new Refusal(`${raw} is not a card number`, ctx.cmd('list cards'));
      const c = b.find('card', p.no);
      if (!c) throw new Refusal(`there is no card ${p.no}`, ctx.cmd('list cards'));
      push(c);
    }
  }
  if (interpreted) ctx.readAs(`cards ${out.map((c) => c.no).join(' ') || '(none)'}`);
  if (!out.length && !allowEmpty) throw new Refusal(`no ${what} match ${parts.join(' ')}`, ctx.cmd('list cards'));
  return out;
}

const RUN_RE = /^\s*\[(run|test|check)(?::([^\]\s]+))?\]\s*/i;
const SEE_RE = /^\s*\[(see|read|review)\]\s*/i;
const OWNER_RE = /^\s*\[owner\]\s*/i;

export function parseCriterion(text, landCheck) {
  let m;
  if ((m = String(text).match(RUN_RE))) {
    const c = { text: text.slice(m[0].length).trim(), by: 'run' };
    if (m[2]) c.check = m[2];
    return { c };
  }
  if ((m = String(text).match(SEE_RE))) return { c: { text: text.slice(m[0].length).trim(), by: 'see' } };
  if ((m = String(text).match(OWNER_RE))) return { c: { text: text.slice(m[0].length).trim(), by: 'owner' } };
  return { c: { text: String(text).trim(), by: landCheck ? 'run' : 'see' }, guessed: true };
}

export function parseCriteria(ctx, list, landCheck) {
  const out = [];
  const guessed = [];
  for (const t of list ?? []) {
    if (t == null || String(t).trim() === '') continue;
    if (typeof t === 'object') {
      out.push({ text: t.text, by: t.by ?? (landCheck ? 'run' : 'see'), ...(t.check ? { check: t.check } : {}) });
      continue;
    }
    const r = parseCriterion(t, landCheck);
    out.push(r.c);
    if (r.guessed) guessed.push(r.c.text);
  }
  if (guessed.length) ctx.readAs(`${guessed.map((g) => `"${g}"`).join(', ')} as [${landCheck ? 'run' : 'see'}]: ${guessed.length === 1 ? 'it has' : 'they have'} no marker`);
  return out;
}

export function criterionText(c) {
  const m = c.by === 'run' ? (c.check ? `[run:${c.check}]` : '[run]') : `[${c.by}]`;
  return `${m} ${c.text}`;
}

export function readJsonInput(ctx, lbl) {
  const a = ctx.args;
  let text;
  let inbox = null;
  if (a.has('file')) {
    const f = path.resolve(ctx.cwd, a.get('file'));
    try {
      text = fs.readFileSync(f, 'utf8');
    } catch {
      throw new Refusal(`cannot read ${f}`, ctx.retry(`--file <path>`, { drop: ['file'] }));
    }
  } else if (a.pos.includes('-')) {
    text = ctx.stdin();
  } else if (lbl) {
    const own = ctx.local('inbox', `${lbl}.json`);
    inbox = [own, spareInbox(ctx, lbl)].find((f) => fs.existsSync(f)) ?? inboxPath(ctx, lbl);
    try {
      text = fs.readFileSync(inbox, 'utf8');
    } catch {
      throw new UsageError(`no input: write the JSON into ${inbox}, or pass --file <path>, or - for stdin`, ctx.retry(`--file <path>`));
    }
  } else {
    throw new UsageError('no input: pass --file <path>, or - for stdin', ctx.retry('--file <path>'));
  }
  try {
    return { data: JSON.parse(text.replace(/^﻿/, '')), inbox };
  } catch (e) {
    throw new Refusal(`the input is not JSON: ${e.message}`, inbox ? `do: fix ${inbox}, then ${ctx.retry()}` : `do: fix the JSON, then ${ctx.retry()}`);
  }
}

function spareInbox(ctx, lbl) {
  const tag = crypto.createHash('sha256').update(ctx.root).digest('hex').slice(0, 10);
  return path.join(os.tmpdir(), `minions-inbox-${tag}-${lbl}.json`);
}

export function inboxPath(ctx, lbl) {
  const own = ctx.local('inbox', `${lbl}.json`);
  if (!/\s/.test(own)) return own;
  const spare = spareInbox(ctx, lbl);
  return /\s/.test(spare) ? own : spare;
}

export function removeInbox(file) {
  if (file) fs.rmSync(file, { force: true });
}
