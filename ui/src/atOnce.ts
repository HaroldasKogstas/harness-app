import { useEffect, useRef, useState } from 'react';

const answerMs = 4000;

export type AtOnce<T extends object> = { id: string | null; over(id: string, served: T): T; ask(id: string, served: T, change: Partial<T>): void };

export function useAtOnce<T extends object>(waits: () => boolean = () => false): AtOnce<T> {
  const [asked, setAsked] = useState<{ id: string; change: Partial<T>; older: Partial<T>[] } | null>(null);
  const seen = useRef(new Map<string, T>());
  const waiting = (served: T): Partial<T> => {
    if (asked === null) return {};
    const keys = (Object.keys(asked.change) as Array<keyof T>).filter((key) => served[key] !== asked.change[key] && asked.older.some((values) => key in values && values[key] === served[key]));
    return Object.fromEntries(keys.map((key) => [key, asked.change[key]])) as Partial<T>;
  };
  useEffect(() => {
    if (asked === null) return;
    const timer = setInterval(() => !waits() && setAsked(null), answerMs);
    return () => clearInterval(timer);
  }, [asked]);
  useEffect(() => {
    const served = asked === null ? undefined : seen.current.get(asked.id);
    if (served !== undefined && Object.keys(waiting(served)).length === 0) setAsked(null);
  });
  return {
    id: asked?.id ?? null,
    over: (id, served) => {
      seen.current.set(id, served);
      return asked?.id === id ? { ...served, ...waiting(served) } : served;
    },
    ask: (id, served, change) =>
      setAsked((current) => {
        const before = current?.id === id ? current : null;
        return { id, change: { ...before?.change, ...change }, older: [...(before?.older ?? []), served, before?.change ?? {}] };
      }),
  };
}
