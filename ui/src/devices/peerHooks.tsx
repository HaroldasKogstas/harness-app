import { useEffect, useMemo, useRef, useState } from 'react';
import { peerWaitMs, type DeviceFilterProps, type DeviceLinesProps, type LastAnswer, type LastCall, type PeerAnswer, type PeerDevice, type z } from '@harness/extension-api';
import { stamp } from '@harness/protocol/when';
import { Select } from '../controls.tsx';
import { DeviceBadge, HomeBadge, useHomePc, usePeerPcs } from './DeviceMark.tsx';
import { forgetLast, keepLast, lastOf, type Last } from './lastAnswers.ts';
import { notShared, type PeerData, type PeerUpdate } from './peerData.ts';
import { useInSight } from '../shown.tsx';

type Known = { sign: string; round: number | null; update: PeerUpdate; at: number };

const firstRetryMs = 2000;

const longestRetryMs = 60_000;

const olderText = (name: string): string => `${name} runs an older Harness. Update it there.`;

export function checkedUpdate(schema: z.ZodType, update: PeerUpdate, name: string): PeerUpdate {
  if (update.error !== undefined) return / has no (?:data|action) /.test(` ${update.error}`) ? { error: olderText(name) } : update;
  const parsed = schema.safeParse(update.value);
  return parsed.success ? { value: parsed.data } : { error: olderText(name) };
}

const fitted = new WeakMap<Last, LastAnswer<unknown> | null>();

function fittedLast(schema: z.ZodType, last: Last | null): LastAnswer<unknown> | null {
  if (last === null) return null;
  let answer = fitted.get(last);
  if (answer === undefined) {
    const parsed = schema.safeParse(last.value);
    fitted.set(last, (answer = parsed.success ? { value: parsed.data, at: last.at } : null));
  }
  return answer;
}

function answerOf(peer: PeerDevice, known: Known | undefined, sign: string, round: number | null, lastFor?: () => LastAnswer<unknown> | null): PeerAnswer<unknown> {
  const { deviceId: device, name } = peer;
  const last = (): { last?: LastAnswer<unknown> | null } => (lastFor === undefined ? {} : { last: notShared(known?.update) ? null : lastFor() });
  if (!peer.online) return { device, name, state: 'missing', off: true, text: `${name} is offline`, ...last() };
  if (known === undefined || known.sign !== sign) return { device, name, state: 'asking', ...last() };
  if (known.update.error !== undefined) return { device, name, state: 'missing', off: false, text: known.update.error, ...last() };
  return { device, name, state: 'ok', value: known.update.value, late: known.round !== round, at: known.at };
}

const onlineOf = (peers: readonly PeerDevice[]): string => JSON.stringify(peers.filter((peer) => peer.online).map((peer) => peer.deviceId));

export function usePeerData(link: PeerData | undefined, extension: string, data: string, schema: z.ZodType, peers: readonly PeerDevice[], keyOf: (device: string) => string | undefined, keeps = false): ReadonlyArray<PeerAnswer<unknown>> {
  const [known, setKnown] = useState<Readonly<Record<string, Known>>>({});
  const names = useRef(new Map<string, string>());
  for (const peer of peers) names.current.set(peer.deviceId, peer.name);
  const online = onlineOf(useInSight() ? peers : []);
  const signs = JSON.stringify(peers.map((peer) => [peer.deviceId, keyOf(peer.deviceId) ?? null]));
  useEffect(() => {
    if (link === undefined) return;
    const stops = (JSON.parse(online) as string[]).map((device) => {
      const key = keyOf(device);
      return link.watch(device, extension, data, key, (update) => {
        const next: Known = { sign: key ?? '', round: 0, update: checkedUpdate(schema, update, names.current.get(device) ?? ''), at: Date.now() };
        if (keeps && next.update.error === undefined) keepLast(device, extension, `data ${data}`, { at: next.at, input: next.sign, value: next.update.value });
        if (keeps && notShared(next.update)) forgetLast(device, extension, `data ${data}`);
        setKnown((current) => ({ ...current, [device]: next }));
      });
    });
    return () => {
      for (const stop of stops) stop();
      setKnown((current) => Object.fromEntries(Object.entries(current).flatMap(([device, last]) => (last.update.error === undefined ? [[device, { ...last, round: null }]] : []))));
    };
  }, [link, extension, data, signs, online]);
  return useMemo(() => {
    const lastFor = (device: string) => (): LastAnswer<unknown> | null => {
      const last = lastOf(device, extension, `data ${data}`);
      return fittedLast(schema, last?.input === (keyOf(device) ?? '') ? last : null);
    };
    return peers.map((peer) => answerOf(peer, known[peer.deviceId], keyOf(peer.deviceId) ?? '', 0, keeps ? lastFor(peer.deviceId) : undefined));
  }, [peers, known, signs]);
}

export function usePeerHold(asking: boolean): boolean {
  const inSight = useInSight();
  const [over, setOver] = useState(false);
  useEffect(() => {
    if (!asking) {
      setOver(false);
      return;
    }
    if (!inSight) return;
    const timer = setTimeout(() => setOver(true), peerWaitMs);
    return () => clearTimeout(timer);
  }, [asking, inSight]);
  return asking && !over;
}

const keptAnswers = 40;

const kept = new Map<string, Known>();

const keptName = (device: string, extension: string, action: string, sign: string): string => JSON.stringify([device, extension, action, sign]);

