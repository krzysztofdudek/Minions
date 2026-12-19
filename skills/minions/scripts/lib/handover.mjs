import { compareNos, parseLabel } from './ids.mjs';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { NEXT } from './store.mjs';
import { fold, leafText } from './state.mjs';
import { parseCards } from './input.mjs';
import { CLASSES, KINDS, DOC_MAX, normDoc, docProblem, cardLine, NEED_RE, RESULTS } from './cmd-board.mjs';
import { DIFFICULTIES } from './agents.mjs';
import { refsOf } from './refs.mjs';
import { isMatter } from './door.mjs';
import { evidence } from './views.mjs';
import { Refusal, UsageError, cut, ensureDir, hasWords, plural, quote } from './util.mjs';
import { exhibitFile } from './carried.mjs';
import { sameCriterion } from './rebase.mjs';

const FORMAT = 'handover';
const VERSION = 1;
const BOARD_ID = /^[a-z0-9]{1,40}$/;
const CARD_ID = /^[a-z0-9]{1,40}\.\d{1,12}$/;
const LINKS = ['after', 'caused_by', 'from', 'related'];
const FIELD_OF = { after: 'after', caused_by: 'caused_by', from: 'from_cards', related: 'related' };
const STATES = ['ideas', 'considering', 'ready', 'owner', 'doing', 'checking', 'done', 'agreed', 'delivered', 'parked', 'dropped'];

const sha = (data) => crypto.createHash('sha256').update(data).digest('hex');
const byNo = compareNos;
const oneLine = (s) => String(s).replace(/\s+/g, ' ').trim();

export function boardName(x) {
  return `board ${x.name ? `"${cut(x.name, 60)}" ` : ''}(${x.board})`;
}

export function originText(o) {
  return `${o.no != null ? `card ${o.no}` : 'a card'} of ${boardName(o)}`;
}

function myself(b) {
  return { board: b.loop, name: oneLine(b.goal ?? '') };
}

function exhibitData(ctx, card, keep, missing) {
  const last = new Map();
  for (const x of card.exhibits) if (keep(x)) last.set(x.file, x);
  const out = [];
  for (const x of last.values()) {
    let data;
    try {
      data = fs.readFileSync(exhibitFile(ctx.root, x));
    } catch {
      missing.push(x.file);
      continue;
    }
    out.push({ name: path.posix.basename(x.file), caption: x.caption ?? null, data: data.toString('base64') });
  }
  return out;
}

function cardEntry(ctx, b, card, keep, missing) {
  const links = Object.fromEntries(LINKS.map((k) => [k, b.cardsOf(card[FIELD_OF[k]]).sort(byNo).map((c) => c.id)]));
  const linked = {};
  for (const c of b.cardsOf([...new Set(LINKS.flatMap((k) => links[k]))]).sort(byNo)) {
    linked[c.id] = { no: c.no, title: c.title, ...(c.origin ? { origin: { board: c.origin.board, card: c.origin.card } } : {}) };
  }
  // a card that changes the product holds no text: it names the requirements it brings the code to, and reads as they do
  const names = card.brings?.length ? namesOf(card) : null;
  return {
    id: card.id, no: card.no, title: card.title, why: card.why ?? null, plain: names ? null : card.plain ?? null,
    criteria: names ? [] : card.criteria.map((c) => ({ text: c.text, by: c.by, ...(c.check ? { check: c.check } : {}) })),
    class: card.class, difficulty: card.difficulty, kind: card.kind, area: card.area ?? null, tags: card.tags, repo: card.repoGiven ?? null, refs: card.refs, ...(card.out && card.refs.includes(card.out) ? { out: card.out } : {}), doc: card.doc ?? null,
    for: card.for ?? null, needs: card.needs ?? [], result: card.result ?? 'merge', on: card.on ?? null,
    ...(names ? { brings: names } : {}),
    ...links, linked,
    origin: card.origin ? { board: card.origin.board, card: card.origin.card } : null,
    exhibits: exhibitData(ctx, card, keep, missing),
  };
}

// the requirements a file carries: those among its cards, those its cards name by what they bring the code to or hang under, and those those hang under in turn
function leavesOf(b, cards) {
  const out = new Map();
  const queue = cards.flatMap((c) => (c.kind === 'requirement' ? [c.id] : [...(c.brings ?? []).map((x) => x.ref), ...c.from_cards]));
  while (queue.length) {
    const id = queue.shift();
    const req = b.cards.get(id);
    if (!req || req.kind !== 'requirement' || out.has(id)) continue;
    out.set(id, req);
    queue.push(...req.from_cards);
  }
  return [...out.values()].sort(byNo);
}

// the criteria a card reads, by their numbers in the words it reads them in: a card that names a whole requirement carries the numbers its change brings
const namesOf = (card) => card.brings.map((x) => ({ leaf: x.ref, criteria: [...new Set(x.points.filter((p) => p.n != null).map((p) => p.n))].sort((p, q) => p - q) }));

const reading = (t) => JSON.stringify([t.title, t.plain, t.doc, t.criteria.map((c) => [c.text, c.by ?? null, c.check ?? null])]);

