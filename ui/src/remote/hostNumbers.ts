import type { ClientMessage, ServerMessage } from '@harness/protocol';
import type { DeviceSummary } from '@harness/protocol/devices';
import { hostGives, HostAsk, type HostAnswer } from '@harness/protocol/remote-frame';
import { createPeerData, type PeerData } from '../devices/peerData.ts';
import type { DevicesState } from '../devices/state.ts';
import type { ExtensionLink } from '../extensions.tsx';

export type HostNumbers = { pc: DeviceSummary | null; link: Pick<ExtensionLink, 'watch' | 'call'> };

export function givenPc({ view, remote }: Pick<DevicesState, 'view' | 'remote'>, device: string): DeviceSummary | null {
  if (view?.devices.find((item) => item.deviceId === device)?.shares.stats !== true || remote?.shares.stats === false) return null;
  const { deviceId, name, icon, color, kind } = view.self;
  return { deviceId, name, icon, color, kind };
}

export type Relay = { take(ask: HostAsk): void; stop(): void };

const refused = 'This window gives a remote Tab only the numbers of its PC.';

export function createRelay(link: HostNumbers['link'], post: (answer: HostAnswer) => void): Relay {
  const watches = new Map<number, () => void>();
  let over = false;
  const end = (watch: number): void => {
    watches.get(watch)?.();
    watches.delete(watch);
  };
  const answer = (call: number, result: { output?: unknown; error?: string }): void => {
    if (!over) post({ type: 'ext-result', call, output: result.output, ...(result.error === undefined ? {} : { error: result.error }) });
  };
  return {
    take(ask) {
      if (ask.type === 'ext-unwatch') return end(ask.watch);
      if (ask.type === 'ext-call') {
        if (!hostGives(ask)) return answer(ask.call, { error: refused });
        link.call(ask.extension, ask.action, ask.input).then(
          (output) => answer(ask.call, { output }),
          (error: unknown) => answer(ask.call, { error: error instanceof Error ? error.message : String(error) }),
        );
        return;
      }
      end(ask.watch);
      if (!hostGives(ask)) return post({ type: 'ext-data', watch: ask.watch, value: undefined, error: refused });
      watches.set(
        ask.watch,
        link.watch(ask.extension, ask.data, ask.sessionId, ({ value, error }) => post({ type: 'ext-data', watch: ask.watch, value, ...(error === undefined ? {} : { error }) }), true),
      );
    },
    stop() {
      over = true;
      for (const watch of [...watches.keys()]) end(watch);
    },
  };
}

export type HostSide = { onPc(listener: (pc: DeviceSummary | null) => void): void; onNumbers(listener: (answer: HostAnswer) => void): void; askNumbers(ask: HostAsk): void };

export function withHostPc(peers: PeerData, frame: HostSide | null, tell: (pc: DeviceSummary | null) => void): PeerData {
  if (frame === null) return peers;
  let pc: DeviceSummary | null = null;
  const ask = (message: ClientMessage): void => {
    const parsed = message.type === 'peer-send' ? HostAsk.safeParse(message.message) : null;
    if (parsed?.success === true) frame.askNumbers(parsed.data);
  };
  const host = createPeerData(ask, () => pc?.name ?? '');
  const dataOf = (device: string): PeerData => (device === pc?.deviceId ? host : peers);
  frame.onPc((next) => {
    pc = next;
    tell(next);
    if (next !== null) host.resync();
  });
  frame.onNumbers((message) => pc !== null && host.receive({ type: 'peer-message', device: pc.deviceId, message: message as ServerMessage }));
  return { ...peers, call: (device, ...rest) => dataOf(device).call(device, ...rest), watch: (device, ...rest) => dataOf(device).watch(device, ...rest) };
}
