// A record in memory. old holds the ages in milliseconds past which a lock and a write outside the line belong to nobody alive;
// name begins each tip made here, so records that meet in one place make no tip twice.
export function memoryRecord(old, name = 'tip') {
  const writes = new Map();
  let newest = null;
  let lock = null;
  let made = 0;
  let now = 0;

  const lineOf = (tip) => {
    const line = [];
    for (let at = tip; at !== null; at = writes.get(at).from) line.unshift(at);
    return line;
  };
  const filesAt = (tip) => (tip === null ? new Map() : writes.get(tip).files);
  const holds = (tip) => tip === null || writes.has(tip);
  const isOld = (held) => Math.abs(now - held.since) > old.lock;
  const wentIn = (from, to) => newest === to || (writes.has(to) && lineOf(newest).includes(to) && !lineOf(from).includes(to));
  let damaged = false;
  const spoiled = new Set();
  const readable = () => {
    if (damaged) throw new Error('the record cannot be read: its newest write is damaged');
  };

  // each yield is a point where a process can be killed
  function* making({ from, changes, lines }, inside) {
    yield;
    if (!holds(from)) return null;
    const files = new Map(filesAt(from));
    for (const [path, text] of changes) {
      if (text === null) files.delete(path);
      else files.set(path, text);
    }
    const tip = `${name}-${++made}`;
    writes.set(tip, { from, files, lines: structuredClone(lines), since: now });
    yield;
    inside?.();
    return tip;
  }

  function* moving(from, to) {
    if (holds(from) && wentIn(from, to)) return 'moved';
    if (lock !== null && !isOld(lock)) return 'locked';
    const mine = { since: now };
    lock = mine;
    yield;
    // another write took the lock for one that belongs to nobody
    if (lock !== mine) return newest === from ? 'locked' : 'late';
    const first = newest === from && writes.has(to);
    if (first) {
      const left = lineOf(newest);
      newest = to;
      const line = new Set(lineOf(to));
      for (const tip of left) if (!line.has(tip)) writes.get(tip).since = now;
      yield;
    }
    lock = null;
    return first ? 'moved' : 'late';
  }

  function* writing(write) {
    return yield* moving(write.from, yield* making(write));
  }

  const whole = (steps) => {
    for (;;) {
      const { done, value } = steps.next();
      if (done) return value;
    }
  };

  // the store of one command; inside runs once, in its first make
  function open(inside = null) {
    let other = inside;
    return {
      make(write) {
        const once = other;
        other = null;
        return whole(making(write, once));
      },
      move: (from, to) => whole(moving(from, to)),
      read(tip = newest) {
        readable();
        return holds(tip) ? { tip, files: new Map(filesAt(tip)) } : null;
      },
      tip: () => newest,
      lines(after = null, to = newest) {
        readable();
        if (!holds(after) || !holds(to)) return null;
        const before = new Set(lineOf(after));
        return lineOf(to).filter((tip) => !before.has(tip)).flatMap((tip) => writes.get(tip).lines.map((line) => ({ ...structuredClone(line), tip })));
      },
      versions(path, most = Infinity, to = newest) {
        readable();
        if (!holds(to)) return null;
        const changed = lineOf(to).reverse().filter((tip) => filesAt(tip).get(path) !== filesAt(writes.get(tip).from).get(path));
        const textAt = (tip) => (spoiled.has(`${tip} ${path}`) ? { damaged: true } : { text: filesAt(tip).get(path) ?? null });
        return changed.slice(0, most).map((tip) => ({ tip, ...textAt(tip), lines: structuredClone(writes.get(tip).lines) }));
      },
      texts: (places) => places.map(({ tip, path }) => (tip === null || !holds(tip) || spoiled.has(`${tip} ${path}`) ? null : filesAt(tip).get(path) ?? null)),
      changedBetween(a, b) {
        if (!holds(a) || !holds(b)) return null;
        const [before, after] = [filesAt(a), filesAt(b)];
        return [...new Set([...before.keys(), ...after.keys()])].filter((path) => before.get(path) !== after.get(path));
      },
      sweep() {
        readable();
        if (lock !== null && isOld(lock)) lock = null;
        // what a write that stays was made on stays under it
        const stays = new Set(lineOf(newest));
        for (const [tip, { since }] of writes) if (now - since <= old.write) for (const under of lineOf(tip)) stays.add(under);
        for (const tip of [...writes.keys()]) if (!stays.has(tip)) writes.delete(tip);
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
    hold() {
      lock = { since: now };
      return () => { lock = null; };
    },
    begin(write) {
      const steps = moving(write.from, whole(making(write)));
      const { done, value } = steps.next();
      return () => (done ? value : whole(steps));
    },
    spoil(way) {
      damaged = way === 1;
      return damaged;
    },
    spoilText(way, tip, path) {
      if (way !== 1) return false;
      spoiled.add(`${tip} ${path}`);
      return true;
    },
    back(ms) {
      now -= ms;
    },
    pass(ms) {
      now += ms;
    },
    left: () => writes.size - lineOf(newest).length + (lock === null ? 0 : 1),
    starts: () => 0,
    // what goes from one record to another: the line up to a tip, null when it is not held, and such a line laid down here
    lineTo: (tip) => (holds(tip) ? lineOf(tip).map((one) => [one, writes.get(one)]) : null),
    lay(line) {
      for (const [tip, write] of line) if (!writes.has(tip)) writes.set(tip, { ...write, since: now });
      if (line.length) writes.get(line.at(-1)[0]).since = now;
    },
  };
}