// a requirement goes in the words the cards of the file read it in, since they number its criteria by those words; cards that read it in other words are not sent together
function leafView(b, cards, req) {
  const named = cards.filter((c) => c.brings?.some((x) => x.ref === req.id));
  const reads = named.map((c) => leafText(b, c, req).text);
  const text = reads[0] ?? leafText(b, { id: null }, req).text;
  const apart = named.find((c, i) => reading(reads[i]) !== reading(text));
  if (apart) throw new Refusal(`card ${apart.no} reads requirement ${req.no} in other words than card ${named[0].no}, and a file holds one text for a requirement; nothing is recorded`, 'do: send those cards in files of their own');
  return { ...req, title: text.title, plain: text.plain, criteria: text.criteria, doc: text.doc };
}

function stateEntry(ctx, b, card) {
  const note = card.stuck && !b.inOpenBatch(card) ? `came back: ${card.stuck.note ?? card.stuck.state}` : card.mark ? card.markWhy : card.done?.note;
  return {
    state: b.column(card), proof: card.proof ?? null, note: note ?? null,
    done_when: evidence(ctx, card).map((e) => `${e.level}: ${e.text}`),
  };
}

function foundWhileWorking(b, sent, target) {
  const ids = new Set(sent.map((c) => c.id));
  const batches = new Set([...b.batches.values()].filter((x) => x.cards.some((id) => ids.has(id))).map((x) => x.id));
  const batchCards = (list) => list.filter((id) => batches.has(id)).flatMap((id) => b.batches.get(id).cards);
  const scope = (src) => {
    if (!src) return [];
    if (src.kind_ === 'batch') return batchCards([src.id]);
    if (src.kind_ === 'run') return batchCards([src.batch]);
    if (src.kind_ === 'review') return [...batchCards(src.kind === 'batch' ? [src.batch] : src.covered), ...src.looks];
    return [];
  };
  const out = [];
  for (const card of [...b.cards.values()].sort(byNo)) {
    if (ids.has(card.id) || card.origin?.board === target) continue;
    let of = [...card.from_cards, ...card.caused_by].filter((id) => ids.has(id));
    if (!of.length && !card.caused_by.length) of = scope(card.from ? b.entity(card.from) : null).filter((id) => ids.has(id));
    if (of.length) out.push({ card, of: [...new Set(of)] });
  }
  return out;
}

function writeHandover(ctx, file, value) {
  const text = JSON.stringify(value, null, 1) + '\n';
  let old = null;
  try {
    old = fs.readFileSync(file, 'utf8');
  } catch (e) {
    if (e.code !== 'ENOENT') throw new Refusal(`cannot write ${file}: ${e.message}`, ctx.retry('--to <file>', { drop: ['to'] }));
  }
  if (old === text) return false;
  if (old != null) {
    let kind = null;
    try {
      kind = JSON.parse(old).minions;
    } catch {}
    if (kind !== FORMAT) throw new Refusal(`${file} exists and is not a file of cards handed over: it is left as it is`, ctx.retry('--to <another file>', { drop: ['to'] }));
  }
  try {
    ensureDir(path.dirname(file));
    fs.writeFileSync(file, text);
  } catch (e) {
    throw new Refusal(`cannot write ${file}: ${e.message}`, ctx.retry('--to <file>', { drop: ['to'] }));
  }
  return true;
}

const startable = (c) => !c.landed && !c.done && c.mark !== 'dropped' && c.kind !== 'requirement' && c.for !== 'owner';

const backCmd = (ctx, cards) => `${ctx.m} send --back ${cards.map((c) => c.no).join(' ')}`;

function sendBack(ctx) {
  const a = ctx.args;
  const usage = `${ctx.m} send --back <cards>`;
  if (a.bool('results') || a.get('to')) throw new UsageError('send --back writes no file: it takes only the cards', usage);
  if (!a.pos.length) throw new UsageError('send needs the cards', usage);
  const cards = parseCards(ctx, a.pos).sort(byNo);
  const held = cards.filter((c) => c.sent);
  if (held.length) ctx.append([{ do: 'card.sent', cards: held.map((c) => c.id), back: true }]);
  for (const c of cards) ctx.out(held.includes(c) ? `card ${c.no} is this board's again: it can be started here` : `card ${c.no} was not held: nothing changes`);
  return { back: held.map((c) => c.no) };
}

