const longStep = 30;

export function startsStep(before: string, last: string, next: string, caret: number): boolean {
  const grown = last.length - before.length;
  const change = next.length - last.length;
  if (grown * change < 0) return true;
  if (change <= 0) return false;
  const typed = next[caret - change] ?? '';
  if (typed === '\n') return true;
  return grown >= longStep && /\s/.test(next[caret - change - 1] ?? '') && !/\s/.test(typed);
}
