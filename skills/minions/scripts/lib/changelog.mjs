import fs from 'node:fs';
import { endedLine, listStranded } from './reviews.mjs';
import path from 'node:path';
import { commonDir, topLevel } from './git.mjs';
import { runProbe } from './probes.mjs';
import { probeNotRun } from './runs.mjs';
import { clockNow } from './clock.mjs';
import { compareNos } from './ids.mjs';
import { Refusal, UsageError, cut, plural } from './util.mjs';
import { leafEntries, formLeftOut, shippedCards, entryText, lastVersion, isVersion } from './shipping.mjs';
import { readEvents } from './store.mjs';
import { endedRuleLines } from './views.mjs';
import { releaseDescription, writeDescription, descriptionLines, descriptionJson, fileTouched, fileMerged } from './description.mjs';
import { surfaceAtTag, surfaceItems } from './outside.mjs';

export const CHANGELOG = 'CHANGELOG.md';

// The order and the headings the owner's changelog rules give a version's section.
const GROUPS = [
  { key: 'upgrade', title: 'Before you upgrade' },
  { key: 'added', title: 'Added' },
  { key: 'changed', title: 'Changed' },
  { key: 'fixed', title: 'Fixed' },
  { key: 'removed', title: 'Removed' },
  { key: 'deprecated', title: 'Deprecated' },
  { key: 'security', title: 'Security' },
];

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export const noCardLine = `no card carries a line for ${CHANGELOG}: the release writes each line from a requirement that the version's work added, changed, fixed or retired`;

