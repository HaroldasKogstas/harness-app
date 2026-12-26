import type { PeerAnswer, PeerDevice } from './index.ts';

export type Pc = PeerDevice & { here: boolean; color: string };

export type PcPick = { pcs: readonly Pc[]; all: boolean; session: boolean; here: boolean; peers: readonly Pc[]; marks: boolean };

export type PcBase = 'all' | 'session';

export type PcPlace = { base?: PcBase; own?: string; session?: string | null };

export type PcPickProps = { value: readonly string[] | undefined; onChange(value: string[] | undefined): void };

export type PcChoice = { base?: PcBase; value(): readonly string[] | undefined; useValue(): readonly string[] | undefined; onChange(value: string[] | undefined): void; off?(): string | undefined };

export const everyPc = 'all';

export const sessionPc = 'session';

export function pickedPcs(pcs: readonly Pc[], value: readonly string[] | undefined, { base = 'all', own, session }: PcPlace = {}): PcPick {
  const self = pcs.find((pc) => pc.deviceId === own) ?? pcs.find((pc) => pc.here);
  const named = pcs.filter((pc) => value?.includes(everyPc) === true || value?.includes(pc.deviceId) === true);
  const follows = value?.includes(sessionPc) === true || (base === 'session' && named.length === 0);
  const followed = pcs.find((pc) => pc.deviceId === session) ?? self;
  const picked = follows ? pcs.filter((pc) => pc === followed) : named.length > 0 ? named : pcs;
  const plain = picked.length === 1 && picked[0] === self && (session == null || session === self?.deviceId);
  return { pcs: picked, all: !follows && picked.length === pcs.length, session: follows, here: picked.some((pc) => pc.here), peers: picked.filter((pc) => !pc.here), marks: pcs.length > 1 && !plain };
}

export const pcsValue = (pcs: readonly Pc[], picked: readonly Pc[], base: PcBase = 'all'): string[] | undefined => (picked.length < pcs.length ? picked.map((pc) => pc.deviceId) : base === 'all' ? undefined : [everyPc]);

export const sessionValue = (base: PcBase = 'all'): string[] | undefined => (base === 'session' ? undefined : [sessionPc]);

export function togglePc(pcs: readonly Pc[], value: readonly string[] | undefined, deviceId: string, base?: PcBase): string[] | undefined {
  const now = pickedPcs(pcs, value, base === undefined ? {} : { base });
  const picked = now.session ? [] : now.pcs;
  const on = picked.some((pc) => pc.deviceId === deviceId);
  const next = pcs.filter((pc) => (pc.deviceId === deviceId ? !on : picked.includes(pc)));
  return pcsValue(pcs, next.length === 0 ? picked : next, base);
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
