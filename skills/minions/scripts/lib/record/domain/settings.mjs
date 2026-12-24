// Every setting has one home, told by its key: what decides whether work is good enough is the board's and goes to every machine, and what says how this machine
// runs its agents and commands is the machine's own and is never sent.
import { fieldOf, plain } from './shapes.mjs';

const OF_A_MACHINE = /^(?:(?:runner|agents|models|budget)\.|(?:engine\.tags|engine\.gap|wip|credit\.pause|agent\.silent|lead\.silent|shell|worktrees|dispatch\.bring|probes\.container|sift\.cmd|sift\.timeout|surface\.cmd|remote\.pause|remote\.timeout|sync\.timeout|log\.days)$)/;
export const isOfMachine = (key) => OF_A_MACHINE.test(key);

// what no board of this form has: whether the lead's cards enter work by themselves, and when a record of entries is sent and cut
export const GONE_SETTINGS = Object.freeze(['intake', 'sync.push', 'sync.keep']);

// the one word for where a key lies, as set and config say it
export const homeOf = (key) => (isOfMachine(key) ? 'this machine' : 'the board');

const NAME = 'settings';

// ofMachine: whether these are the settings of this machine, which are read after those of the board
export const SETTINGS = (ofMachine) => ({
  folder: false,
  holds: { [NAME]: 'o' },
  write: ({ file, place }, raw, { spell }) => [[file, NAME, `{${Object.keys(raw).filter((key) => isOfMachine(key) === ofMachine && !GONE_SETTINGS.includes(key)).map((key) => `\n  ${JSON.stringify(key)}: ${spell(plain(raw[key]), [...place, key])}`).join()}}`]],
  read({ file }, files, { value }, put, board) {
    const all = Object.entries(value(fieldOf(files, file, NAME))).map(([key, { value: set, by, words, n, at, preset }]) => [key, { value: set, by, words, n, at, preset }]);
    if (!ofMachine) return Object.fromEntries(all);
    Object.assign(board.cfgRaw, Object.fromEntries(all));
  },
});
