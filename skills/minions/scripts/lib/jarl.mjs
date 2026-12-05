import fs from 'node:fs';
import path from 'node:path';
import { Refusal } from './util.mjs';

export const JARL_FORMAT = '4';

const BUILT_IN = {
  open: ['dispatchable'],
  'in-progress': ['lease'],
  done: ['settles-dependents', 'terminal', 'closes-record'],
  dropped: ['settles-dependents', 'terminal', 'needs-reason'],
  deferred: ['terminal', 'needs-reason'],
};

const LOG_LINE = /^- (\d{4}-\d{2}-\d{2} \d{2}:\d{2})(?: key (\d{8}T\d{4}-[a-z]{4}))?(?: tip)? by ([^·\n]+?) · ([^\n]*)$/;
const RULING_HEAD = /^## (\d{4}-\d{2}-\d{2}) · (.+?)\s*$/;
const RULING_META = /^\*\*(Waives review|Applies to|By|Supersedes|Superseded by|Settles|Area|Reach|Rule|Ratified|Rejected|Type log|Rule log):\*\*\s*(.*)$/;
const WITHDRAWN = '(withdrawn) ';
const OWNER_LINE = /^\[owner\]\s*/i;
// How Jarl marks an acceptance line a finding proposed and nobody agreed to yet.
const PROPOSED = 'Proposed by the finding';
const MORE_LINES = / \(\+\d+ more lines, whole text in [^)]*\)$/;

const read = (file) => fs.readFileSync(file, 'utf8').replace(/^﻿/, '').replace(/\r\n?/g, '\n');
const list = (v) => String(v ?? '').split(',').map((x) => x.trim()).filter(Boolean);
const issueNo = (v) => {
  const m = /^#?0*(\d+)$/.exec(String(v).trim());
  return m ? Number(m[1]) : null;
};

export function jarlDir(folder) {
  const abs = path.resolve(folder);
  if (path.basename(abs) === '.jarl' && fs.existsSync(path.join(abs, 'goal.md'))) return abs;
  return path.join(abs, '.jarl');
}

export function readJarlLoop(folder, retry) {
  const dir = jarlDir(folder);
  const goalFile = path.join(dir, 'goal.md');
  if (!fs.existsSync(goalFile)) throw new Refusal(`${folder} holds no Jarl loop: there is no .jarl/goal.md in it`, retry);
  const goal = read(goalFile);
  const format = /^Format: (.+?)\s*$/m.exec(goal)?.[1] ?? null;
  if (format !== JARL_FORMAT) {
    throw new Refusal(`the Jarl loop in ${folder} is of format ${format ?? 'none'}, and the import reads format ${JARL_FORMAT}, the one of Jarl 6.3 and 6.4; nothing is recorded`, 'do: convert the loop with Jarl to its record format 4, then import it again');
  }
  const profile = readProfile(dir);
  const issues = readIssues(dir);
  for (const i of issues) i.ownerLines = ownerLines(i.sections, profile.acceptance);
  const log = fs.existsSync(path.join(dir, 'log.md')) ? read(path.join(dir, 'log.md')).split('\n').map(parseLogLine).filter(Boolean) : [];
  const rulings = fs.existsSync(path.join(dir, 'decisions.md')) ? readRulings(read(path.join(dir, 'decisions.md'))) : [];
  foldLog(issues, log, profile);
  markAgreement(issues, log, rulings);
  return { dir, goal: goal.split('\n').find((l) => l.trim() && !l.startsWith('#'))?.trim() ?? null, format, issues, rulings };
}

function readProfile(dir) {
  const file = path.join(dir, 'profile.json');
  let statuses = BUILT_IN;
  let initial = 'open';
  let acceptance = null;
  if (fs.existsSync(file)) {
    const p = JSON.parse(read(file));
    acceptance = p?.['acceptance-heading'] ?? null;
    if (p && typeof p.statuses === 'object') {
      statuses = p.statuses;
      initial = p.initial ?? Object.keys(statuses)[0];
    }
  }
  return { statuses, initial, acceptance, has: (st, flag) => (statuses[st] ?? []).includes(flag) };
}

function readIssues(dir) {
  const at = path.join(dir, 'issues');
  if (!fs.existsSync(at)) return [];
  return fs.readdirSync(at).filter((f) => f.endsWith('.md')).map((f) => parseIssue(f, read(path.join(at, f)))).filter(Boolean).sort((a, b) => a.no - b.no);
}

