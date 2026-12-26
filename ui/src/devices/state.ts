import { useCallback, useMemo, useRef, useState } from 'react';
import type { PeerDevice } from '@harness/extension-api';
import type { ServerMessage } from '@harness/protocol';
import type { SessionState } from '@harness/protocol/sessions';
import type { DeviceClientMessage, DevicesView, DeviceServerMessage, RemoteWindowView } from '@harness/protocol/devices';

export const devicesPage = 'devices';

const answerMs = 20_000;

export type PeerSessions = Extract<DeviceServerMessage, { type: 'peer-sessions' }>;

export type DevicesState = { view: DevicesView | null; peers: Readonly<Record<string, PeerSessions>>; remote: RemoteWindowView | null };

export function panelPeers({ view, peers, remote }: DevicesState): readonly PeerDevice[] {
  if (view === null || view.link.state !== 'on' || (remote !== null && remote.via !== null)) return [];
  return view.devices.flatMap(({ deviceId, name, online, state, kind }) => (state === 'trusted' && kind === 'pc' && (remote === null || (deviceId !== remote.viewer && peers[deviceId] !== undefined)) ? [{ deviceId, name, online }] : []));
}

export const seenPcs = (state: DevicesState): readonly PeerDevice[] => (state.remote !== null && state.remote.phone !== true ? [] : panelPeers(state));

export const awayFrom = (state: DevicesState): string | null => state.remote?.device.name ?? null;

export function linkStateOf(state: DevicesState, device: string, session: string | undefined): { online: boolean; state: SessionState | undefined } {
  const peer = state.peers[device];
  const online = peer?.online ?? state.view?.devices.find((item) => item.deviceId === device)?.online ?? false;
  return { online, state: online && session !== undefined ? peer?.states[session] : undefined };
}

export type DeviceSend = (message: DeviceClientMessage) => void;

export type DeviceRequest = (make: (id: number) => DeviceClientMessage) => Promise<void>;

export type Devices = { state: DevicesState; receive(message: ServerMessage): void; send: DeviceSend; request: DeviceRequest };

export function useDevices(post: DeviceSend): Devices {
  const [state, setState] = useState<DevicesState>({ view: null, peers: {}, remote: null });
  const waits = useRef(new Map<number, (error: string | null) => void>());
  const count = useRef(0);
  const sender = useRef(post);
  sender.current = post;
  const send = useCallback<DeviceSend>((message) => sender.current(message), []);
  const receive = useCallback((message: ServerMessage) => {
    if (message.type === 'snapshot') {
      const remote = message.remote ?? null;
      setState((current) => (current.remote === remote ? current : { ...current, remote }));
    } else if (message.type === 'devices') {
      const { type: _type, ...view } = message;
      setState((current) => ({ ...current, view }));
    } else if (message.type === 'peer-sessions') setState((current) => ({ ...current, peers: { ...current.peers, [message.device]: message } }));
    else if (message.type === 'peer-states')
      setState((current) => {
        const known = current.peers[message.device];
        if (known === undefined) return current;
        const rows = new Map((message.rows ?? []).map((session) => [session.sessionId, session]));
        const sessions =
          Object.keys(message.activity).length === 0 && rows.size === 0
            ? known.sessions
            : known.sessions.map((session) => {
                const row = rows.get(session.sessionId) ?? session;
                const at = message.activity[session.sessionId];
                return at === undefined ? row : { ...row, lastActivity: at };
              });
        return { ...current, peers: { ...current.peers, [message.device]: { ...known, online: message.online, sessions, states: message.online ? { ...known.states, ...message.states } : {} } } };
      });
    else if (message.type === 'device-result') {
      waits.current.get(message.id)?.(message.error);
      waits.current.delete(message.id);
    }
  }, []);
  const request = useCallback<DeviceRequest>(
    (make) =>
      new Promise((resolve, reject) => {
        const id = ++count.current;
        const timer = setTimeout(() => {
          waits.current.delete(id);
          reject(new Error('The engine server gave no answer. Try again.'));
        }, answerMs);
        waits.current.set(id, (error) => {
          clearTimeout(timer);
          if (error === null) resolve();
          else reject(new Error(error));
        });
        sender.current(make(id));
      }),
    [],
  );
  return useMemo(() => ({ state, receive, send, request }), [state, receive, send, request]);
}
