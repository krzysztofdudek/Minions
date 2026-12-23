import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Refusal, UsageError } from './util.mjs';
import { parseLabel, compareNos } from './ids.mjs';
import { tagArg } from './tags.mjs';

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
      const tag = tagArg(ctx, m[1]);
      const list = b.tagCards(tag).filter((c) => !all || all().includes(c));
      if (!list.length) throw new Refusal(`no card carries the tag ${tag} or a tag under it`, ctx.cmd('list cards'));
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
      const c = b.wholeOf(b.find('card', p.no));
      if (!c) throw new Refusal(`there is no card ${p.no}`, ctx.cmd('list cards'));
      push(c);
    }
  }
  if (interpreted) ctx.readAs(`cards ${out.map((c) => c.no).join(' ') || '(none)'}`);
  if (!out.length && !allowEmpty) throw new Refusal(`no ${what} match ${parts.join(' ')}`, ctx.cmd('list cards'));
  return out;
}

const SELECTOR_HOW = 'kind:, area:, tag:, by:, class:, ref:, state:agreed, from:remark or from:review, every part of the selector holding together';

// A selector reads as the --accepts of a rule: every part holds for the card. Dropped cards are never in it.
export function selectCards(ctx, raw, { what = 'cards' } = {}) {
  const parts = String(raw ?? '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) throw new UsageError('--select needs a selector, such as "kind:requirement area:billing"', ctx.retry('--select "<selector>"', { drop: ['select'] }));
  for (const p of parts) {
    if (!/^(kind|area|tag|by|class|ref):.+/.test(p) && !['from:remark', 'from:review', 'state:agreed'].includes(p)) throw new Refusal(`selector ${p} means nothing: use ${SELECTOR_HOW}; nothing is recorded`, ctx.retry('--select "<selector>"', { drop: ['select'] }));
  }
  const selector = parts.map((p) => (p.startsWith('tag:') ? 'tag:' + tagArg(ctx, p.slice(4)) : p)).join(' ');
  const b = ctx.board();
  const out = [...b.cards.values()].filter((c) => c.mark !== 'dropped' && b.acceptsMatch(selector, c, c.by)).sort(compareNos);
  if (!out.length) throw new Refusal(`no ${what} match the selector "${selector}"; nothing is recorded`, ctx.cmd('list cards'));
  ctx.readAs(`cards ${out.map((c) => c.no).join(' ')}`);
  return { selector, cards: out };
}

const RUN_RE = /^\s*\[(run|test|check)(?::([^\]\s]+))?\]\s*/i;
const SEE_RE = /^\s*\[(see|read|review)\]\s*/i;
const OWNER_RE = /^\s*\[owner\]\s*/i;

export function parseCriterion(text, landCheck) {
  const r = read(text, landCheck);
  // a missing value written into a text reads as its name
  if (/^(undefined|null)?$/i.test(String(r.c.text))) r.nothing = true;
  return r;
}

