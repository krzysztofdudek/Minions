// The shape of a kind of which only a line is left once a thing of it ends. While it has not ended it has a file of its own, told field by field (told.mjs).
//
// The board has of an ended thing what its line tells, and over: how it ended, by which act and when. The write that ends it leaves the whole of it in the
// history first (wholes). An act on such a thing has the whole of it brought back from there before (bringBack in state.mjs), and it ends anew with that write.
import { idsOf, labelsOf } from './labels.mjs';
import { NOBODY, atItsId, before, byId, byNumber, fileNames, inOneLine, inOrder, insideTold, plain, withoutBeside } from './shapes.mjs';
import { same, teller as tellerOf } from './told.mjs';

// kind, fields, here  as teller() in told.mjs has them; teller: how the file tells it
// line                { fields, forms, implied, settle, quiet } how its line does: fields are the ones a line has, each with what it is where the line does not
//                     say it; quiet: those that a line without them says nothing wrong about
// endOf(thing, board) how it ended, or null while it has not
// lineOf(thing)       what of it the line is told from, when that is not the thing alone
// files               the file of the thing, by the folder and the name its number gives
// takes, ended        which files are of this kind, and which of those hold lines
// linesIn(folder)     the file of its line
// lineOnly            the fields the board has only of one that ended, so its file never tells them
// labelled            the fields that name things which may leave the record, by their labels there (labels.mjs)
// more                { write(thing, board) -> what else its file tells, read(content, reader) -> the content without it and what is still to be done with the thing }
const NOTHING_AFTER = { after() {} };
export function leavingLines({ kind, fields: all, here = {}, teller, line, endOf, lineOf = (thing) => thing, files, takes, ended, linesIn, lineOnly = ['over'], labelled = [], more = null }) {
  const ownForms = new Set(Object.values(line.forms).flatMap(({ of }) => of));
  const lines = tellerOf({ kind, fields: { ...all, ...line.fields }, forms: line.forms, here, implied: (key, thing) => !Object.hasOwn(line.fields, key) || !!line.implied?.(key, thing), settle: line.settle, holds: line.holds });
  const onLine = new Set([...Object.keys(line.fields), ...Object.values(line.forms).flatMap(({ of }) => of), ...line.quiet ?? []]);
  const tellLine = (thing, over, board) => lines.tell({ ...lineOf(thing, board), over }, board);
  const byLabel = (said, board) => ({ ...said, ...Object.fromEntries(labelled.filter((key) => said[key]).map((key) => [key, labelsOf(board, said[key])])) });
  const meant = (thing, { after }) => {
    if (labelled.some((key) => thing[key]?.length)) after((board) => { for (const key of labelled) thing[key] &&= idsOf(board, thing[key]); });
    return thing;
  };
  // what a line does not say though the thing holds it: somebody changed one that ended and did not have it brought back
  const lostBy = (thing) => Object.keys(all).filter((key) => !onLine.has(key) && thing[key] != null && !same(thing[key], all[key]));
  const readWhole = (content, reader, board) => {
    const spelled = reader.value(withoutBeside(content));
    const { said, then } = more ? more.read(spelled, reader) : { said: spelled, then: () => {} };
    const thing = meant(teller.read(said, board), reader);
    then(thing, board);
    return thing;
  };
  return {
    // the names of what its file may tell and of what its line may
    names: Object.freeze({ file: Object.freeze(teller.names.filter((key) => !lineOnly.includes(key))), line: Object.freeze([...Object.keys(line.fields).filter((key) => !ownForms.has(key)), ...Object.keys(line.forms)]) }),
    // what the board keeps of a thing: all of it, or the line of one that ended
    keptOf(thing, board) {
      const over = endOf(thing, board);
      return over ? tellLine(thing, over, board) : thing;
    },
    readWhole,
    shape: {
      folder: true,
      holds: { ...teller.holds, ...more?.holds },
      lineHolds: lines.holds,
      takes,
      write({ part, place }, map, { fields, spell, stands }, { board, unknown, wholes, homes }) {
        const named = fileNames();
        return inOrder({ part }, map).flatMap(([id, thing]) => {
          const odd = [...teller.odd(thing), ...(thing.over ? lostBy(thing) : [])];
          if (odd.length) unknown(`${part} > ${id} has ${odd.join(', ')}, which the list of its fields does not name${thing.over ? ' for one that ended' : ''}`);
          const at = named(thing);
          stands(thing, [...place, id]);
          const over = endOf(thing, board);
          const name = files(thing, at);
          if (!thing.over) homes?.set(id, { part, file: name, ends: !!over });
          const whole = () => {
            const pieces = fields(plain(byLabel(teller.tell(thing, board), board)), [...place, id, 'told']).map(([key, text]) => [name, key, text]);
            for (const [key, text] of more?.write(thing, { spell, place: [...place, id] }, board) ?? []) pieces.push([name, key, text]);
            return pieces;
          };
          if (!over) return whole();
          if (wholes && !thing.over) wholes.push(...whole());
          return [[linesIn(at.slice(0, at.indexOf('/'))), null, inOneLine(fields(plain(byLabel(tellLine(thing, over, board), board)), [...place, id, 'line']))]];
        });
      },
      read(kind, held, reader, put, board) {
        const things = [...held].flatMap(([name, content]) => (ended.test(name) ? content.map((line) => meant(lines.read(reader.value(line), board), reader)) : [readWhole(content, reader, board)]));
        return new Map(things.sort(before).map((thing) => [thing.id, thing]));
      },
      at: (one, texts, keys) => insideTold(atItsId(one, texts, keys)),
      seen: (content, name) => (ended.test(name) ? lines.read(content, NOBODY) : teller.read(more ? more.read(content, NOTHING_AFTER).said : content, NOBODY)),
      readWhole,
      // where the history may have the whole of a thing: by its number, or by its id when the number was another's too
      of: kind,
      wholeIn: (thing) => [byNumber(thing), byId(thing)].map((at) => files(thing, at)),
    },
  };
}
