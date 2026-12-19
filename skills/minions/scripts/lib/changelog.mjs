import fs from 'node:fs';
import path from 'node:path';
import { topLevel } from './git.mjs';
import { parseCards } from './input.mjs';
import { runProbe } from './probes.mjs';
import { probeNotRun } from './runs.mjs';
import { clockNow } from './clock.mjs';
import { Refusal, UsageError, cut, hasWords, plural } from './util.mjs';
import { isMatter } from './door.mjs';
import { releaseNote, noteLines, noteJson, unpairedLines } from './shipping.mjs';
import { releaseDescription, writeDescription, descriptionLines, descriptionJson, fileTouched, fileMerged } from './description.mjs';

export const CHANGELOG = 'CHANGELOG.md';

// The order and the headings the owner's changelog rules give a version's section.
export const GROUPS = [
  { key: 'upgrade', title: 'Before you upgrade' },
  { key: 'added', title: 'Added' },
  { key: 'changed', title: 'Changed' },
  { key: 'fixed', title: 'Fixed' },
  { key: 'removed', title: 'Removed' },
  { key: 'deprecated', title: 'Deprecated' },
  { key: 'security', title: 'Security' },
];

export const GROUPS_TEXT = GROUPS.map((g) => g.key).join(', ');
const NAMES = new Map(GROUPS.flatMap((g) => [[g.key, g.key], [g.title.toLowerCase(), g.key]]));
const VERSION = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export function groupTitle(key) {
  return GROUPS.find((g) => g.key === key)?.title ?? key;
}

export function changelogText(entry) {
  return entry ? `${groupTitle(entry.group)}: ${entry.line}` : null;
}

export function changelogTexts(entries) {
  return (entries ?? []).map(changelogText);
}

// a line that means a tag in angle brackets writes it in backticks, which this never reads
function placeholderIn(text) {
  const prose = text.replace(/`[^`]*`/g, '');
  const phrase = /<[a-z][a-z'|-]*(?: [a-z'|-]+)+>/i.exec(prose);
  if (phrase) return phrase[0];
  return /^<[a-z][a-z'|-]*>$/i.test(prose.trim()) ? prose.trim() : null;
}

export function parseChangelog(value) {
  if (value == null || (typeof value === 'string' && value.trim().toLowerCase() === 'none')) return { entry: null };
  let group;
  let line;
  if (typeof value === 'string') {
    const m = /^([^:]+):\s*([\s\S]*)$/.exec(value.trim());
    if (!m) return { error: `the changelog line starts with its group and a colon ("fixed: …"), one of ${GROUPS_TEXT}` };
    [, group, line] = m;
  } else if (typeof value === 'object' && !Array.isArray(value)) {
    ({ group, line } = value);
    if (typeof group !== 'string' || typeof line !== 'string') return { error: `the changelog entry is {"group": "<${GROUPS.map((g) => g.key).join('|')}>", "line": "…"}` };
  } else return { error: 'the changelog entry is an object with "group" and "line", or null for none' };
  const key = NAMES.get(group.trim().toLowerCase());
  if (!key) return { error: `the changelog group is one of ${GROUPS_TEXT}, got "${cut(group.trim(), 40)}"` };
  const text = line.replace(/\s+/g, ' ').trim().replace(/^-\s+/, '');
  if (!hasWords(text)) return { error: 'the changelog line holds no words: say who meets the change and what changed for them' };
  const hole = placeholderIn(text);
  if (hole) return { error: `the changelog line still holds the placeholder ${hole} from an example: write the line itself, who meets the change and what changed for them` };
  return { entry: { group: key, line: text } };
}

// one line, or a list of them: a card carries one line in each group its change needs; null, "none" or an empty list is no line
export function parseChangelogs(value) {
  if (!Array.isArray(value)) {
    const r = parseChangelog(value);
    return r.error ? { error: r.error } : { entries: r.entry ? [r.entry] : null };
  }
  const entries = [];
  for (const [i, v] of value.entries()) {
    const r = parseChangelog(v);
    if (r.error || !r.entry) return { error: value.length > 1 ? `line ${i + 1} of ${value.length}: ${r.error ?? 'a list holds lines, not none'}` : r.error ?? 'a list holds lines, not none' };
    entries.push(r.entry);
  }
  return { entries: entries.length ? entries : null };
}

// the words after the card: one quoted "<group>: <line>" each, or one line the shell split into words as it always was
export function lineArgs(words) {
  if (words.length > 1 && parseChangelog(words[0]).entry) return parseChangelogs(words);
  return parseChangelogs(words.join(' '));
}

export function today() {
  const d = clockNow();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function trimBlank(lines) {
  let s = 0;
  let e = lines.length;
  while (s < e && !lines[s].trim()) s++;
  while (e > s && !lines[e - 1].trim()) e--;
  return lines.slice(s, e);
}

function splitSections(text) {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const head = [];
  const sections = [];
  for (const l of lines) {
    if (/^## /.test(l)) sections.push({ heading: l, body: [] });
    else if (sections.length) sections.at(-1).body.push(l);
    else head.push(l);
  }
  return { head, sections };
}

export function versionOf(heading) {
  return /^##\s+(\S+)/.exec(heading)?.[1] ?? null;
}

function splitGroups(body) {
  const intro = [];
  const groups = [];
  for (const l of body) {
    if (/^### /.test(l)) groups.push({ title: l.slice(4).trim(), lines: [] });
    else if (groups.length) groups.at(-1).lines.push(l);
    else intro.push(l);
  }
  return { intro: trimBlank(intro), groups: groups.map((g) => ({ ...g, lines: trimBlank(g.lines) })) };
}

export function releaseSection(base, version, date, entries) {
  const { intro, groups } = splitGroups(base ?? []);
  const byTitle = new Map(groups.map((g) => [g.title.toLowerCase(), g]));
  const out = [`## ${version} (${date})`, ''];
  if (intro.length) out.push(...intro, '');
  const known = new Set();
  for (const g of GROUPS) {
    known.add(g.title.toLowerCase());
    const had = byTitle.get(g.title.toLowerCase())?.lines ?? [];
    const present = new Set(had.map((l) => l.trim()));
    const fresh = entries.filter((x) => x.group === g.key).map((x) => `- ${x.line}`).filter((l) => !present.has(l));
    if (!had.length && !fresh.length) continue;
    out.push(`### ${g.title}`, '', ...had, ...fresh, '');
  }
  for (const g of groups) if (!known.has(g.title.toLowerCase()) && g.lines.length) out.push(`### ${g.title}`, '', ...g.lines, '');
  return out;
}

