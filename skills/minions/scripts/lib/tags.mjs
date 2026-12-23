import { Refusal, cut } from './util.mjs';

const FAMILY = /^[A-Za-z][A-Za-z0-9._-]*$/;
const PREFIX = /^\s*tag:/i;

function parts(tag) {
  const i = tag.indexOf(':');
  return i < 0 ? { family: null, name: tag } : { family: tag.slice(0, i).trim(), name: tag.slice(i + 1).trim() };
}

export function familyOf(tag) {
  const { family, name } = parts(tag);
  return family != null && FAMILY.test(family) && name ? family.toLowerCase() : null;
}

export function canonTag(raw) {
  const s = String(raw).replace(PREFIX, '');
  const { family, name } = parts(s);
  return family == null ? s : `${family.toLowerCase()}:${name}`;
}

export function tagProblem(raw) {
  const s = String(raw);
  const { family, name } = parts(s.replace(PREFIX, ''));
  const said = `"${cut(s, 60)}"`;
  if (/[\s,]/.test(s.replace(PREFIX, ''))) return `${said} holds a space or a comma, and a rule or a card list reads those as the end of a name: write the name in one word`;
  if (family == null) return name.trim() ? null : `${said} has no name`;
  if (!family) return `${said} has an empty family: write <family>:<name>, or the name alone`;
  if (!FAMILY.test(family)) return `${said}: a family is one word of letters, digits, dots, dashes or underscores that starts with a letter`;
  if (!name) return `${said} has an empty name: write <family>:<name>`;
  return null;
}

// A tag the board carries already is taken as written: a record filed before families existed may hold one that no longer reads.
export function tagsOf(have, list, refuse) {
  const out = [];
  for (const raw of list) {
    if (raw == null || raw === '') continue;
    let tag = String(raw);
    if (!have.includes(tag)) {
      const problem = tagProblem(tag);
      if (problem) refuse(problem);
      tag = canonTag(tag);
    }
    if (!out.includes(tag)) out.push(tag);
  }
  return out;
}

export function tagsArg(ctx, list, where = '') {
  return tagsOf(ctx.board().seriesTags(), list, (problem) => {
    throw new Refusal(`${where}a tag is refused: ${problem}; nothing is recorded`, ctx.retry());
  });
}

export const tagArg = (ctx, raw) => tagsArg(ctx, [raw])[0];

const byNumbers = (x, y) => x.localeCompare(y, 'en', { numeric: true });

export const sortTags = (tags) => [...tags].sort(byNumbers);

export function tagAncestors(series, tag) {
  const out = [];
  const seen = new Set([tag]);
  for (let p = series.get(tag)?.parent; p && !seen.has(p); p = series.get(p)?.parent) {
    out.push(p);
    seen.add(p);
  }
  return out;
}

export function byFamily(tags) {
  const groups = new Map();
  for (const tag of tags) {
    const family = familyOf(tag);
    if (!groups.has(family)) groups.set(family, []);
    groups.get(family).push(tag);
  }
  return [...groups].sort(([x], [y]) => (x === null) - (y === null) || (x < y ? -1 : x > y ? 1 : 0)).map(([family, list]) => ({ family, tags: list.sort(byNumbers) }));
}

// the page a session starts with and the list of next moves word a tag alike
export const tagProgressText = (b, s) => {
  const p = b.seriesProgress(s.tag);
  return `${s.tag} ${p.done}/${p.total}${s.state === 'parked' ? ' (parked)' : ''}`;
};

export const familiesOf = (tags) => byFamily(tags).map((g) => g.family).filter(Boolean);

// Records written by earlier versions hold the event "series", and a tick of a tag names it in the field "series".
export const actName = (kind) => (kind === 'series' ? 'tag' : kind);
export const tickedTag = (e) => e.tag ?? e.series ?? null;

export function tagEventText(e, looped = false) {
  if (looped) return `not put under ${e.parent}: ${e.parent} stood under it, and a tag is never its own ancestor`;
  if ('parent' in e && !e.declare && e.title == null && !e.state) return e.parent ? `put under ${e.parent}` : 'taken out of the tree';
  if (e.declare || e.title != null || e.criteria?.length) return `declared${e.title ? `: ${e.title}` : ''}`;
  if (e.state === 'parked') return `put away${e.why ? `: ${e.why}` : ''}`;
  return e.state ?? 'changed';
}