function today() {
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

function releaseSection(base, version, date, entries) {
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

const wordsOf = (item) => item.split(/\s+/).filter(Boolean);
const oneWordOff = (a, c) => {
  const x = wordsOf(a);
  const y = wordsOf(c);
  return x.length === y.length && x.filter((w, i) => w !== y[i]).length === 1;
};

// A rename is inferred, never recorded: a gone item is renamed to the new item one word off it, when no other gone item is one word off that
// new item. Pairing by position would join unrelated items.
function surfaceGone(before, now) {
  const added = now.filter((i) => !before.includes(i));
  const gone = before.filter((i) => !now.includes(i));
  return gone.map((item) => {
    const near = added.filter((n) => oneWordOff(item, n));
    if (near.length === 1 && gone.filter((g) => oneWordOff(g, near[0])).length === 1) return { item, renamed: near[0], maybe: [] };
    return { item, renamed: null, maybe: near };
  });
}

function upgradeLines(gone) {
  const code = (s) => `\`${s}\``;
  return gone.map(({ item, renamed, maybe }) => {
    if (renamed) return `${code(item)} is now ${code(renamed)}: anything that uses the old name breaks; use ${code(renamed)} instead.`;
    if (maybe.length) return `${code(item)} is gone: anything that uses it breaks; the new items it may have become are ${maybe.map((m) => code(m)).join(', ')}.`;
    return `${code(item)} is gone: anything that uses it breaks, and this version prints no item that takes its place, so stop using it.`;
  });
}

// The surface items the last release printed, read from its tag, against the surface of this checkout
function upgradeOf(b, { last, dir }) {
  if (!last) return { from: null, tag: null, measured: false, why: 'the first release: nothing came before it', lines: [] };
  const before = surfaceAtTag(b, dir, last.version);
  if (!before.measured) return { from: last.version, tag: before.tag ?? null, measured: false, why: before.why, lines: [] };
  const now = surfaceItems(b, dir);
  if (!now.measured) return { from: last.version, tag: before.tag, measured: false, why: now.why, lines: [] };
  return { from: last.version, tag: before.tag, measured: true, why: null, lines: upgradeLines(surfaceGone(before.items, now.items)) };
}

export const changelogTouched = (dir, from, to) => fileTouched(dir, from, to, CHANGELOG);

export const changelogMerged = (dir, tip, commit) => fileMerged(dir, tip, commit, CHANGELOG);

export function releasedIn(b, batch) {
  return [...b.releases.values()].find((r) => r.batch === batch.id) ?? null;
}

export function changelogRefusal(ctx, batch) {
  return `B${batch.no} edits ${CHANGELOG}, and a batch does not: the release writes ${CHANGELOG} once, from the requirements the version's work added, changed, fixed or retired`;
}

export function changelogUndo(batch, target) {
  return `take the change to ${CHANGELOG} out of ${batch.branch ?? 'the branch'} (git checkout ${target} -- ${CHANGELOG}, then commit), report again`;
}

function releaseWaits(b, repo) {
  return [...b.cards.values()]
    .filter((c) => b.sameRepo(c.repo, repo))
    .map((card) => ({ card, probes: b.waitsForRelease(card) }))
    .filter((w) => w.probes)
    .sort((x, y) => compareNos(x.card, y.card));
}

function findingLines(ctx, findings) {
  if (!findings.length) return [];
  const n = findings.length;
  return [`${plural(n, 'finding')} that agents filed wait${n === 1 ? 's' : ''} for the owner to read at this release, and none is taken in without his yes: ${findings.map((c) => c.no).join(' ')} (${ctx.cmd('list findings')}); one he takes in: ${ctx.cmd('accept <card> --words "<his exact words>"')}`];
}

function waitJson(w) {
  return { no: w.card.no, probes: w.probes.map((p) => p.no) };
}

function ranJson(x) {
  return { card: x.card.no, probe: x.probe.no, green: x.run.exit === 0 && !x.run.tampered, run: x.run.no };
}

function waitLines(ctx, waits) {
  if (!waits.length) return [];
  return [
    `${plural(waits.length, 'card')} wait${waits.length === 1 ? 's' : ''} for the release (a probe reads ${CHANGELOG}): ${waits.map((w) => w.card.no).join(' ')}`,
    ...waits.map((w) => `  ${w.card.no} · ${w.probes.map((p) => `P${p.no}`).join(' ')} · written by hand, not by the release`),
  ];
}

// a version is written in the checkout the call is made from when that is one of the repository's, as a batch's is, and in the repository's own folder from anywhere else
function checkoutHere(ctx, repo) {
  const here = topLevel(ctx.cwd);
  const dir = ctx.repoDir(repo, { quiet: true });
  return here && (!dir || commonDir(here) === commonDir(dir)) ? here : dir;
}

export function cmdRelease(ctx) {
  const a = ctx.args;
  const b = ctx.board();
  const version = String(a.pos[0] ?? '').replace(/^v/, '');
  if (!isVersion(version)) throw new UsageError('release needs the version, such as 0.3.0', ctx.cmd('release <version> [--date <yyyy-mm-dd>]'));
  const date = a.has('date') ? String(a.get('date')) : today();
  if (!DAY.test(date)) throw new UsageError('--date is yyyy-mm-dd', ctx.retry('--date <yyyy-mm-dd>', { drop: ['date'] }));
  const given = a.get('repo') || null;
  const repo = given ?? b.product;
  const write = a.bool('write');
  if (write) ctx.requireOwner('release', `writing version ${version} into ${CHANGELOG}`);
  const batch = a.has('batch') ? ctx.resolve(a.get('batch'), ['batch']) : ctx.batchHere();
  if (a.has('batch') && (!b.isOpenBatch(batch) || !batch.worktree)) throw new Refusal(`B${batch.no} has no open checkout to write ${CHANGELOG} in; nothing is recorded`, ctx.cmd(`show B${batch.no}`));
  const top = a.has('batch') ? batch.worktree : given ? ctx.repoDir(repo) : checkoutHere(ctx, repo);
  if (!top) throw new Refusal('this folder is not in a git repository', `do: run it in a checkout of the repository the version is for`);
  const file = path.join(top, CHANGELOG);
  const text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  const events = readEvents(ctx.root);
  const last = lastVersion(b, events, { version, repo, dir: top });
  const since = { version, repo, last };
  const entries = leafEntries(b, events, since);
  const left = formLeftOut(b, events, since);
  const upgrade = upgradeOf(b, { last, dir: top });
  const closes = `release:${version}`;
  const ending = b.rulesEndingWith(closes);
  const res = writeRelease(text, version, date, [...upgrade.lines.map((line) => ({ group: 'upgrade', line })), ...entries]);
  const waits = releaseWaits(b, repo);
  const findings = b.findingsWaiting().filter((c) => b.sameRepo(c.repo, repo));
  const ended = b.endedUnasked();
  const described = releaseDescription(b, { repo, top });
  const json = { version, date, file, from: res.from, leaves: entries.map((x) => ({ no: x.leaf.no, group: x.group, line: x.line, cards: x.cards.map((c) => c.no) })), left: left.map((r) => ({ no: r.no, title: r.title })), section: res.section.join('\n'), waiting: waits.map(waitJson), findings: findings.map((c) => c.no), ended: ended.map((x) => b.findingLabel(x.key)), ending: ending.map((d) => `D${d.no}`), upgrade: { from: upgrade.from, tag: upgrade.tag, measured: upgrade.measured, why: upgrade.why, lines: upgrade.lines } };
  if (write) {
    fs.writeFileSync(file, res.text);
    if (described && !described.held) writeDescription(described);
    ctx.append([{ do: 'release', version, date, cards: shippedCards(b, since).map((c) => c.id), leaves: entries.map((x) => x.leaf.id), batch: batch?.id ?? undefined, repo: repo ?? undefined, description: described?.written ? described.file : undefined }, { do: 'tag', tag: closes, state: 'closed' }]);
  }
  const ran = write ? waits.flatMap((w) => w.probes.map((probe) => ({ card: w.card, probe, run: runProbe(ctx, probe, top, { expect: 'pass', where: batch ? 'batch' : 'target', batch: batch?.id }) }))) : [];
  const passed = (x) => x.run.exit === 0 && !x.run.tampered;
  // a card whose every check reads the release notes is declared done once they pass on the section just written; the board counts only checks run after that declaration, so they run again
  const closing = write ? waits.filter((w) => b.liveProbes(w.card).length === w.probes.length && w.probes.every((p) => ran.some((x) => x.probe.id === p.id && passed(x)))) : [];
  if (closing.length) {
    ctx.append([{ do: 'card.done', cards: closing.map((w) => w.card.id), note: `the release wrote ${CHANGELOG} and its check passed on it` }]);
    listStranded(ctx, closing.flatMap((w) => b.findingsOn(w.card.id)), 'its card was closed with no batch');
    for (const w of closing) for (const probe of w.probes) runProbe(ctx, probe, top, { expect: 'pass', where: batch ? 'batch' : 'target', batch: batch?.id });
  }
  if (ctx.json) return { ...json, description: descriptionJson(described), written: write, probes: ran.map(ranJson), closed: closing.map((w) => w.card.no) };
  ctx.out(res.section.join('\n').trimEnd());
  ctx.out('');
  if (upgrade.from) ctx.out(upgrade.measured ? `before you upgrade: ${upgrade.lines.length ? `${plural(upgrade.lines.length, 'surface item')} gone or renamed` : 'no surface item gone or renamed'} since ${upgrade.from}` : `before you upgrade: not measured, ${upgrade.why}`);
  ctx.out(`${plural(entries.length, 'requirement')} give${entries.length === 1 ? 's' : ''} a line: ${entries.map((x) => x.leaf.no).join(' ') || 'none'}${res.from ? `; the section starts from what ${CHANGELOG} holds under ${res.from === version ? version : res.from}` : ''}`);
  for (const x of entries) ctx.out(`  ${entryText(x)}`);
  if (left.length) ctx.out(`${plural(left.length, 'requirement')} about the form of the code ${left.length === 1 ? 'is' : 'are'} left out, with no line: ${left.map((r) => r.no).join(' ')}; only his words take the mark off: ${ctx.cmd('form <requirement> --off --words "…"')}`);
  for (const r of left) ctx.out(`  ${r.no} · ${cut(r.title, 70)}`);
  for (const line of endedRuleLines(ctx, ctx.board(), ending)) ctx.out(line);
  for (const line of waitLines(ctx, waits)) ctx.out(line);
  for (const line of findingLines(ctx, findings)) ctx.out(line);
  for (const x of ended) ctx.out(`ended without his words, for him to read: ${endedLine(b, x)}`);
  for (const line of descriptionLines(ctx, described, { write })) ctx.out(line);
  const again = ctx.cmd(`release ${version}${a.has('date') ? ` --date ${date}` : ''}${ctx.board().otherRepo(repo) ? ` --repo ${repo}` : ''}${batch ? ` --batch B${batch.no}` : ''} --write --words "<the owner's yes>"`);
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
    ctx.out(`nothing is written. Before the release: a reviewer who wrote none of it judges this text by the changelog rules, and the owner gives his yes to the final text; each line is the title of its requirement.`);
    const where = batch && !a.has('batch') ? `; run it in the project folder ${ctx.root}, not in the batch's checkout` : '';
    ctx.out(`then: ${again}${where}`);
  }
}

export function hasChangelog(dir) {
  return !!dir && fs.existsSync(path.join(dir, CHANGELOG));
}