export function writeRelease(text, version, date, entries) {
  const { head, sections } = splitSections(text ?? '');
  const at = sections.findIndex((s) => versionOf(s.heading) === version);
  const open = at >= 0 ? at : sections.findIndex((s) => /^unreleased$/i.test(versionOf(s.heading) ?? ''));
  const section = releaseSection(open >= 0 ? sections[open].body : [], version, date, entries);
  const rest = sections.map((s) => [s.heading, ...s.body]);
  if (open >= 0) rest[open] = section;
  else rest.unshift(section);
  const top = trimBlank(head).length ? trimBlank(head) : ['# Changelog'];
  const parts = [top, ...rest.map(trimBlank)];
  return { text: `${parts.map((p) => p.join('\n')).join('\n\n')}\n`, section, from: open >= 0 ? versionOf(sections[open].heading) : null };
}

export const changelogTouched = (dir, from, to) => fileTouched(dir, from, to, CHANGELOG);

export const changelogMerged = (dir, tip, commit) => fileMerged(dir, tip, commit, CHANGELOG);

export function releasedIn(b, batch) {
  return [...b.releases.values()].find((r) => r.batch === batch.id) ?? null;
}

export function changelogRefusal(ctx, batch) {
  return `B${batch.no} edits ${CHANGELOG}, and a batch does not: a card's line for the changelog goes on the card, in the report ("changelog": {"group": "fixed", "line": "…"}), and the release writes ${CHANGELOG} once from the cards it carries`;
}

export function changelogUndo(batch, target) {
  return `take the change to ${CHANGELOG} out of ${batch.branch ?? 'the branch'} (git checkout ${target} -- ${CHANGELOG}, then commit), put the line on the card in the report, report again`;
}

export const MATTER_LINE = 'is a matter, work that does not change the product, so it has no line in the release note';

export function cmdChangelog(ctx) {
  const a = ctx.args;
  const card = parseCards(ctx, [a.pos[0] ?? ''], { what: 'card' })[0];
  const b = ctx.board();
  const none = a.bool('none');
  const words = a.pos.slice(1);
  const usage = ctx.cmd(`changelog ${card.no} "<group>: <who meets the change and what changed for them>"`);
  if (none && words.length) throw new UsageError('--none takes the line away: give it alone', ctx.cmd(`changelog ${card.no} --none`));
  if (!none && !words.length) throw new UsageError(`changelog needs the line, its group one of ${GROUPS_TEXT}, or --none`, usage);
  const r = none ? { entries: null } : lineArgs(words);
  if (r.error) throw new Refusal(`${r.error}; nothing is recorded`, usage);
  if (r.entries && isMatter(card)) throw new Refusal(`card ${card.no} ${MATTER_LINE}; nothing is recorded`, ctx.cmd(`show ${card.no}`));
  if (card.released) throw new Refusal(`card ${card.no}'s line went out with version ${card.released.version}, and a released section is not changed`, `do: say what is wrong in the next version's section, on the card that changes it`);
  const ob = b.inOpenBatch(card) ? b.batchOf(card) : null;
  if (ob && ob.workers.includes(ctx.who.by)) throw new Refusal(`you carry B${ob.no}: its worker gives the line in the report`, `do: put "changelog": {"group": "…", "line": "…"} under card ${card.no} in the report of B${ob.no}, or a list of such lines`);
  ctx.append([{ do: 'card.changelog', card: card.id, entries: r.entries }]);
  const texts = changelogTexts(r.entries);
  if (!texts.length) ctx.out(`${card.no} carries no changelog line`);
  for (const text of texts) ctx.out(`${card.no} changelog: ${text}`);
}

