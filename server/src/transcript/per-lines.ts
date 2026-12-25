import type { TranscriptLine } from '@harness/extension-api';

export function perLines<T>(of: (lines: readonly TranscriptLine[]) => T): (lines: readonly TranscriptLine[]) => T {
  const known = new WeakMap<readonly TranscriptLine[], { value: T }>();
  return (lines) => {
    const kept = known.get(lines) ?? { value: of(lines) };
    known.set(lines, kept);
    return kept.value;
  };
}
