type Batch = { started: boolean; force: boolean; done: Promise<void> };

// A running batch may have already selected its SQLite rows. Requests that arrive
// after that point need another read. Collapse them into one pass per owner.
export function createSyncQueue(run: (owner: string, force: boolean) => Promise<void>) {
  const tails = new Map<string, Batch>();

  return function sync(owner: string, force = false): Promise<void> {
    const previous = tails.get(owner);
    if (previous && !previous.started) {
      previous.force ||= force;
      return previous.done;
    }

    const start = async () => {
      batch.started = true;
      try {
        await run(owner, batch.force);
      } finally {
        if (tails.get(owner) === batch) tails.delete(owner);
      }
    };

    // A failed local read must not permanently block a later user retry.
    const done = previous ? previous.done.then(start, start) : Promise.resolve().then(start);
    const batch: Batch = { started: false, force, done };
    tails.set(owner, batch);
    return done;
  };
}