function carried(b, version, repo) {
  return [...b.cards.values()]
    .filter((c) => c.changelog && !isMatter(c) && (c.landed || c.done) && !c.mark && (c.repo ?? null) === (repo ?? null) && (!c.released || c.released.version === version))
    .sort((x, y) => (typeof x.no === 'number' && typeof y.no === 'number' ? x.no - y.no : String(x.no).localeCompare(String(y.no))));
}

function releaseWaits(b, repo) {
  return [...b.cards.values()]
    .filter((c) => (c.repo ?? null) === (repo ?? null))
    .map((card) => ({ card, probes: b.waitsForRelease(card) }))
    .filter((w) => w.probes)
    .sort((x, y) => (typeof x.card.no === 'number' && typeof y.card.no === 'number' ? x.card.no - y.card.no : String(x.card.no).localeCompare(String(y.card.no))));
}

function findingLines(ctx, findings) {
  if (!findings.length) return [];
  const n = findings.length;
  return [`${plural(n, 'finding')} that agents filed wait${n === 1 ? 's' : ''} for the owner to read at this release, and none is taken in without his yes: ${findings.map((c) => c.no).join(' ')} (${ctx.cmd('list findings')}); one he takes in: ${ctx.cmd('accept <card> --words "<his exact words>"')}`];
}

function waitJson(w) {
  return { no: w.card.no, mend: w.card.changelog ? changelogTexts(w.card.changelog) : null, probes: w.probes.map((p) => p.no) };
}

function ranJson(x) {
  return { card: x.card.no, probe: x.probe.no, green: x.run.exit === 0 && !x.run.tampered, run: x.run.no };
}

function waitLines(ctx, waits) {
  if (!waits.length) return [];
  return [
    `${plural(waits.length, 'card')} wait${waits.length === 1 ? 's' : ''} for the release (a probe reads ${CHANGELOG}): ${waits.map((w) => w.card.no).join(' ')}`,
    ...waits.map((w) => `  ${w.card.no} · ${w.probes.map((p) => `P${p.no}`).join(' ')} · written by hand, not by the release · ${w.card.changelog ? `to mend: ${changelogTexts(w.card.changelog).join(' · ')}` : `no line yet: ${ctx.cmd(`changelog ${w.card.no} "<group>: <line>"`)}`}`),
  ];
}

