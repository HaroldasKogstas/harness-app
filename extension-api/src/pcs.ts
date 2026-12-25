import type { PeerAnswer, PeerDevice } from './index.ts';

export type Pc = PeerDevice & { here: boolean; color: string };

export type PcPick = { pcs: readonly Pc[]; all: boolean; here: boolean; peers: readonly Pc[] };

export type PcPickProps = { value: readonly string[] | undefined; onChange(value: string[] | undefined): void };

export type PcChoice = { useValue(): readonly string[] | undefined; onChange(value: string[] | undefined): void; off?(): string | undefined };

export function pickedPcs(pcs: readonly Pc[], value: readonly string[] | undefined): PcPick {
  const known = value === undefined ? [] : pcs.filter((pc) => value.includes(pc.deviceId));
  const picked = known.length === 0 ? pcs : known;
  return { pcs: picked, all: picked.length === pcs.length, here: picked.some((pc) => pc.here), peers: picked.filter((pc) => !pc.here) };
}

export function togglePc(pcs: readonly Pc[], value: readonly string[] | undefined, deviceId: string): string[] | undefined {
  const { pcs: picked } = pickedPcs(pcs, value);
  const on = picked.some((pc) => pc.deviceId === deviceId);
  const next = pcs.filter((pc) => (pc.deviceId === deviceId ? !on : picked.includes(pc)));
  if (next.length === pcs.length) return undefined;
  return (next.length === 0 ? picked : next).map((pc) => pc.deviceId);
}

export type LastAnswer<T> = { value: T; at: number };

export type KnownAnswer<T> = { device: string; name: string; value: T; since: number | null };

export const knownAnswers = <T>(answers: readonly PeerAnswer<T>[]): Array<KnownAnswer<T>> =>
  answers.flatMap((answer): Array<KnownAnswer<T>> => {
    const { device, name } = answer;
    if (answer.state === 'ok') return [{ device, name, value: answer.value, since: null }];
    return answer.last == null ? [] : [{ device, name, value: answer.last.value, since: answer.last.at }];
  });

export type ClockGap = { gap: number; late: number };

const clockKeepMs = 60_000;

const clockPauseMs = 5000;

const lateStepMs = 250;

const latestMs = 2500;

export function createClocks(): (stream: string, theirs: number, ours: number) => ClockGap {
  const clocks = new Map<string, { theirs: number; ours: number; readings: Array<{ at: number; gap: number }>; known: ClockGap }>();
  return (stream, theirs, ours) => {
    const clock = clocks.get(stream) ?? { theirs: -Infinity, ours: -Infinity, readings: [], known: { gap: 0, late: 0 } };
    clocks.set(stream, clock);
    const step = theirs - clock.theirs;
    if (ours < clock.ours || (step <= 0 && step > -clockPauseMs)) return clock.known;
    clock.theirs = theirs;
    clock.ours = ours;
    if (step > clockPauseMs) return clock.known;
    clock.readings = [...(step < 0 ? [] : clock.readings.filter((reading) => ours - reading.at < clockKeepMs)), { at: ours, gap: ours - theirs }];
    const gaps = clock.readings.map((reading) => reading.gap);
    const gap = Math.min(...gaps);
    clock.known = { gap, late: Math.min(latestMs, Math.floor((Math.max(...gaps) - gap) / lateStepMs) * lateStepMs) };
    return clock.known;
  };
}
