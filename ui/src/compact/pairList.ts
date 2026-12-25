import { useCallback, useState } from 'react';

type PairList = { width: number | null; hidden: boolean };

const key = 'harness.pairList';

function kept(): PairList {
  try {
    const { width, hidden } = JSON.parse(localStorage.getItem(key) ?? '{}') as Partial<PairList>;
    return { width: typeof width === 'number' && width > 0 ? width : null, hidden: hidden === true };
  } catch {
    return { width: null, hidden: false };
  }
}

export function usePairList(): PairList & { change(next: Partial<PairList>): void } {
  const [list, setList] = useState(kept);
  const change = useCallback((next: Partial<PairList>): void => {
    const after = { ...kept(), ...next };
    setList(after);
    try {
      localStorage.setItem(key, JSON.stringify(after));
    } catch {}
  }, []);
  return { ...list, change };
}