export function cmdRelease(ctx) {
  const a = ctx.args;
  const b = ctx.board();
  const version = String(a.pos[0] ?? '').replace(/^v/, '');
  if (!VERSION.test(version)) throw new UsageError('release needs the version, such as 0.3.0', ctx.cmd('release <version> [--date <yyyy-mm-dd>]'));
  const date = a.has('date') ? String(a.get('date')) : today();
  if (!DAY.test(date)) throw new UsageError('--date is yyyy-mm-dd', ctx.retry('--date <yyyy-mm-dd>', { drop: ['date'] }));
  const repo = a.get('repo') || null;
  const write = a.bool('write');
  if (write) ctx.requireOwner('release', `writing version ${version} into ${CHANGELOG}`);
  const batch = a.has('batch') ? ctx.resolve(a.get('batch'), ['batch']) : ctx.batchHere();
  if (a.has('batch') && (!b.isOpenBatch(batch) || !batch.worktree)) throw new Refusal(`B${batch.no} has no open checkout to write ${CHANGELOG} in; nothing is recorded`, ctx.cmd(`show B${batch.no}`));
  const top = a.has('batch') ? batch.worktree : repo ? ctx.repoDir(repo) : (topLevel(ctx.cwd) ?? ctx.repoDir(repo, { quiet: true }));
  if (!top) throw new Refusal('this folder is not in a git repository', `do: run it in a checkout of the repository the version is for`);
  const file = path.join(top, CHANGELOG);
  const text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  const cards = carried(b, version, repo);
  const res = writeRelease(text, version, date, cards.flatMap((c) => c.changelog));
  const waits = releaseWaits(b, repo);
  const findings = b.findingsWaiting().filter((c) => (c.repo ?? null) === (repo ?? null));
  const note = releaseNote(b, { version, repo });
  const described = releaseDescription(b, { repo, top });
  const json = { version, date, file, from: res.from, cards: cards.map((c) => ({ no: c.no, lines: c.changelog.map((x) => ({ group: x.group, line: x.line })) })), section: res.section.join('\n'), waiting: waits.map(waitJson), findings: findings.map((c) => c.no), note: noteJson(b, note) };
  if (write) {
    fs.writeFileSync(file, res.text);
    if (described && !described.held) writeDescription(described);
    ctx.append([{ do: 'release', version, date, cards: cards.map((c) => c.id), batch: batch?.id ?? undefined, repo: repo ?? undefined, description: described?.written ? described.file : undefined }]);
  }
  const ran = write ? waits.flatMap((w) => w.probes.map((probe) => ({ card: w.card, probe, run: runProbe(ctx, probe, top, { expect: 'pass', where: batch ? 'batch' : 'target', batch: batch?.id }) }))) : [];
  const passed = (x) => x.run.exit === 0 && !x.run.tampered;
  // a card whose every check reads the release notes is declared done once they pass on the section just written; the board counts only checks run after that declaration, so they run again
  const closing = write ? waits.filter((w) => b.liveProbes(w.card).length === w.probes.length && w.probes.every((p) => ran.some((x) => x.probe.id === p.id && passed(x)))) : [];
  if (closing.length) {
    ctx.append([{ do: 'card.done', cards: closing.map((w) => w.card.id), note: `the release wrote ${CHANGELOG} and its check passed on it` }]);
    for (const w of closing) for (const probe of w.probes) runProbe(ctx, probe, top, { expect: 'pass', where: batch ? 'batch' : 'target', batch: batch?.id });
  }
  if (ctx.json) return { ...json, description: descriptionJson(described), written: write, probes: ran.map(ranJson), closed: closing.map((w) => w.card.no) };
  ctx.out(res.section.join('\n').trimEnd());
  ctx.out('');
  for (const line of noteLines(b, note)) ctx.out(line);
  for (const line of unpairedLines(ctx, note)) ctx.out(line);
  ctx.out(`${plural(cards.length, 'card')} carr${cards.length === 1 ? 'ies' : 'y'} a line: ${cards.map((c) => c.no).join(' ') || 'none'}${res.from ? `; the section starts from what ${CHANGELOG} holds under ${res.from === version ? version : res.from}` : ''}`);
  for (const line of waitLines(ctx, waits)) ctx.out(line);
  for (const line of findingLines(ctx, findings)) ctx.out(line);
  for (const line of descriptionLines(ctx, described, { write })) ctx.out(line);
  const again = ctx.cmd(`release ${version}${a.has('date') ? ` --date ${date}` : ''}${repo ? ` --repo ${repo}` : ''}${batch ? ` --batch B${batch.no}` : ''} --write --words "<the owner's yes>"`);
  if (write) {
    ctx.out(`${file}: version ${version} written${batch ? `; B${batch.no} lands it` : ''}`);
    for (const x of ran) ctx.out(`P${x.probe.no} of card ${x.card.no}: ${passed(x) ? 'green' : probeNotRun(x.run) ? 'not run' : 'RED'} (R${x.run.no})`);
    for (const w of closing) {
      const nb = ctx.board();
      ctx.out(`card ${w.card.no} is declared done, as its check passed on the section written · now in ${nb.column(nb.cards.get(w.card.id))}`);
    }
    const red = ran.filter((x) => !passed(x));
    for (const x of red) ctx.out(`card ${x.card.no} waits for the release and its check is red: mend ${CHANGELOG} by hand until P${x.probe.no} passes (${x.probe.cmd})`);
    ctx.out(red.length ? `next: do not tag ${version} yet; mend ${CHANGELOG} as above, then run the release again: ${again}` : 'next: commit it with the version, then tag it');
  } else {
    ctx.out(`nothing is written. Before the release: a reviewer who wrote none of it judges this text by the changelog rules, the lines are mended on their cards (${ctx.cmd('changelog <card> "<group>: <line>"')}), and the owner gives his yes to the final text.`);
    const where = batch && !a.has('batch') ? `; run it in the project folder ${ctx.root}, not in the batch's checkout` : '';
    ctx.out(`then: ${again}${where}`);
  }
}

export function hasChangelog(dir) {
  return !!dir && fs.existsSync(path.join(dir, CHANGELOG));
}