function parseIssue(file, text) {
  const lines = text.split('\n');
  const head = lines.findIndex((l) => l.startsWith('# '));
  const m = head >= 0 ? /^# (\d+) · (.*)$/.exec(lines[head]) : null;
  const no = m ? Number(m[1]) : issueNo(/^(\d+)/.exec(file)?.[1] ?? '');
  if (no == null) return null;
  const fields = {};
  const sections = {};
  let section = null;
  for (const line of lines.slice(head + 1)) {
    const s = /^## (.+?)\s*$/.exec(line);
    if (s) {
      section = s[1];
      sections[section] = [];
      continue;
    }
    if (section) {
      sections[section].push(line);
      continue;
    }
    const f = /^\*\*([^*:]+):\*\*\s*(.*)$/.exec(line);
    if (f) fields[f[1]] = f[2].trim();
  }
  for (const k of Object.keys(sections)) sections[k] = sections[k].join('\n').trim();
  return {
    no, file, title: (m?.[2] ?? file.replace(/\.md$/, '')).trim(), key: fields.Key || null, header: fields.Status || null,
    kind: fields.Kind || null, priority: Number(fields.Priority) || null, tier: fields.Tier || null, tags: list(fields.Tags),
    after: list(fields.After).map(issueNo).filter((x) => x != null), parent: issueNo(fields.Parent ?? '') ?? null,
    why: sections.Why || null, sections, doc: lines.slice(head + 1).join('\n').trim(), moves: [], agreed: null,
  };
}

function ownerLines(sections, heading) {
  const under = (name) => Object.entries(sections).find(([k]) => k.toLowerCase() === name.toLowerCase())?.[1];
  const text = under('Acceptance') ?? (heading ? under(heading) : null) ?? '';
  return text.split('\n').map((l) => l.trim().replace(/^- /, '')).filter((l) => OWNER_LINE.test(l) && !l.startsWith(PROPOSED)).map((l) => l.replace(OWNER_LINE, '').trim()).filter(Boolean);
}

function parseLogLine(line) {
  const m = LOG_LINE.exec(line);
  return m ? { at: m[1], key: m[2] ?? null, by: m[3].trim(), text: m[4] } : null;
}

function issueOfLine(issues, l, id) {
  if (l.key) return issues.find((i) => i.key === l.key) ?? null;
  return issues.find((i) => i.no === id) ?? null;
}

function foldLog(issues, log, profile) {
  const names = Object.keys(profile.statuses).sort((a, b) => b.length - a.length).map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const move = new RegExp(`^(\\d+) → (${names.join('|')})(?= |$)(.*)$`);
  for (const l of log) {
    const filed = /^filed (\d+)\b/.exec(l.text);
    if (filed) {
      const i = issueOfLine(issues, l, Number(filed[1]));
      if (i) i.filedBy = l.by;
      continue;
    }
    const mv = move.exec(l.text);
    if (!mv) continue;
    const i = issueOfLine(issues, l, Number(mv[1]));
    if (!i) continue;
    const reason = mv[3].split(' · ').slice(1)[0]?.replace(MORE_LINES, '').trim() || null;
    i.moves.push({ to: mv[2], reason: reason && !/^(branch|model|worker|worktree) /.test(reason) ? reason : null, by: l.by, at: l.at });
  }
  for (const i of issues) {
    const last = i.moves[i.moves.length - 1];
    i.status = last?.to ?? i.header ?? profile.initial;
    i.reason = last?.reason ?? null;
    i.state = stateOf(profile, i.status);
  }
}

function stateOf(profile, status) {
  if (profile.has(status, 'closes-record')) return 'done';
  if (profile.has(status, 'terminal')) return profile.has(status, 'settles-dependents') ? 'dropped' : 'parked';
  return 'open';
}

