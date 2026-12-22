import { useEffect, useMemo, useRef, useState } from 'react';
import { okAnswers, type PeerAnswer } from '@harness/extension-api';
import type { Part } from './merge.ts';
import type { Held, Read } from './reads.ts';

export const patienceMs = 1500;

export type Joined<J> = { value: J | null; valueKey: string | null; loading: boolean; busy: boolean };

export function useJoined<T, J>(held: Held, name: string, key: string | null, own: Read<T> | null, answers: ReadonlyArray<PeerAnswer<T>>, join: (parts: ReadonlyArray<Part<T>>) => J, by: readonly unknown[] = []): Joined<J> {
  const [late, setLate] = useState<string | null>(null);
  const shown = useRef({ name, kept: held.get(name) });
  if (shown.current.name !== name) shown.current = { name, kept: held.get(name) };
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
    const parts = [...(own?.value == null || own.loading ? [] : [{ device: null, value: own.value }]), ...okAnswers(answers).map((answer) => ({ device: answer.device, value: answer.value }))];
    return parts.length === 0 ? null : join(parts);
  }, [ready, own?.value, own?.loading, answers, ...by]);
  if (ready && key !== null && value !== null) {
    shown.current.kept = { key, value, at: Date.now() };
    held.set(name, shown.current.kept);
  }
  const { kept } = shown.current;
  return { value: (kept?.value as J | undefined) ?? null, valueKey: kept?.key ?? null, loading: !ready, busy: own?.busy === true || answers.some((answer) => answer.state === 'asking' || (answer.state === 'ok' && answer.late)) };
}

export function useFrozen<T>(held: Held, name: string, answers: ReadonlyArray<PeerAnswer<T>>, round: number): Array<Part<T>> {
  const rounds = useRef(new Map<string, number>());
  return okAnswers(answers).map(({ device, value }) => {
    const place = `${name} ${device}`;
    if (rounds.current.get(device) !== round || !held.has(place)) {
      rounds.current.set(device, round);
      held.set(place, { key: place, value, at: Date.now() });
    }
    return { device, value: held.get(place)?.value as T };
  });
}

export const partsOf = <T>(own: T | undefined, peers: ReadonlyArray<Part<T>>): Array<Part<T>> => [...(own === undefined ? [] : [{ device: null, value: own }]), ...peers];
