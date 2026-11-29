import { useCallback, useEffect, useRef, useState } from 'react';

export function useSyncedState<T>(state: T, setState: (next: T) => void): [T, (next: T) => void] {
  const [local, setLocal] = useState(state);
  const seen = useRef(JSON.stringify(state));
  const pending = useRef<string[]>([]);
  useEffect(() => {
    const incoming = JSON.stringify(state);
    if (incoming === seen.current) return;
    seen.current = incoming;
    const echo = pending.current.indexOf(incoming);
    if (echo >= 0) pending.current = pending.current.slice(echo + 1);
    else if (pending.current.length === 0) setLocal(state);
  }, [state]);
  const change = useCallback(
    (next: T) => {
      pending.current = [...pending.current, JSON.stringify(next)];
      setLocal(next);
      setState(next);
    },
    [setState],
  );
  return [local, change];
}
