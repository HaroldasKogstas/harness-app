import { useEffect, useMemo, useRef, useState } from 'react';
import type { DeviceFilterProps, DeviceLinesProps, PeerAnswer, PeerDevice, z } from '@harness/extension-api';
import { Select } from '../controls.tsx';
import { DeviceBadge, HomeBadge, useHomePc, usePeerPcs } from './DeviceMark.tsx';
import type { PeerData, PeerUpdate } from './peerData.ts';
import { useInSight } from '../shown.tsx';

type Known = { sign: string; round: number | null; update: PeerUpdate };

const firstRetryMs = 2000;

const longestRetryMs = 60_000;

const olderText = (name: string): string => `${name} runs an older Harness. Update it there.`;

export function checkedUpdate(schema: z.ZodType, update: PeerUpdate, name: string): PeerUpdate {
  if (update.error !== undefined) return / has no (?:data|action) /.test(` ${update.error}`) ? { error: olderText(name) } : update;
  const parsed = schema.safeParse(update.value);
  return parsed.success ? { value: parsed.data } : { error: olderText(name) };
}

function answerOf(peer: PeerDevice, known: Known | undefined, sign: string, round: number | null): PeerAnswer<unknown> {
  const { deviceId: device, name } = peer;
  if (!peer.online) return { device, name, state: 'missing', off: true, text: `${name} is offline` };
  if (known === undefined || known.sign !== sign) return { device, name, state: 'asking' };
  if (known.update.error !== undefined) return { device, name, state: 'missing', off: false, text: known.update.error };
  return { device, name, state: 'ok', value: known.update.value, late: known.round !== round };
}

const onlineOf = (peers: readonly PeerDevice[]): string => JSON.stringify(peers.filter((peer) => peer.online).map((peer) => peer.deviceId));

export function usePeerData(link: PeerData | undefined, extension: string, data: string, schema: z.ZodType, peers: readonly PeerDevice[], keyOf: (device: string) => string | undefined): ReadonlyArray<PeerAnswer<unknown>> {
  const [known, setKnown] = useState<Readonly<Record<string, Known>>>({});
  const names = useRef(new Map<string, string>());
  for (const peer of peers) names.current.set(peer.deviceId, peer.name);
  const online = onlineOf(useInSight() ? peers : []);
  const signs = JSON.stringify(peers.map((peer) => [peer.deviceId, keyOf(peer.deviceId) ?? null]));
  useEffect(() => {
    if (link === undefined) return;
    const stops = (JSON.parse(online) as string[]).map((device) => {
      const key = keyOf(device);
      return link.watch(device, extension, data, key, (update) => setKnown((current) => ({ ...current, [device]: { sign: key ?? '', round: 0, update: checkedUpdate(schema, update, names.current.get(device) ?? '') } })));
    });
    return () => {
      for (const stop of stops) stop();
    };
  }, [link, extension, data, signs, online]);
  return useMemo(() => peers.map((peer) => answerOf(peer, known[peer.deviceId], keyOf(peer.deviceId) ?? '', 0)), [peers, known, signs]);
}

const keptAnswers = 40;

const kept = new Map<string, Known>();

const keptName = (device: string, extension: string, action: string, sign: string): string => JSON.stringify([device, extension, action, sign]);

export function usePeerCall(link: PeerData | undefined, extension: string, action: string, schema: z.ZodType, peers: readonly PeerDevice[], input: (device: string) => unknown, roundOf: (device: string) => number | null): ReadonlyArray<PeerAnswer<unknown>> {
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
  useEffect(() => {
    if (link === undefined || !inSight) return;
    for (const { peer, value, sign, round } of wants) {
      const device = peer.deviceId;
      const key = `${round} ${sign}`;
      if (!peer.online) asked.current.delete(device);
      if (!peer.online || round === null || value === null || asked.current.get(device) === key) continue;
      asked.current.set(device, key);
      const name = keptName(device, extension, action, sign);
      link.call(device, extension, action, value).then(
        (output) => {
          if (asked.current.get(device) !== key) return;
          fails.current.delete(device);
          const next: Known = { sign, round, update: checkedUpdate(schema, { value: output }, peer.name) };
          kept.delete(name);
          if (next.update.error === undefined) kept.set(name, next);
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
          setKnown((current) => (count === 0 && current[device]?.sign === sign && current[device].update.error === undefined ? current : { ...current, [device]: { sign, round, update: { error: error instanceof Error ? error.message : String(error) } } }));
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
    () => wants.flatMap(({ peer, value, sign, round }) => (value === null ? [] : [answerOf(peer, known[peer.deviceId]?.sign === sign ? known[peer.deviceId] : kept.get(keptName(peer.deviceId, extension, action, sign)), sign, round)])),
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

export function DeviceLines({ answers, missing, className = '' }: DeviceLinesProps) {
  const lines = new Map<string, string>();
  for (const answer of answers) if (answer.state === 'missing' && !lines.has(answer.device)) lines.set(answer.device, answer.off ? `${answer.text}, so its ${missing} are missing.` : answer.text);
  return (
    <>
      {[...lines].map(([device, text]) => (
        <p key={device} data-testid="device-line" className={`flex-none text-faint ${className}`}>
          {text}
        </p>
      ))}
    </>
  );
}