// A ruling of the owner that settles an issue may as well turn it down, and its text is not read for a yes or a no, so
// only what he did after it still counts as his agreement. A sign with no line of the log counts as older than any such
// ruling, and such a ruling with no line as newer than any sign.
function markAgreement(issues, log, rulings) {
  const decided = new Map();
  log.forEach((l, n) => {
    const m = /^decided (\S+) · /.exec(l.text);
    if (m) decided.set(m[1], n);
  });
  const settled = new Map();
  for (const r of rulings) {
    if (r.by !== 'owner') continue;
    const at = decided.get(r.slug) ?? Infinity;
    for (const no of r.settles) {
      if (r.waives.includes(no)) continue;
      if (!settled.has(no) || settled.get(no).at < at) settled.set(no, { at, slug: r.slug });
    }
  }
  const sign = (i, how, at) => {
    const turn = settled.get(i.no);
    if (turn && !(at > turn.at)) i.turnedDown = turn.slug;
    else if (!i.agreed) i.agreed = how;
  };
  for (const i of issues) if (i.filedBy === 'owner') sign(i, 'filed by the owner', -1);
  const ticks = new Map();
  log.forEach((l, n) => {
    const t = /^(\d+) tick( retract)? · line (\d+) · by ([^·]+?) · /.exec(l.text);
    if (!t) return;
    const i = issueOfLine(issues, l, Number(t[1]));
    if (!i || (!t[2] && t[4].trim() !== 'owner')) return;
    const k = `${i.no}:${t[3]}`;
    const was = ticks.get(k) ?? { count: 0, at: -1 };
    ticks.set(k, t[2] ? { count: was.count - 1, at: was.at } : { count: was.count + 1, at: n });
  });
  for (const [k, { count, at }] of ticks) {
    const i = issues.find((x) => x.no === Number(k.split(':')[0]));
    if (count > 0 && i) sign(i, 'the owner ticked it', at);
  }
  for (const r of rulings) {
    if (r.by !== 'owner') continue;
    for (const no of r.waives) {
      const i = issues.find((x) => x.no === no);
      if (i) sign(i, `the owner's ruling ${r.slug}`, decided.get(r.slug) ?? -1);
    }
  }
  for (const i of issues) if (i.agreed) i.turnedDown = null;
}

export function readRulings(text) {
  const out = [];
  for (const line of text.split('\n')) {
    const h = RULING_HEAD.exec(line);
    if (h) {
      out.push({ date: h[1], slug: h[2], body: [] });
      continue;
    }
    if (out.length) out[out.length - 1].body.push(line);
  }
  const all = out.map((d) => {
    let cut = d.body.length;
    while (cut > 0 && (d.body[cut - 1].trim() === '' || RULING_META.test(d.body[cut - 1]))) cut -= 1;
    const meta = d.body.slice(cut).map((l) => RULING_META.exec(l)).filter(Boolean);
    const field = (name) => meta.filter((m) => m[1] === name).map((m) => m[2].trim());
    const by = field('By').pop() || null;
    const own = d.body.slice(0, cut);
    const last = own.findLastIndex((l) => l.trim() !== '');
    const first = own.findIndex((l) => l.trim() !== '');
    const tail = last > first && own[last - 1].trim() === '' ? own[last] : null;
    const quote = by === 'owner' && tail ? /^The owner's words: "(.*)"$/.exec(tail)?.[1] ?? null : null;
    const body = quote != null ? own.slice(0, last) : own;
    const marks = field('Superseded by');
    const withdrawn = marks.filter((v) => v.startsWith(WITHDRAWN)).map((v) => v.slice(WITHDRAWN.length).split(/\s/)[0]);
    return {
      date: d.date, slug: d.slug, by, quote, withdrawn,
      text: body.map((l) => (l.startsWith('  ') ? l.slice(2) : l)).join('\n').trim(),
      appliesTo: field('Applies to').pop() || null, supersedes: list(field('Supersedes').pop()),
      settles: list(field('Settles').pop()).map(issueNo).filter((x) => x != null), waives: list(field('Waives review').pop()).map(issueNo).filter((x) => x != null),
    };
  });
  const gone = new Set(all.flatMap((d) => d.withdrawn.map((by) => `${d.slug}\n${by}`)));
  return all.map(({ withdrawn, ...d }) => ({ ...d, supersedes: d.supersedes.filter((s) => !gone.has(`${s}\n${d.slug}`)) }));
}

export function readScope(text) {
  if (!text) return null;
  const [main, ...rest] = text.split(' · ');
  const u = rest.map((x) => /^until (?:issue #?0*(\d+) closes|(\d{4}-\d{2}-\d{2}))$/.exec(x.trim())).find(Boolean);
  const groups = main.trim().split(/\s+or\s+/i).map((g) => g.split(/\s+and\s+/i).map((p) => {
    const s = p.trim();
    if (/^(loop|history)$/i.test(s)) return { word: s.toLowerCase(), value: null };
    const m = /^([a-z]+)\s+(\S+)$/i.exec(s);
    return m ? { word: m[1].toLowerCase(), value: m[2] } : { word: s, value: null };
  }));
  return { groups, until: u ? (u[1] ? { issue: Number(u[1]) } : { date: u[2] }) : null };
}
