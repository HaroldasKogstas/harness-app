export function oneRunAtATime<T>(): (key: string, run: () => Promise<T>) => Promise<T> {
  const runs = new Map<string, { done: Promise<T>; next: Promise<T> | null }>();
  const start = (key: string, run: () => Promise<T>): Promise<T> => {
    const busy = runs.get(key);
    if (busy !== undefined) return (busy.next ??= busy.done.then(() => start(key, run)));
    const done = run().finally(() => runs.delete(key));
    runs.set(key, { done, next: null });
    return done;
  };
  return start;
}
