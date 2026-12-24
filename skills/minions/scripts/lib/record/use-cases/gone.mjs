// What the history of a record tells of the things that have ended, whether they left a file or not: the board with one of them on it again as it stood last,
// and the act that ended it.
//
// Handed in: store; tip(), the write the board stands at; lines(), those of the history up to where the board was read; files, those of the board; and
// boardWith(files), this board with these files; reads(file), which says of a version of a file whether it reads: one that does not is passed by.
//
//   withGone(label)     this board with a question, a rule or a text that has gone, and with every rule that ended it or was ended by it, each as it stood last;
//                       null when there was none of that number
//   withNamed(ids)      this board with whatever these acts wrote and has gone since
//   withEveryRule()     this board with every rule that has gone, each as it stood last
//   endedBy({ id, n, at, label })   the line of the act of this id, or of this number, at this moment when it is given; of a thing that no act ended by itself, the line of the act
//                       it left with, and with: the names of what it hung on. null when the history has neither
//   isGone(label)       whether the newest write that changed the file of a question, a rule or a text took it away
//   tagTurned(tag, state)   the line of the act since which the tag is in this state
//   gone()              the texts of the lines that say what went, and textOf(file), the last text of such a file, null when there is none
import { fileOfLabel, goneOf, isRule, mayGo } from '../domain/leaving.mjs';
import { fileOfTag } from '../domain/tags.mjs';
import { goneIn } from './act.mjs';

// the file went with the newest write that changed it, unless the number is another thing's by now
const NEAR = 2;

export function goneFrom({ store, tip, lines, files, boardWith, reads }) {
  const tipsOf = () => [...new Set(lines().map((line) => line.tip))];
  const acts = () => lines().filter((line) => !line.second);
  const textOf = (file) => (tip() === null ? null : store.versions(file, Infinity, tip()).find(reads(file))?.text ?? null);

  function withGone(label) {
    const whole = new Map(files);
    const put = (name) => {
      const file = name ? fileOfLabel(name) : null;
      const text = file && !whole.has(file) ? textOf(file) : null;
      if (text === null) return false;
      whole.set(file, text);
      const { ended, overturns } = JSON.parse(text);
      [ended?.by, overturns].forEach(put);
      return true;
    };
    return put(label) ? boardWith(whole) : null;
  }

  function withNamed(ids) {
    const wanted = new Set(ids);
    const tips = tipsOf();
    const wrote = new Set(acts().filter((line) => wanted.has(line.id)).map((line) => line.tip));
    const changed = tips.flatMap((one, i) => (wrote.has(one) ? store.changedBetween(tips[i - 1] ?? null, one) : []));
    const back = [...new Set(changed)].filter((file) => mayGo(file) && !files.has(file)).map((file) => [file, textOf(file)]).filter(([, text]) => text !== null);
    return back.length ? boardWith(new Map([...files, ...back])) : null;
  }

  function withEveryRule() {
    const stood = new Map();
    const tips = tipsOf();
    const under = new Map(tips.map((one, i) => [one, tips[i - 1]]));
    for (const line of lines()) {
      for (const { label } of goneIn([line]).flatMap(goneOf)) {
        const file = fileOfLabel(label);
        if (isRule(label) && !files.has(file)) stood.set(file, under.get(line.tip));
      }
    }
    const places = [...stood].map(([path, at]) => ({ tip: at, path }));
    const texts = places.length ? store.texts(places) : [];
    const back = places.map(({ path }, i) => [path, texts[i] === null || reads(path)({ text: texts[i] }) ? texts[i] : textOf(path)]).filter(([, text]) => text !== null);
    return boardWith(new Map([...files, ...back]));
  }

  function endedBy({ id = null, n = null, at = null, label }) {
    const own = id === null && n === null ? null : acts().findLast((line) => (id === null ? line.n === n && (at === null || line.at === at) : line.id === id));
    if (own) return { ...own, with: [] };
    for (const line of [...lines()].reverse()) {
      const left = line.second ? goneIn([line]).flatMap(goneOf).find((one) => one.label === label) : null;
      if (left) return { ...acts().findLast((one) => one.id === line.id), with: left.names };
    }
    return null;
  }

  function isGone(label) {
    const file = fileOfLabel(label);
    return !!file && tip() !== null && store.versions(file, 1, tip())[0]?.text === null;
  }

  function tagTurned(tag, state) {
    if (tip() === null) return null;
    const file = fileOfTag(tag);
    const versions = store.versions(file, Infinity, tip()).filter((version) => typeof version.text !== 'string' || reads(file)(version));
    const before = versions.findIndex(({ text }) => typeof text !== 'string' || JSON.parse(text).state !== state);
    const first = versions[(before < 0 ? versions.length : before) - 1];
    return first ? { ...first.lines.findLast((line) => !line.second), with: [] } : null;
  }

  return { withGone, withNamed, withEveryRule, endedBy, isGone, tagTurned, gone: () => goneIn(lines()), textOf };
}