function read(text, landCheck) {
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

const saysNothing = (t) => {
  const text = t != null && typeof t === 'object' ? t.text : t;
  return text == null || !!parseCriterion(String(text), false).nothing;
};

// the refusal of a list with a criterion that says nothing, or null: every way in asks it before it records anything
export function emptyCriterion(list) {
  const all = list ?? [];
  const i = all.findIndex(saysNothing);
  if (i < 0) return null;
  return `criterion ${i + 1}, ${JSON.stringify(all[i]) ?? 'undefined'}, says nothing: a criterion says what must hold, in words a check can prove`;
}

// a finding is filed ready to decide: it names how its fix is checked, by a [run] or [see] criterion, or, where it may, by a probe that fails now
export function checkMissing(list, landCheck, { probe = null, probeCounts = true, field = 'criteria' } = {}) {
  const given = (list ?? []).filter((t) => t != null && String(typeof t === 'object' ? t.text ?? '' : t).trim());
  const by = (t) => (typeof t === 'object' ? t.by ?? (landCheck ? 'run' : 'see') : parseCriterion(t, landCheck).c.by);
  if (given.some((t) => by(t) !== 'owner')) return null;
  if (probeCounts && probe && String(probe).trim()) return null;
  const owner = given.length ? ': an [owner] criterion is ticked by the owner alone' : '';
  return `has no [run] or [see] criterion${owner}; give it "${field}": ["[run] <what a test shows once it is fixed>"] or ["[see] <what a person sees once it is fixed>"]${probeCounts ? ', or a "probe" that fails now' : ''}`;
}

export function parseCriteria(ctx, list, landCheck) {
  const out = [];
  const guessed = [];
  const empty = emptyCriterion(list);
  if (empty) throw new Refusal(`${empty}; nothing is recorded`, ctx.retry('', { map: Object.fromEntries(['c', 'add-c', 'replace-c'].map((f) => [f, (v) => (saysNothing(v) ? '<the criterion as a sentence, with its marker>' : v)])) }));
  for (const t of list ?? []) {
    if (typeof t === 'object') {
      out.push({ text: t.text, by: t.by ?? (landCheck ? 'run' : 'see'), ...(t.check ? { check: t.check } : {}) });
      continue;
    }
    const r = parseCriterion(t, landCheck);
    if (/^\d+$/.test(r.c.text)) throw bareNumber(ctx, r.c.text);
    out.push(r.c);
    if (r.guessed) guessed.push(r.c.text);
  }
  if (guessed.length) ctx.readAs(`${guessed.map((g) => `"${g}"`).join(', ')} as [${landCheck ? 'run' : 'see'}]: ${guessed.length === 1 ? 'it has' : 'they have'} no marker`);
  return out;
}

function bareNumber(ctx, text) {
  const map = Object.fromEntries(['c', 'add-c', 'replace-c'].map((f) => [f, (v) => (/^(\[[a-z:]+\]\s*)?\d+$/.test(String(v).trim()) ? '<the criterion as a sentence, with its marker>' : v)]));
  return new Refusal(`"${text}" is a bare number, and a criterion says what must hold, in words a check can prove; nothing is recorded`, ctx.retry('', { map }));
}

// an option the form of a command does not read, where only the record says which form this is
export function refuseDropped(ctx, names, what) {
  const given = names.filter((f) => ctx.args.has(f));
  if (!given.length) return;
  throw new UsageError(`${ctx.command} takes ${given.map((f) => `--${f}`).join(' ')} only for ${what}: it would be dropped here; nothing is recorded`, ctx.retry('', { drop: given }));
}

export function criterionText(c) {
  const m = c.by === 'run' ? (c.check ? `[run:${c.check}]` : '[run]') : `[${c.by}]`;
  return `${m} ${c.text}`;
}

export function readJsonInput(ctx, lbl, from) {
  const a = ctx.args;
  let text;
  let inbox = null;
  if (from === '-') {
    text = ctx.stdin();
  } else if (from !== undefined || a.has('file')) {
    const f = path.resolve(ctx.cwd, from ?? a.get('file'));
    try {
      text = fs.readFileSync(f, 'utf8');
    } catch {
      throw new Refusal(`cannot read ${f}`, ctx.retry(from === undefined ? `--file <path>` : '--parts <file>', { drop: [from === undefined ? 'file' : 'parts'] }));
    }
  } else if (a.pos.includes('-')) {
    text = ctx.stdin();
  } else if (lbl) {
    inbox = inboxPath(ctx, lbl);
    try {
      text = fs.readFileSync(inbox, 'utf8');
    } catch {
      throw new UsageError(`no input: write the JSON into ${inbox}, or pass --file <path>, or - for stdin`, ctx.retry(`--file <path>`));
    }
  } else {
    throw new UsageError('no input: pass --file <path>, or - for stdin', ctx.retry('--file <path>'));
  }
  try {
    return { data: JSON.parse(text.replace(/^﻿/, '')), inbox, text };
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
