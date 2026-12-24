// A tag: its title, its criteria with what was ticked, its parent, and whether it is open, parked or closed.
import { nameIn, nameOf } from './filenames.mjs';
import { holding } from './holds.mjs';
import { plain } from './shapes.mjs';

const tagOf = ({ file }, name) => nameIn(name.slice(file.length + 1).replace(/\.json$/, ''));

const fileIn = (folder, tag) => `${folder}/${nameOf(tag)}.json`;
export const fileOfTag = (tag) => fileIn('tags', tag);

export const TAGS = {
  folder: true,
  holds: holding({ s: 'parent parkedBy state stateAt why by title words at', a: 'criteria ticks', o: 'tickN', n: 'n', b: 'declared' }),
  keyOf: tagOf,
  write: ({ file, place }, tags, { spell, stands }) => [...tags].flatMap(([tag, one]) => {
    stands(one, [...place, tag]);
    return Object.entries(plain({ ...one, ticks: [...one.ticks] })).filter(([key]) => key !== 'tag').map(([key, value]) => [fileIn(file, tag), key, spell(value, [...place, tag, key])]);
  }),
  read: (kind, files, { value }) => new Map([...files].map(([name, held]) => {
    const one = { tag: tagOf(kind, name), ...value(held) };
    return Object.assign(one, { ticks: new Set(one.ticks) });
  }).sort((a, b) => a.n - b.n).map((one) => [one.tag, one])),
  at({ file }, files, [tag, ...keys]) {
    const text = files.get(fileIn(file, tag));
    return [text && JSON.parse(text), keys];
  },
};
