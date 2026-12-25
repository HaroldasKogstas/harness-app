import { useEffect, useState } from 'react';

export const waitingLook = 'opacity-40 transition-opacity delay-200 motion-reduce:transition-none';

type Kept = { key: string; value: unknown; at: number };
export type Held = Map<string, Kept>;

export type Read<T> = { value: T | null; valueKey: string | null; at: number | null; loading: boolean; busy: boolean; problem: string | null };

export function useRead<T>(held: Held, name: string, key: string | null, round: number, read: () => Promise<T>): Read<T> {
  const [state, setState] = useState<{ key: string | null; round: number; value: T | null; valueKey: string | null; at: number | null; problem: string | null }>(() => {
    const kept = held.get(name);
    return { key: kept?.key ?? null, round: -1, value: (kept?.value as T | undefined) ?? null, valueKey: kept?.key ?? null, at: kept?.at ?? null, problem: null };
  });
  useEffect(() => {
    if (key === null) return;
    let current = true;
    read().then(
      (value) => {
        if (!current) return;
        const at = Date.now();
        held.set(name, { key, value, at });
        setState({ key, round, value, valueKey: key, at, problem: null });
      },
      (error: unknown) => {
        if (current) setState((before) => ({ ...before, key, round, problem: error instanceof Error ? error.message : String(error) }));
      },
    );
    return () => {
      current = false;
    };
  }, [key, round]);
  const settled = state.key === key && state.round === round;
  return { value: state.value, valueKey: state.valueKey, at: state.at, loading: state.key !== key || (state.value === null && state.problem === null), busy: !settled, problem: settled ? state.problem : null };
}

export function useLoaded<T>(held: Held, name: string, value: T | undefined, round: number): T | undefined {
  const [kept, setKept] = useState<{ round: number; value: T } | null>(() => {
    const before = held.get(name);
    return before === undefined ? null : { round: -1, value: before.value as T };
  });
  if (value !== undefined && kept?.round !== round) {
    held.set(name, { key: name, value, at: Date.now() });
    setKept({ round, value });
    return value;
  }
  return kept?.value;
}

export function keepShown<T>(held: Held, name: string, waits: boolean, value: T | undefined): T | undefined {
  if (waits) return held.get(name)?.value as T | undefined;
  if (value === undefined) held.delete(name);
  else held.set(name, { key: name, value, at: Date.now() });
  return value;
}

export function useLast<T>(held: Held, name: string, value: T | undefined): T | undefined {
  if (value === undefined) return held.get(name)?.value as T | undefined;
  held.set(name, { key: name, value, at: Date.now() });
  return value;
}
