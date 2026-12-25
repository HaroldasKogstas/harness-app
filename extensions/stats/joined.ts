import { useEffect, useMemo, useRef, useState } from 'react';
import { knownAnswers, type LastCall, type PeerAnswer } from '@harness/extension-api';
import type { Part } from './merge.ts';
import type { Held, Read } from './reads.ts';

export const patienceMs = 1500;

export type Joined<J> = { value: J | null; valueKey: string | null; loading: boolean; busy: boolean };

type Asked = { from: number; to: number; per?: string; stackBy?: string };

const dayMs = 24 * 60 * 60 * 1000;

export function fitsRange(given: unknown, wanted: unknown, at: number): boolean {
  const was = given as Asked;
  const now = wanted as Asked;
  if (was.per !== now.per || was.stackBy !== now.stackBy) return false;
  if (was.to !== now.to && !(was.to < now.to && was.to > at)) return false;
  const shift = now.from - was.from;
  const length = now.to - now.from;
  return shift === 0 || (shift > 0 && Math.abs(was.to - was.from - length) < 1.5 * dayMs && shift <= length / 2);
}

export const lastCall = (as: string): LastCall => ({ as, fits: fitsRange });

export function usePatience(asking: boolean): boolean {
  const [over, setOver] = useState(false);
  useEffect(() => {
    if (!asking) return;
    const timer = setTimeout(() => setOver(true), patienceMs);
    return () => {
      clearTimeout(timer);
      setOver(false);
    };
  }, [asking]);
  return over;
}

export function useJoined<T, J>(held: Held, name: string, key: string | null, own: Read<T> | null, answers: ReadonlyArray<PeerAnswer<T>>, join: (parts: ReadonlyArray<Part<T>>) => J, by: readonly unknown[] = []): Joined<J> {
  const [late, setLate] = useState<string | null>(null);
  const shown = useRef(held.get(name));
  const asking = answers.some((answer) => answer.state === 'asking');
  const ownReady = own === null || own.problem !== null || (own.value !== null && !own.loading);
  const ready = key !== null && ownReady && (!asking || late === key);
  useEffect(() => {
    if (!asking || !ownReady || key === null || late === key) return;
    const timer = setTimeout(() => setLate(key), patienceMs);
    return () => clearTimeout(timer);
  }, [asking, ownReady, key, late]);
  const value = useMemo(() => {
    if (!ready) return null;
    const parts = partsOf(own?.value == null || own.loading ? undefined : own.value, knownAnswers(answers));
    return parts.length === 0 ? null : join(parts);
  }, [ready, own?.value, own?.loading, answers, ...by]);
  if (ready && key !== null) {
    shown.current = value === null ? undefined : { key, value, at: Date.now() };
    if (shown.current === undefined) held.delete(name);
    else held.set(name, shown.current);
  }
  const kept = shown.current;
  return { value: (kept?.value as J | undefined) ?? null, valueKey: kept?.key ?? null, loading: !ready || (value === null && asking), busy: own?.busy === true || answers.some((answer) => answer.state === 'asking' || (answer.state === 'ok' && answer.late)) };
}

export function useFrozen<T>(held: Held, name: string, answers: ReadonlyArray<PeerAnswer<T>>, round: number): Array<Part<T>> {
  const rounds = useRef(new Map<string, number>());
  return answers.flatMap((answer): Array<Part<T>> => {
    const { device } = answer;
    if (answer.state !== 'ok') return answer.last == null ? [] : [{ device, value: answer.last.value, since: answer.last.at }];
    const place = `${name} ${device}`;
    if (rounds.current.get(device) !== round || !held.has(place)) {
      rounds.current.set(device, round);
      held.set(place, { key: place, value: answer.value, at: Date.now() });
    }
    return [{ device, value: held.get(place)?.value as T }];
  });
}

export const partsOf = <T>(own: T | undefined, peers: ReadonlyArray<Part<T>>): Array<Part<T>> => [...(own === undefined ? [] : [{ device: null, value: own }]), ...peers];