export function cmdSend(ctx) {
  const a = ctx.args;
  if (a.bool('back')) return sendBack(ctx);
  const results = a.bool('results');
  const usage = `${ctx.m} send${results ? ' --results' : ''} <cards> --to <file>`;
  const to = a.get('to');
  if (!to) throw new UsageError('send needs the file to write: --to <file>', usage);
  const b = ctx.board();
  if (!a.pos.length) throw new UsageError('send needs the cards', usage);
  // a requirement another board carried here is named by the cards that name it, and is no card that was sent
  const taken = () => [...b.cards.values()].filter((c) => c.origin && c.kind !== 'requirement').sort(byNo);
  const cards = parseCards(ctx, a.pos, results ? { all: taken } : {}).sort(byNo);
  const unsent = results ? [] : cards.filter((c) => b.itemsToGo(c).length);
  if (unsent.length) throw new Refusal(`card${unsent.length > 1 ? 's' : ''} ${unsent.map((c) => c.no).join(' ')} hold${unsent.length > 1 ? '' : 's'} what is still to go out (${unsent.flatMap((c) => b.itemsToGo(c)).map((d) => b.label(d)).join(' ')}), which stays on this board with the owner's yes to it; nothing is recorded`, ctx.cmd('duties'));
  const file = path.resolve(ctx.cwd, to);
  const missing = [];
  const lines = [];
  const nos = cards.map((c) => c.no).join(' ');
  let value;
  let count;
  if (results) {
    const strange = cards.filter((c) => !c.origin);
    if (strange.length) throw new Refusal(`card${strange.length > 1 ? 's' : ''} ${strange.map((c) => c.no).join(' ')} did not come from another board: there is nobody to send results to`, ctx.cmd('send --results all --to <file>'));
    const unworked = cards.filter((c) => c.kind === 'requirement');
    if (unworked.length) throw new Refusal(`${unworked.map((c) => c.no).join(' ')} ${unworked.length > 1 ? 'are requirements' : 'is a requirement'}: no work is done on a requirement, so there are no results to send; nothing is recorded`, ctx.cmd('send --results <cards> --to <file>'));
    const boards = [...new Map(cards.map((c) => [c.origin.board, c.origin])).values()];
    if (boards.length > 1) throw new Refusal(`these cards came from ${boards.length} boards, and a file of results answers one: ${boards.map((o) => `${boardName(o)}: ${cards.filter((c) => c.origin.board === o.board).map((c) => c.no).join(' ')}`).join(' · ')}`, 'do: send the results of each board with its own cards, into a file of its own');
    const target = boards[0].board;
    const keep = (x) => x.board !== target;
    const found = foundWhileWorking(b, cards, target);
    const originOf = (id) => b.cards.get(id).origin.card;
    const foundOf = new Map(found.map((f) => [f.card.id, f.of.map(originOf)]));
    const named = found.filter((f) => f.card.kind !== 'requirement').map((f) => f.card);
    const leaves = leavesOf(b, found.map((f) => f.card));
    value = {
      minions: FORMAT, version: VERSION, kind: 'results', from: myself(b), to: { board: target }, n: b.n,
      cards: cards.map((c) => ({ for: c.origin.card, id: c.id, no: c.no, title: c.title, ...stateEntry(ctx, b, c), exhibits: exhibitData(ctx, c, keep, missing) })),
      found: found.filter((f) => f.card.kind !== 'requirement').map(({ card, of }) => ({ ...cardEntry(ctx, b, card, keep, missing), of: of.map(originOf), said: stateEntry(ctx, b, card) })),
      leaves: leaves.map((req) => ({ ...cardEntry(ctx, b, leafView(b, named, req), () => false, missing), ...(foundOf.has(req.id) ? { of: foundOf.get(req.id) } : {}) })),
    };
    count = [...value.cards, ...value.found].reduce((s, c) => s + c.exhibits.length, 0);
    lines.push(`results of card${cards.length > 1 ? 's' : ''} ${nos} for ${boardName(boards[0])}${found.length ? ` · ${plural(found.length, 'card')} found while working them: ${found.map((f) => f.card.no).join(' ')}` : ''} · ${plural(count, 'exhibit')}`);
  } else {
    if (!b.loop) throw new Refusal('this board has no id of its own, so nothing could come back to it', ctx.cmd('doctor'));
    const hop = (c) => (c.sent ? c.sent.hop : startable(c) ? c.hop + 1 : null);
    const sent = new Set(cards.map((c) => c.id));
    const worked = cards.filter((c) => c.kind !== 'requirement');
    const leaves = leavesOf(b, cards);
    value = {
      minions: FORMAT, version: VERSION, kind: 'cards', from: myself(b),
      cards: worked.map((c) => ({ ...cardEntry(ctx, b, c, () => true, missing), ...(hop(c) ? { hop: hop(c) } : {}) })),
      leaves: leaves.map((req) => cardEntry(ctx, b, leafView(b, worked, req), () => false, missing)),
    };
    count = value.cards.reduce((s, c) => s + c.exhibits.length, 0);
    const named = leaves.map((req) => req.no).join(' ');
    if (worked.length) lines.push(`card${worked.length > 1 ? 's' : ''} ${worked.map((c) => c.no).join(' ')} · ${plural(count, 'exhibit')}`);
    if (leaves.length) lines.push(worked.length ? `${plural(leaves.length, 'requirement')} they name ${leaves.length > 1 ? 'go' : 'goes'} with them: ${named}` : `${plural(leaves.length, 'requirement')} sent: ${named}`);
    const carried = new Set([...sent, ...leaves.map((req) => req.id)]);
    const outside = b.cardsOf([...new Set(value.cards.flatMap((c) => LINKS.flatMap((k) => c[k])))].filter((id) => !carried.has(id))).sort(byNo);
    if (outside.length) lines.push(`linked, not sent: ${outside.map((c) => c.no).join(' ')} (the file names them only)`);
    const probed = worked.filter((c) => c.probes.some((id) => !b.probes.get(id)?.retired));
    if (probed.length) lines.push(`probes stay here: card${probed.length > 1 ? 's' : ''} ${probed.map((c) => c.no).join(' ')} arrive${probed.length > 1 ? '' : 's'} without`);
  }
  const wrote = writeHandover(ctx, file, value);
  ctx.out(`${wrote ? 'wrote' : 'unchanged:'} ${file}`);
  for (const l of lines) ctx.out(l);
  const hold = results ? [] : cards.filter((c) => !c.sent && startable(c));
  if (hold.length) {
    ctx.append([{ do: 'card.sent', cards: hold.map((c) => c.id), file: path.basename(file), hops: hold.map((c) => c.hop + 1) }]);
    ctx.out(`held here: card${hold.length > 1 ? 's' : ''} ${hold.map((c) => c.no).join(' ')} ${hold.length > 1 ? 'are' : 'is'} not started on this board, so the work is not done twice; to work ${hold.length > 1 ? 'them' : 'it'} here after all: ${backCmd(ctx, hold)}`);
    const going = hold.filter((c) => b.inOpenBatch(c));
    if (going.length) ctx.out(`in work here already: ${going.map((c) => `${c.no} in ${b.label(c.batch)}`).join(', ')}; that batch goes on`);
  }
  if (missing.length) ctx.out(`not on this machine, so not in the file: ${missing.join(', ')}`);
  ctx.next(`on the other board: minions take ${quote(path.basename(file))}`);
  return { file, kind: value.kind, cards: cards.map((c) => c.no), found: value.found?.length ?? 0, exhibits: count, missing };
}

