// A record in memory. open() gives one command's store on it; the function handed to it runs once, inside that store's
// first write and before its tip is compared, so a second writer can do its whole act there.
export function memoryRecord() {
  const states = [{ tip: null, files: new Map(), lines: [] }];
  let left = [];
  const newest = () => states.at(-1);
  const at = (tip) => {
    const state = states.find((one) => one.tip === tip);
    if (!state) throw new Error(`the record has no tip ${tip}`);
    return state;
  };

  // each yield is a point where a process can be killed
  function* writing({ from, changes, lines }, between) {
    yield;
    const files = new Map(at(from).files);
    for (const [path, text] of changes) {
      if (text === null) files.delete(path);
      else files.set(path, text);
    }
    const made = { tip: null, files, lines: structuredClone(lines) };
    left.push(made);
    yield;
    between?.();
    const written = newest().tip === from;
    if (written) {
      made.tip = `tip-${states.length}`;
      states.push(made);
      yield;
    }
    left = left.filter((one) => one !== made);
    return written ? { written, tip: made.tip } : { written };
  }

  function open(between = null) {
    let second = between;
    return {
      read(tip) {
        const state = tip === undefined ? newest() : at(tip);
        return { tip: state.tip, files: new Map(state.files) };
      },
      write(write) {
        const steps = writing(write, second);
        second = null;
        for (;;) {
          const { done, value } = steps.next();
          if (done) return value;
        }
      },
      lines(after = null) {
        return states.slice(states.indexOf(at(after)) + 1).flatMap(({ tip, lines }) => lines.map((line) => ({ ...structuredClone(line), tip })));
      },
      lastVersion(path) {
        const gone = states.findLastIndex((state, i) => i > 0 && states[i - 1].files.has(path) && !state.files.has(path));
        if (gone < 0 || newest().files.has(path)) return null;
        return { text: states[gone - 1].files.get(path), lines: structuredClone(states[gone].lines) };
      },
      changedBetween(a, b) {
        const [before, after] = [at(a).files, at(b).files];
        return [...new Set([...before.keys(), ...after.keys()])].filter((path) => before.get(path) !== after.get(path));
      },
      sweep() {
        left = [];
      },
    };
  }

  return {
    open,
    cut(step, write) {
      const steps = writing(write);
      for (let i = 0; i < step; i++) if (steps.next().done) return false;
      return true;
    },
    left: () => left.length,
    starts: () => 0,
  };
}