export function usePeerCall(link: PeerData | undefined, extension: string, action: string, schema: z.ZodType, peers: readonly PeerDevice[], input: (device: string) => unknown, roundOf: (device: string) => number | null, lastCall?: LastCall): ReadonlyArray<PeerAnswer<unknown>> {
  const [known, setKnown] = useState<Readonly<Record<string, Known>>>({});
  const [again, setAgain] = useState(0);
  const inSight = useInSight();
  const asked = useRef(new Map<string, string>());
  const fails = useRef(new Map<string, number>());
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());
  const wants = peers.map((peer) => {
    const value = input(peer.deviceId);
    return { peer, value, sign: JSON.stringify(value), round: roundOf(peer.deviceId) };
  });
  const signs = JSON.stringify(wants.map((want) => [want.peer.deviceId, want.peer.name, want.peer.online, want.sign, want.round]));
  const lastName = `call ${action} ${lastCall?.as ?? ''}`;
  useEffect(() => {
    if (link === undefined || !inSight) return;
    for (const { peer, value, sign, round } of wants) {
      const device = peer.deviceId;
      const key = `${round} ${sign}`;
      if (!peer.online) {
        asked.current.delete(device);
        fails.current.delete(device);
        setKnown((current) => (current[device]?.update.error === undefined ? current : Object.fromEntries(Object.entries(current).filter(([id]) => id !== device))));
      }
      if (!peer.online || round === null || value === null || asked.current.get(device) === key) continue;
      asked.current.set(device, key);
      const name = keptName(device, extension, action, sign);
      link.call(device, extension, action, value).then(
        (output) => {
          if (asked.current.get(device) !== key) return;
          fails.current.delete(device);
          const next: Known = { sign, round, update: checkedUpdate(schema, { value: output }, peer.name), at: Date.now() };
          kept.delete(name);
          if (next.update.error === undefined) {
            kept.set(name, next);
            if (lastCall !== undefined) keepLast(device, extension, lastName, { at: next.at, input: value, value: next.update.value });
          }
          for (const old of kept.keys()) {
            if (kept.size <= keptAnswers) break;
            kept.delete(old);
          }
          setKnown((current) => ({ ...current, [device]: next }));
        },
        (error: unknown) => {
          if (asked.current.get(device) !== key) return;
          const count = fails.current.get(device) ?? 0;
          fails.current.set(device, count + 1);
          const next: Known = { sign, round, update: checkedUpdate(schema, { error: error instanceof Error ? error.message : String(error) }, peer.name), at: Date.now() };
          if (notShared(next.update)) {
            kept.delete(name);
            forgetLast(device, extension, lastName);
          }
          setKnown((current) => (count < 2 && !notShared(next.update) && current[device]?.sign === sign && current[device].update.error === undefined ? current : { ...current, [device]: next }));
          const timer = setTimeout(() => {
            timers.current.delete(timer);
            if (asked.current.get(device) !== key) return;
            asked.current.delete(device);
            setAgain((times) => times + 1);
          }, Math.min(longestRetryMs, firstRetryMs * 2 ** count));
          timers.current.add(timer);
        },
      );
    }
  }, [link, extension, action, signs, again, inSight]);
  useEffect(
    () => () => {
      asked.current.clear();
      for (const timer of timers.current) clearTimeout(timer);
    },
    [],
  );
  return useMemo(
    () =>
      wants.flatMap(({ peer, value, sign, round }) => {
        if (value === null) return [];
        const same = kept.get(keptName(peer.deviceId, extension, action, sign));
        const lastFor = (): LastAnswer<unknown> | null => {
          if (same !== undefined) return { value: same.update.value, at: same.at };
          const last = lastOf(peer.deviceId, extension, lastName);
          return last !== null && lastCall?.fits(last.input, value, last.at) === true ? fittedLast(schema, last) : null;
        };
        return [answerOf(peer, known[peer.deviceId]?.sign === sign ? known[peer.deviceId] : same, sign, round, lastCall === undefined ? undefined : lastFor)];
      }),
    [signs, known, extension, action],
  );
}

export function DeviceFilter({ value, all = false, onChange }: DeviceFilterProps) {
  const peers = usePeerPcs();
  const home = useHomePc();
  if (peers.length === 0) return null;
  const options = [
    ...(all ? [{ value: 'all', label: 'All PCs' }] : []),
    home === null ? { value: 'this', label: 'This PC' } : { value: 'this', label: home.name, icon: <HomeBadge />, pickedIcon: <HomeBadge /> },
    ...peers.map((peer) => ({ value: peer.deviceId, label: peer.name, icon: <DeviceBadge device={peer.deviceId} />, pickedIcon: <DeviceBadge device={peer.deviceId} /> })),
  ];
  return <Select label="PC" value={value} options={options} onChange={onChange} />;
}

const sentence = (text: string): string => (/[.!?…]$/.test(text) ? text : `${text}.`);

export function DeviceLines({ answers, missing, className = '' }: DeviceLinesProps) {
  const lines = new Map<string, string>();
  for (const answer of answers) {
    if (answer.state !== 'missing' || (lines.has(answer.device) && answer.last !== null)) continue;
    const { off, text, last } = answer;
    lines.set(answer.device, last != null ? `${sentence(text)} Its ${missing} are from ${stamp(last.at)}.` : off ? `${text}, so its ${missing} are missing.` : last === null ? `${sentence(text)} Its ${missing} are missing.` : text);
  }
  return (
    <>
      {[...lines].map(([device, text]) => (
        <p key={device} data-testid="device-line" className={`flex-none text-sm text-faint ${className}`}>
          {text}
        </p>
      ))}
    </>
  );
}
