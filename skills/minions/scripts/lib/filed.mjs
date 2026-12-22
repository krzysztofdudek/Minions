import { criterionText } from './input.mjs';
import { farText } from './boards.mjs';
import { classText } from './cmd-board.mjs';
import { PICK_ROLES, pickText } from './agents.mjs';
import { Refusal, cut, localDay, plural } from './util.mjs';
import { filedForRefs } from './refs.mjs';
import { tagEventText, tickedTag } from './tags.mjs';
import { untilText } from './later.mjs';

const NOT_FILING = new Set(['seen', 'run', 'run.end', 'agent.start', 'agent.end', 'remote.down', 'remote.up', 'batch.retry']);

function sentences(b, since, keep = () => true) {
  const out = new Map();
  for (const e of b.ownerActs) {
    if (e.n <= since || NOT_FILING.has(e.do) || !keep(e)) continue;
    let s = out.get(e.words);
    if (!s) out.set(e.words, (s = { words: e.words, events: [] }));
    s.events.push(e);
  }
  return [...out.values()];
}

const lastN = (s) => s.events.at(-1).n;
const latest = (list) => list.reduce((a, s) => (!a || lastN(s) > lastN(a) ? s : a), null);
const loose = (text) => String(text ?? '').toLowerCase().replace(/\s+/g, ' ').trim();

function scopeText(b, s) {
  return s.startsWith('card:') ? `card:${b.cardsOf(s.slice(5).split(',')).map((c) => c.no).join(',')}` : s;
}

function cardEntry(b, card) {
  const probes = card.probes.map((id) => b.probes.get(id)).filter((p) => p && !p.retired);
  return {
    no: card.no, title: card.title, kind: card.kind, class: card.class, classGiven: card.classGiven, tags: card.tags, area: card.area, column: b.column(card),
    proof: [...card.criteria.map(criterionText), ...probes.map((p) => `probe P${p.no} passes: \`${p.cmd}\``)],
  };
}

function ruleEntry(b, d) {
  return {
    label: `D${d.no}`, text: d.text, scope: d.scope.length ? d.scope.map((s) => scopeText(b, s)) : ['lead'], boundary: d.boundary,
    replaces: d.replaces.map((id) => b.label(id)), inForce: b.decisionInForce(d),
  };
}

function editText(b, set) {
  const nos = (ids) => b.cardsOf(ids).map((c) => c.no).join(' ') || 'none';
  const show = {
    title: (v) => `title "${v}"`, why: (v) => `why "${v ?? ''}"`, plain: (v) => `plain line "${v ?? ''}"`, criteria: (v) => `done when ${v.map(criterionText).join('; ') || 'nothing'}`,
    class: (v) => `class ${v}`, difficulty: (v) => `difficulty ${v}`, kind: (v) => `kind ${v}`, area: (v) => `area ${v ?? 'none'}`, tags: (v) => `tags ${v.join(' ') || 'none'}`,
    after: (v) => `after ${nos(v)}`, caused_by: (v) => `caused by ${nos(v)}`, from_cards: (v) => `from cards ${nos(v)}`, related: (v) => `related ${nos(v)}`, far_from: (v) => `from cards of other boards ${v.map(farText).join(' ')}`, far_related: (v) => `related cards of other boards ${v.map(farText).join(' ')}`, from: (v) => `from ${v ? b.label(v) : 'none'}`, repo: (v) => `repo ${v ?? 'none'}`,
    pick: (v) => `pick ${v ? PICK_ROLES.filter((r) => v[r]).map((r) => `${r} ${pickText(v[r])}`).join(' · ') : 'none'}`,
  };
  return `edited: ${Object.entries(set ?? {}).map(([k, v]) => (show[k] ? show[k](v) : k)).join(' · ')}`;
}

