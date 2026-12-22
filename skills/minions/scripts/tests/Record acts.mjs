// What an act of the tests does to a state of the record, as act() asks for it.
const next = (files) => JSON.parse(files.get('board.json') ?? '{"next":1}').next;

export const cardFile = (no) => `cards/${String(Math.floor(no / 100)).padStart(2, '0')}/${no}.json`;

// a card with the next number of the board
export const fileCard = (title, person) => (files) => {
  const no = next(files);
  return {
    changes: new Map([['board.json', JSON.stringify({ next: no + 1 })], [cardFile(no), JSON.stringify({ no, title })]]),
    lines: [{ id: `${person}-${title}`, person, machine: 'attic', at: '2031-03-10T09:00:00.000Z', act: `files ${no}`, words: null }],
  };
};
