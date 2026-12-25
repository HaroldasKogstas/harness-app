const sliceMs = 15;

export async function inSlices<Result>(steps: Generator<unknown, Result>): Promise<Result> {
  let from = performance.now();
  for (;;) {
    const step = steps.next();
    if (step.done === true) return step.value;
    if (performance.now() - from < sliceMs) continue;
    await new Promise((resolve) => setTimeout(resolve));
    from = performance.now();
  }
}

export function atOnce<Result>(steps: Generator<unknown, Result>): Result {
  for (;;) {
    const step = steps.next();
    if (step.done === true) return step.value;
  }
}