function cardChanges(b, e) {
  const why = e.why ? `: ${e.why}` : '';
  const note = e.note ? `: ${e.note}` : '';
  const one = (id, what) => [[id, what]];
  const each = (what) => (e.cards ?? []).map((id) => [id, what]);
  switch (e.do) {
    case 'card.edit': return one(e.card, editText(b, e.set));
    case 'card.accept': return each('accepted');
    case 'card.consider': return each(e.back ? 'taken out of consideration' : `taken into consideration${note}`);
    case 'card.mark': return each(`${{ dropped: 'dropped', deferred: 'put away', open: 'reopened' }[e.state] ?? e.state}${why}`);
    case 'card.rank': return one(e.card, 'moved in the order');
    case 'card.priority': return one(e.card, e.priority == null ? 'priority cleared' : `priority ${e.priority}`);
    case 'card.done': return each(`declared done${note}`);
    case 'card.carry': return one(e.card, e.off ? `carried by nobody any more${why}` : `taken into work by ${e.carrier}`);
    case 'card.see': return each(`looked at${note}`);
    case 'card.return': return one(e.card, 'sent back to Ready');
    case 'tick': return tickedTag(e) ? [] : e.cards ? each(e.cards.length > 1 ? `ticked in one act with ${plural(e.cards.length - 1, 'more card', 'more cards')}${e.select ? ` (${e.select})` : ''}` : 'ticked') : one(e.card, e.index == null ? 'ticked' : `ticked line ${e.index + 1}`);
    case 'probe.add': return one(e.card, `probe P${b.probes.get(e.id)?.no} added: \`${e.cmd}\``);
    case 'criterion.tests': return one(e.card, e.probes ? `[run] ${e.criterion + 1} proven by ${e.probes.map((id) => `P${b.probes.get(id)?.no}`).join(', ')} again: ${e.why}` : e.every ? `[run] ${e.criterion + 1} measured by ${e.check} over every item of its scope` : `[run] ${e.criterion + 1} proven by the tests ${(e.tests ?? []).map((t) => `"${t}"`).join(', ')} of ${e.check}`);
    case 'probe.retire': {
      const p = b.probes.get(e.probe);
      return p ? one(p.card, `probe P${p.no} retired${why}`) : [];
    }
    case 'probe.repair': {
      const p = b.probes.get(e.probe);
      return p ? one(p.card, `probe P${p.no} changed in place`) : [];
    }
    case 'probe.exclusive': {
      const p = b.probes.get(e.probe);
      return p ? one(p.card, `probe P${p.no} ${e.on ? 'runs alone' : 'runs beside other probes'}${why}`) : [];
    }
    case 'probe.unretire': {
      const p = b.probes.get(e.probe);
      return p ? one(p.card, `probe P${p.no} guards again${why}`) : [];
    }
    case 'probe.move': {
      const p = b.probes.get(e.probe);
      return p ? one(p.card, `probe P${p.no} moved to ${e.to}`) : [];
    }
    case 'probe.attach': {
      const p = b.probes.get(e.probe);
      return p ? each(`probe P${p.no} guards this card too`) : [];
    }
    case 'probe.detach': {
      const p = b.probes.get(e.probe);
      return p ? each(`probe P${p.no} no longer guards this card${why}`) : [];
    }
    case 'exhibit': return one(e.card, `exhibit ${e.file}`);
    default: return [];
  }
}

function otherAct(b, e) {
  switch (e.do) {
    case 'init': return `board started: ${e.goal}`;
    case 'share': return 'record shared: it travels to the other machines';
    case 'goal': return `goal: ${e.goal}`;
    case 'config': return `setting ${e.key} = ${e.value}`;
    case 'tag':
    case 'series': return `tag ${e.tag} ${tagEventText(e, b.loopedParents.has(e.id))}`;
    case 'tick': return `tag ${tickedTag(e)} ticked`;
    case 'engine': return `engine ${e.on ? 'on' : 'off'}`;
    case 'question': return `Q${b.questions.get(e.id)?.no} asked: ${e.text}`;
    case 'answer': return `${b.label(e.question)} answered: ${e.text}`;
    case 'fine': return `${b.label(e.ref)} marked fine`;
    case 'later': {
      const names = (e.items ?? []).map((k) => { const [kind, id] = k.split(':'); return kind === 'task' ? `card ${b.cards.get(id)?.no ?? '?'}` : b.label(id); });
      return `${names.join(' ')} ${e.back ? 'brought back' : `put off ${untilText(b, e.until)}`}`;
    }
    default: return e.batch ? `${e.do} ${b.label(e.batch)}` : e.do;
  }
}