function readHandover(ctx, file) {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (e) {
    throw new Refusal(`cannot read ${file}: ${e.code === 'ENOENT' ? 'there is no such file' : e.message}`, `${ctx.m} take <file>`);
  }
  const bad = (what) => {
    throw new Refusal(`${file}: ${what}; nothing is recorded`, 'do: have the other board write the file again with minions send');
  };
  let data;
  try {
    data = JSON.parse(text.replace(/^﻿/, ''));
  } catch (e) {
    bad(`it is not JSON (${e.message})`);
  }
  const obj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  if (!obj(data) || data.minions !== FORMAT) bad('it is not a file of cards handed over by minions send');
  if (data.version !== VERSION) bad(`it is written in version ${data.version} of the format, and this tool reads ${VERSION}`);
  if (!['cards', 'results'].includes(data.kind)) bad('its kind is cards or results');
  if (!obj(data.from) || !BOARD_ID.test(data.from.board ?? '')) bad('it does not say which board wrote it');
  const from = { board: data.from.board, name: oneLine(typeof data.from.name === 'string' ? data.from.name : '') };
  const str = (v, at, key) => {
    if (v == null) return null;
    if (typeof v !== 'string') bad(`${at}: ${key} is one string`);
    return v;
  };
  const list = (v, at, key) => {
    if (v == null) return [];
    if (!Array.isArray(v)) bad(`${at}: ${key} is a list`);
    return v;
  };
  const strings = (v, at, key) => list(v, at, key).map((x) => str(x, at, key) ?? bad(`${at}: ${key} is a list of strings`));
  const id = (v, at, key) => {
    if (typeof v !== 'string' || !CARD_ID.test(v)) bad(`${at}: ${key} is not a card's id`);
    return v;
  };
  const num = (v) => (Number.isInteger(v) && v >= 0 ? v : null);
  const cardNo = (v) => num(v) ?? (typeof v === 'string' && parseLabel(v)?.alias ? v.toLowerCase() : null);
  const origin = (v, at) => {
    if (v == null) return null;
    if (!obj(v) || !BOARD_ID.test(v.board ?? '')) bad(`${at}: origin names a board and a card`);
    return { board: v.board, card: id(v.card, at, 'origin') };
  };
  const exhibits = (v, at) => list(v, at, 'exhibits').map((x) => {
    const name = obj(x) ? x.name : null;
    if (typeof name !== 'string' || !name || name === '.' || name === '..' || /[\\/:\0-\x1f]/.test(name) || name.length > 200) bad(`${at}: an exhibit's name is a plain file name`);
    if (typeof x.data !== 'string' || !/^[A-Za-z0-9+/]*={0,2}$/.test(x.data)) bad(`${at}: exhibit ${name} holds no file`);
    return { name: name.replace(/[<>"|?*]/g, '_'), caption: str(x.caption, at, 'caption'), data: Buffer.from(x.data, 'base64') };
  });
  const said = (v, at) => {
    if (!obj(v) || !STATES.includes(v.state)) bad(`${at}: it does not say the card's state`);
    return { state: v.state, proof: str(v.proof, at, 'proof'), note: str(v.note, at, 'note'), done_when: strings(v.done_when, at, 'done_when') };
  };
  const card = (c, at, leaf = false) => {
    if (!obj(c)) bad(`${at} is not a card`);
    const title = oneLine(str(c.title, at, 'title') ?? '');
    if (!hasWords(title)) bad(`${at} has no title`);
    const criteria = list(c.criteria, at, 'criteria').map((x) => {
      if (!obj(x) || typeof x.text !== 'string' || !['run', 'see', 'owner'].includes(x.by)) bad(`${at}: a criterion has a text and says who proves it`);
      const check = str(x.check, at, 'check');
      return { text: x.text, by: x.by, ...(check ? { check } : {}) };
    });
    const doc = str(c.doc, at, 'doc');
    if (docProblem(doc)) bad(`${at}: the document is longer than ${DOC_MAX} characters`);
    const one = (v, all, key) => (v == null ? null : all.includes(v) ? v : bad(`${at}: ${key} is ${all.join(', ')}`));
    const linked = obj(c.linked) ? c.linked : {};
    const links = Object.fromEntries(LINKS.map((k) => [k, list(c[k], at, k).map((v) => id(v, at, k))]));
    if (c.for != null && c.for !== 'owner') bad(`${at}: for is owner, for a task only the owner does`);
    const needs = strings(c.needs, at, 'needs');
    if (!needs.every((n) => NEED_RE.test(n))) bad(`${at}: a need is one word of letters, digits, . - and _`);
    const result = one(c.result, RESULTS, 'result');
    const on = str(c.on, at, 'on') || null;
    if (on != null && (result !== 'record' || !/^[A-Za-z0-9._/-]+$/.test(on))) bad(`${at}: on is a branch name, and goes with result record`);
    const refs = refsOf(c.refs, (problem) => bad(`${at}: ${problem}`));
    const out = str(c.out, at, 'out');
    if (out != null && !refs.includes(out)) bad(`${at}: out is one of the card's refs`);
    const brings = list(c.brings, at, 'brings').map((x) => {
      if (!obj(x) || typeof x.leaf !== 'string' || !CARD_ID.test(x.leaf)) bad(`${at}: a requirement it brings the code to is named by its id`);
      const req = leaves.get(x.leaf);
      if (!req) bad(`${at} names a requirement the file does not hold`);
      const ns = list(x.criteria, at, 'criteria').map((n) => (Number.isInteger(n) && n >= 1 ? n : bad(`${at}: a criterion is named by its number, from 1`)));
      const over = ns.find((n) => n > req.criteria.length);
      if (over != null) bad(`${at} names criterion ${over} of requirement ${req.title}, which holds ${req.criteria.length}`);
      return { leaf: x.leaf, criteria: [...new Set(ns)].sort((p, q) => p - q) };
    });
    if (brings.length && (leaf || criteria.length)) bad(`${at} ${leaf ? 'is a requirement, so it names no requirement it brings the code to' : 'names the requirements it brings the code to and holds criteria of its own'}`);
    return {
      id: id(c.id, at, 'id'), no: cardNo(c.no), title, why: str(c.why, at, 'why'), plain: str(c.plain, at, 'plain'), criteria,
      class: one(c.class, CLASSES, 'class'), difficulty: one(c.difficulty, DIFFICULTIES, 'difficulty'), kind: one(c.kind, KINDS, 'kind'),
      area: str(c.area, at, 'area') || null, tags: [...new Set(strings(c.tags, at, 'tags').map(oneLine).filter(Boolean))], repo: str(c.repo, at, 'repo') || null,
      refs, out, doc: doc ? normDoc(doc) : null, ...links,
      for: c.for ?? null, needs: [...new Set(needs)], result: result === 'merge' ? null : result, on,
      linked: Object.fromEntries(Object.entries(linked).filter(([k, v]) => CARD_ID.test(k) && obj(v)).map(([k, v]) => [k, { no: cardNo(v.no), title: oneLine(str(v.title, at, 'title') ?? ''), origin: origin(v.origin, at) }])),
      origin: origin(c.origin, at), exhibits: exhibits(c.exhibits, at), hop: num(c.hop), brings,
    };
  };
  const leaves = new Map();
  list(data.leaves, 'the file', 'leaves').forEach((c, i) => {
    const at = `leaf ${i + 1} of the file`;
    const req = card(c, at, true);
    if (req.kind !== 'requirement') bad(`${at} is not a requirement`);
    leaves.set(req.id, { ...req, of: list(c.of, at, 'of').map((v) => id(v, at, 'of')) });
  });
  const cards = list(data.cards, 'the file', 'cards');
  if (data.kind === 'cards') return { kind: 'cards', from, leaves: [...leaves.values()], cards: cards.map((c, i) => card(c, `card ${i + 1} of the file`)) };
  if (!obj(data.to) || !BOARD_ID.test(data.to.board ?? '')) bad('it does not say which board it answers');
  if (num(data.n) == null) bad('it does not say how far the record of its board had come');
  return {
    kind: 'results', from, to: data.to.board, n: data.n, leaves: [...leaves.values()],
    cards: cards.map((c, i) => {
      const at = `card ${i + 1} of the file`;
      if (!obj(c)) bad(`${at} is not a card`);
      return { for: id(c.for, at, 'for'), id: id(c.id, at, 'id'), no: cardNo(c.no), title: oneLine(str(c.title, at, 'title') ?? ''), said: said(c, at), exhibits: exhibits(c.exhibits, at) };
    }),
    found: list(data.found, 'the file', 'found').map((c, i) => {
      const at = `found card ${i + 1} of the file`;
      return { ...card(c, at), of: list(c.of, at, 'of').map((v) => id(v, at, 'of')), said: said(c.said, at) };
    }),
  };
}

function finder(b, board) {
  const taken = new Map([...b.cards.values()].filter((c) => c.origin?.board === board).map((c) => [c.origin.card, c]));
  return (entryId, origin) => {
    if (origin && origin.board === b.loop) return b.cards.get(origin.card) ?? null;
    return taken.get(entryId) ?? null;
  };
}

function addEvents(ctx, events, from, entries, extra = {}) {
  const b = fold(events);
  const here = finder(b, from.board);
  const owner = ctx.isOwner;
  const series = new Set(b.seriesTags());
  const items = [];
  const fresh = new Map();
  const dropped = new Map();
  const reclaimed = [];
  const released = [];
  let rank = b.maxRank();
  for (const x of entries) {
    const have = here(x.id, x.origin);
    if (have) {
      if (x.origin?.board === b.loop && !have.origin) {
        items.push({ do: 'card.origin', card: have.id, origin: { ...from, card: x.id, no: x.no } });
        reclaimed.push(have.id);
      }
      // Only a hand-over newer than the last one seen here counts: an old file taken again must not free a card that has been sent on since.
      if (x.hop > have.hop) {
        items.push({ do: 'card.handed', card: have.id, hop: x.hop });
        if (have.sent) released.push(have.id);
      }
      continue;
    }
    if (fresh.has(x.id)) continue;
    // a card that arrives new is unfinished work: a tag that is closed here is left off, so the card does not stand under a closed tag
    const shut = x.tags.filter((t) => b.closedAbove(t) !== null);
    const tags = x.tags.filter((t) => (owner || series.has(t)) && !shut.includes(t));
    const repo = x.repo && ctx.repoDir(x.repo, { quiet: true }) ? x.repo : null;
    const lost = [];
    const gone = x.tags.filter((t) => !tags.includes(t) && !shut.includes(t));
    if (gone.length) lost.push(`tags ${gone.join(', ')}, which this board does not have`);
    if (shut.length) lost.push(`tags ${shut.join(', ')}, which this board has closed`);
    if (x.repo && !repo) lost.push(`repository ${x.repo}, which this board does not have`);
    const outside = [...new Set(LINKS.flatMap((k) => x[k]))].filter((id) => !entries.some((y) => y.id === id) && !here(id, x.linked[id]?.origin) && !extra.known?.has(id));
    const at = items.length;
    fresh.set(x.id, { at, lost });
    if (lost.length) dropped.set(x.id, lost);
    rank += 1;
    // a card that names requirements holds no text: it brings the code to them as they stand here, and a requirement arrives as a proposal
    const text = x.brings?.length
      ? { brings: x.brings.map((g) => ({ ref: extra.known?.get(g.leaf), criteria: g.criteria })) }
      : { title: x.title, why: x.why ?? undefined, plain: x.plain ?? undefined, criteria: x.criteria, doc: x.doc ?? undefined };
    items.push({
      do: 'card.add', no: NEXT, ...text, class: x.class ?? undefined, difficulty: x.difficulty ?? undefined, kind: x.kind ?? 'task',
      area: x.area ?? undefined, hop: x.hop ?? undefined, tags, after: [], caused_by: [], repo: repo ?? undefined, rank, ...(x.refs.length ? { refs: x.refs } : {}), ...(x.out ? { out: x.out } : {}),
      for: x.for ?? undefined, needs: x.needs.length ? x.needs : undefined, result: x.result ?? undefined, on: x.on ?? undefined, ...(isMatter(x) ? { matter: true } : {}),
      ...(x.kind === 'requirement' ? { beyond: true } : {}),
      origin: {
        ...from, card: x.id, no: x.no,
        ...(outside.length ? { linked: outside.map((id) => ({ no: x.linked[id]?.no ?? null, title: x.linked[id]?.title ?? '' })) } : {}),
        ...(lost.length ? { without: lost } : {}),
      },
      ...(owner ? {} : { by: `board:${from.board}` }),
    });
  }
  for (const x of entries) {
    if (!fresh.has(x.id)) continue;
    items.push((written) => {
      const idOf = (id) => {
        if (fresh.has(id)) return written[fresh.get(id).at].id;
        return here(id, x.linked[id]?.origin)?.id ?? extra.known?.get(id) ?? null;
      };
      const self = written[fresh.get(x.id).at].id;
      const set = {};
      for (const k of LINKS) {
        const ids = [...new Set([...x[k], ...(k === 'from' ? (x.of ?? []) : [])].map(idOf).filter((v) => v && v !== self))];
        if (ids.length) set[FIELD_OF[k]] = ids;
      }
      return Object.keys(set).length ? { do: 'card.edit', card: self, set, by: `board:${from.board}` } : null;
    });
  }
  return { items, fresh: [...fresh.keys()], reclaimed, released, dropped };
}

function fileFrom(ctx, from, entries, extra) {
  let plan;
  ctx.appendBuilt((events) => {
    plan = addEvents(ctx, events, from, entries, extra);
    return plan.items;
  });
  const b = ctx.board();
  const here = finder(b, from.board);
  const cardOf = new Map(entries.map((x) => [x.id, here(x.id, x.origin)]));
  return { cardOf, fresh: new Set(plan.fresh), reclaimed: new Set(plan.reclaimed), released: new Set(plan.released), dropped: plan.dropped };
}

function takeExhibits(ctx, card, from, exhibits) {
  const dir = ctx.local('exhibits', String(card.no));
  const have = new Set();
  for (const x of ctx.board().cards.get(card.id).exhibits) {
    if (x.sha) have.add(x.sha);
    try {
      have.add(sha(fs.readFileSync(ctx.local('exhibits', ...x.file.split('/')))));
    } catch {}
  }
  let added = 0;
  for (const x of exhibits) {
    const digest = sha(x.data);
    if (have.has(digest)) continue;
    have.add(digest);
    ensureDir(dir);
    const ext = path.extname(x.name);
    let name = x.name;
    const taken = (n) => fs.existsSync(path.join(dir, n)) && sha(fs.readFileSync(path.join(dir, n))) !== digest;
    for (let len = 6; taken(name); len += 6) name = `${x.name.slice(0, x.name.length - ext.length)}-${digest.slice(0, len)}${ext}`;
    fs.writeFileSync(path.join(dir, name), x.data);
    ctx.append([{ do: 'exhibit', card: card.id, file: `${card.no}/${name}`, caption: x.caption ?? undefined, board: from.board, sha: digest, by: `board:${from.board}` }]);
    added++;
  }
  return added;
}

function takeSaid(ctx, card, from, n, said) {
  const digest = sha(JSON.stringify([said.state, said.proof, said.note, said.done_when]));
  const before = ctx.board().cards.get(card.id).said[from.board];
  if (before?.digest === digest) return 'same';
  if (before && n < before.at_n) return 'older';
  ctx.append([{ do: 'card.said', card: card.id, board: from.board, name: from.name, at_n: n, digest, state: said.state, proof: said.proof ?? undefined, note: said.note ?? undefined, done_when: said.done_when, by: `board:${from.board}` }]);
  return 'new';
}

function filedLine(ctx, x, card, from, dropped) {
  const lost = dropped.get(x.id);
  return `${cardLine(ctx, card)} · from ${originText({ ...from, no: x.no })}${lost ? ` · without ${lost.join(' and ')}` : ''}`;
}

// the requirements a file names are filed before the cards that name them: one this board lacks comes in as a proposal under its origin.
// A copy this board holds is read by the words of its criteria: a card brings the criterion it was sent with, or nothing is recorded
function takeLeaves(ctx, from, leaves, cards, known = new Map()) {
  if (!leaves.length) return { known: new Map(), changed: 0, brings: (list = []) => list };
  const here = finder(ctx.board(), from.board);
  const copy = new Map(leaves.map((x) => [x.id, here(x.id, x.origin)]));
  const numbers = new Map();
  for (const x of leaves) {
    const local = copy.get(x.id);
    numbers.set(x.id, local ? x.criteria.map((c) => { const at = local.criteria.findIndex((d) => sameCriterion(d, c)); return at < 0 ? null : at + 1; }) : x.criteria.map((_, i) => i + 1));
  }
  for (const c of cards) {
    for (const g of c.brings ?? []) {
      const k = g.criteria.find((n) => numbers.get(g.leaf)[n - 1] == null);
      if (k === undefined) continue;
      const x = leaves.find((y) => y.id === g.leaf);
      throw new Refusal(`card "${cut(c.title, 60)}" names criterion "${cut(x.criteria[k - 1].text, 60)}" of requirement "${cut(x.title, 60)}", which this board holds with ${copy.get(g.leaf).criteria.length}, none of them in those words; nothing is recorded`, 'do: bring the copy of the requirement on this board to those words, then take the file again');
    }
  }
  const r = fileFrom(ctx, from, leaves, { known });
  const b = ctx.board();
  for (const x of leaves) {
    if (r.fresh.has(x.id)) ctx.out(`proposed as a requirement: ${filedLine(ctx, x, b.cards.get(r.cardOf.get(x.id).id), from, r.dropped)}`);
  }
  return {
    known: new Map(leaves.map((x) => [x.id, r.cardOf.get(x.id)?.id ?? null])),
    changed: r.fresh.size + r.reclaimed.size,
    brings: (list = []) => list.map((g) => ({ leaf: g.leaf, criteria: [...new Set(g.criteria.map((n) => numbers.get(g.leaf)[n - 1]))].sort((p, q) => p - q) })),
  };
}

function takeCards(ctx, data) {
  const { from } = data;
  const leaves = takeLeaves(ctx, from, data.leaves, data.cards);
  const cards = data.cards.map((x) => ({ ...x, brings: leaves.brings(x.brings) }));
  const r = fileFrom(ctx, from, cards, { known: leaves.known });
  const out = [];
  let exhibits = 0;
  for (const x of cards) {
    const card = r.cardOf.get(x.id);
    const added = takeExhibits(ctx, card, from, x.exhibits);
    exhibits += added;
    const now = ctx.board().cards.get(card.id);
    if (r.fresh.has(x.id)) ctx.out(filedLine(ctx, x, now, from, r.dropped));
    else if (r.reclaimed.has(card.id) || r.released.has(card.id)) {
      const what = [
        ...(r.reclaimed.has(card.id) ? [`is the card ${boardName(from)} sends: its results can go back now`] : []),
        ...(r.released.has(card.id) ? [`was handed back by ${boardName(from)}: it is no longer held here`] : []),
      ].join(' · ');
      ctx.out(`${card.no} ${what}${added ? ` · ${plural(added, 'exhibit')} added` : ''}`);
    }
    else ctx.out(`${card.no} is here already${added ? ` · ${plural(added, 'exhibit')} added` : ': nothing changes'}`);
    out.push({ no: card.no, column: ctx.board().column(now), filed: r.fresh.has(x.id), exhibits: added });
  }
  if (!r.fresh.size && !r.reclaimed.size && !r.released.size && !exhibits && !leaves.changed) ctx.out('nothing new in this file');
  return { kind: 'cards', cards: out };
}

function takeResults(ctx, data) {
  const { from, n } = data;
  let b = ctx.board();
  const takenHere = finder(b, from.board);
  const known = new Map();
  const mine = [];
  const unknown = [];
  for (const x of data.cards) {
    const card = b.cards.get(x.for) ?? takenHere(x.id, null);
    if (card) {
      mine.push([x, card]);
      known.set(x.id, card.id);
    } else unknown.push(x);
  }
  for (const x of data.found) for (const id of x.of) if (b.cards.has(id)) known.set(id, id);
  const leaves = takeLeaves(ctx, from, data.leaves, data.found, known);
  for (const [id, at] of leaves.known) known.set(id, at);
  const found = data.found.map((x) => ({ ...x, brings: leaves.brings(x.brings) }));
  const r = fileFrom(ctx, from, found, { known });
  let changed = r.fresh.size + r.reclaimed.size + leaves.changed;
  const out = { kind: 'results', cards: [], found: [] };
  const take = (card, x) => {
    const said = takeSaid(ctx, card, from, n, x.said);
    const added = takeExhibits(ctx, card, from, x.exhibits);
    if (said === 'new' || added) changed++;
    return { said, added };
  };
  const told = ({ said, added }, x) => {
    const parts = [said === 'new' ? `${x.said.state} there` : said === 'older' ? 'this file is older than what is recorded: the state is left' : 'state as recorded'];
    if (added) parts.push(`${plural(added, 'exhibit')} added`);
    return parts.join(' · ');
  };
  for (const [x, card] of mine) {
    const res = take(card, x);
    ctx.out(`${card.no} · said by ${boardName(from)}: ${told(res, x)}`);
    const now = ctx.board().cards.get(card.id);
    if (now.sent && startable(now)) ctx.out(`${card.no} is still held here: ${backCmd(ctx, [now])} lets this board start it`);
    out.cards.push({ no: card.no, state: x.said.state, recorded: res.said, exhibits: res.added });
  }
  for (const x of found) {
    const card = r.cardOf.get(x.id);
    if (!card) continue;
    const res = take(card, x);
    const now = ctx.board().cards.get(card.id);
    if (r.fresh.has(x.id)) ctx.out(`found there, filed: ${filedLine(ctx, x, now, from, r.dropped)}`);
    else if (res.said === 'new' || res.added) ctx.out(`${card.no} · said by ${boardName(from)}: ${told(res, x)}`);
    out.found.push({ no: card.no, column: ctx.board().column(now), filed: r.fresh.has(x.id), state: x.said.state });
  }
  for (const x of unknown) ctx.out(`no card here for "${cut(x.title, 60)}" of ${boardName(from)}: left out`);
  if (!changed) ctx.out('nothing new in this file');
  return out;
}

export function cmdTake(ctx) {
  const [file] = ctx.args.pos;
  if (!file) throw new UsageError('take needs the file', `${ctx.m} take <file>`);
  const data = readHandover(ctx, path.resolve(ctx.cwd, file));
  const b = ctx.board();
  if (!b.loop) throw new Refusal('this board has no id of its own, so it cannot tell its cards from another board\'s', ctx.cmd('doctor'));
  if (data.from.board === b.loop) throw new Refusal('this board wrote that file: take it on the other board', `do: run minions take ${quote(path.basename(file))} on the board that is to get it`);
  if (data.kind === 'results' && data.to !== b.loop) throw new Refusal(`that file answers board ${data.to}, and this board is ${b.loop}: nothing is recorded`, 'do: take it on the board that sent the cards');
  return data.kind === 'cards' ? takeCards(ctx, data) : takeResults(ctx, data);
}

export function handoverLines(card) {
  const out = [];
  const o = card.origin;
  if (o) {
    out.push(`came from outside: ${originText(o)}`);
    if (o.linked?.length) out.push(`linked there, not sent: ${o.linked.map((x) => `${x.no ?? '?'} ${cut(x.title, 60)}`).join(' · ')}`);
    if (o.without?.length) out.push(`arrived without: ${o.without.join(' and ')}`);
  }
  if (card.sent && startable(card)) out.push(`sent to another board in ${card.sent.file} (${card.sent.at}): this board does not start it; minions send --back ${card.no} takes it back`);
  for (const s of Object.values(card.said)) {
    out.push(`said by ${boardName(s)}, not seen by this board: ${s.state} (taken ${s.at})`);
    if (s.proof) out.push(`  proof: ${s.proof}`);
    if (s.note) out.push(`  note: ${s.note}`);
    for (const line of s.done_when) out.push(`  ${line}`);
  }
  return out;
}

export function handoverJson(card) {
  const said = Object.values(card.said);
  return {
    ...(card.origin ? { origin: originText(card.origin) } : {}),
    ...(card.sent && startable(card) ? { sent: { file: card.sent.file, at: card.sent.at } } : {}),
    ...(said.length ? { said: said.map((s) => ({ board: boardName(s), state: s.state, proof: s.proof, note: s.note, done_when: s.done_when, at: s.at })) } : {}),
  };
}
