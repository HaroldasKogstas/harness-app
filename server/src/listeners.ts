const report = (error: unknown): void => void process.stderr.write(`A listener failed: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`);

export function callEach<A extends unknown[]>(listeners: Iterable<(...args: A) => unknown>, args: A, onError: (error: unknown) => void = report): void {
  for (const listener of listeners) {
    try {
      const result = listener(...args);
      if (result instanceof Promise) result.catch(onError);
    } catch (error) {
      onError(error);
    }
  }
}