function entry(b, s) {
  const added = new Set(s.events.filter((e) => e.do === 'card.add').map((e) => e.id));
  const out = { words: s.words, via: s.events.at(-1).via ?? null, at: s.events.at(-1).at, cards: [], rules: [], changes: [], also: [] };
  for (const e of s.events) {
    if (e.do === 'card.add') {
      const card = b.cards.get(e.id);
      if (card) out.cards.push(cardEntry(b, card));
    } else if (e.do === 'decision') {
      const d = b.decisions.get(e.id);
      if (d) out.rules.push(ruleEntry(b, d));
    } else {
      const changes = cardChanges(b, e);
      for (const [id, what] of changes) {
        const card = b.cards.get(id);
        if (card && !added.has(id)) out.changes.push({ no: card.no, title: card.title, what });
      }
      if (!changes.length) out.also.push(otherAct(b, e));
    }
  }
  return out;
}

// what each sentence recorded in his name today became, newest first
export function saidToday(b) {
  const today = localDay();
  return sentences(b, 0, (e) => localDay(Date.parse(e.at)) === today).map((s) => {
    const answers = new Set(s.events.filter((e) => e.do === 'decision' && e.answers).map((e) => b.label(e.id)));
    const x = entry(b, s);
    return {
      words: x.words, via: x.via, at: x.at,
      became: [...x.cards.map((c) => `card ${c.no} filed: ${c.title}`), ...x.rules.filter((d) => !answers.has(d.label)).map((d) => `${d.boundary ? 'boundary' : 'rule'} ${d.label} recorded: ${d.text}`), ...x.changes.map((c) => `card ${c.no} ${c.what}`), ...x.also],
    };
  }).sort((x, y) => Date.parse(y.at) - Date.parse(x.at));
}

function print(ctx, s) {
  ctx.out(`"${s.words}" · via ${s.via} · ${s.at}`);
  if (s.cards.length) ctx.out('cards:');
  for (const c of s.cards) {
    ctx.out(`  ${c.no} · ${c.title}`);
    ctx.out(`     ${c.kind} · class ${classText(c)} · ${c.tags.length ? `tags ${c.tags.join(' ')}` : 'no tag'} · ${c.area ? `area ${c.area}` : 'no area'} · ${c.column}`);
    for (const line of c.proof) ctx.out(`     ${line}`);
    if (!c.proof.length) ctx.out('     no proof line');
  }
  if (s.rules.length) ctx.out('rules:');
  for (const d of s.rules) {
    ctx.out(`  ${d.boundary ? 'boundary ' : ''}${d.label}: ${d.text}`);
    ctx.out(`     scope ${d.scope.join(' ')}${d.replaces.length ? ` · replaces ${d.replaces.join(' ')}` : ''}${d.inForce ? '' : ' · ended'}`);
  }
  if (s.changes.length) ctx.out('changes to cards that existed:');
  for (const c of s.changes) ctx.out(`  ${c.no} · ${cut(c.title, 60)}: ${c.what}`);
  if (s.also.length) ctx.out('also:');
  for (const line of s.also) ctx.out(`  ${line}`);
}

export function cmdFiled(ctx) {
  const a = ctx.args;
  if (a.has('ref')) return filedForRefs(ctx, a.all('ref'));
  const b = ctx.board();
  let list;
  if (a.has('words')) {
    const start = loose(a.get('words'));
    const found = latest(sentences(b, 0).filter((s) => loose(s.words).startsWith(start)));
    if (!found) throw new Refusal(`no sentence of the owner starts with "${a.get('words')}"`, 'do: give the first words of something recorded in his name; filed --all shows what came since the start of today');
    list = [found];
  } else if (a.bool('all')) {
    list = sentences(b, b.since.n);
  } else {
    list = [latest(sentences(b, 0))].filter(Boolean);
  }
  const out = list.map((s) => entry(b, s));
  if (ctx.json) return { sentences: out.map((s) => ({ ...s, cards: s.cards.map(({ classGiven, ...c }) => c) })) };
  if (!out.length) ctx.out(a.bool('all') ? 'nothing is recorded in the owner\'s name since the start of today' : 'nothing is recorded in the owner\'s name');
  out.forEach((s, i) => {
    if (i) ctx.out('');
    print(ctx, s);
  });
}
