// A record in memory. old holds the ages in milliseconds past which a lock and a write outside the line belong to nobody alive.
export function memoryRecord(old) {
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

  // each yield is a point where a process can be killed
  function* making({ from, changes, lines }, inside) {
    yield;
    if (!holds(from)) return null;
    const files = new Map(filesAt(from));
    for (const [path, text] of changes) {
      if (text === null) files.delete(path);
      else files.set(path, text);
    }
    const tip = `tip-${++made}`;
    writes.set(tip, { from, files, lines: structuredClone(lines), since: now });
    yield;
    inside?.();
    return tip;
  }

  function* moving(from, to) {
    if (lock !== null && now - lock <= old.lock) return 'locked';
    lock = now;
    yield;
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
        return holds(tip) ? { tip, files: new Map(filesAt(tip)) } : null;
      },
      lines(after = null) {
        if (!holds(after)) return null;
        const before = new Set(lineOf(after));
        return lineOf(newest).filter((tip) => !before.has(tip)).flatMap((tip) => writes.get(tip).lines.map((line) => ({ ...structuredClone(line), tip })));
      },
      versions(path, most = Infinity) {
        const changed = lineOf(newest).reverse().filter((tip) => filesAt(tip).get(path) !== filesAt(writes.get(tip).from).get(path));
        return changed.slice(0, most).map((tip) => ({ tip, text: filesAt(tip).get(path) ?? null, lines: structuredClone(writes.get(tip).lines) }));
      },
      changedBetween(a, b) {
        if (!holds(a) || !holds(b)) return null;
        const [before, after] = [filesAt(a), filesAt(b)];
        return [...new Set([...before.keys(), ...after.keys()])].filter((path) => before.get(path) !== after.get(path));
      },
      sweep() {
        if (lock !== null && now - lock > old.lock) lock = null;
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
      lock = now;
      return () => { lock = null; };
    },
    pass(ms) {
      now += ms;
    },
    left: () => writes.size - lineOf(newest).length + (lock === null ? 0 : 1),
    starts: () => 0,
  };
}
