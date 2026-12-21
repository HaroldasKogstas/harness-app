import { useMemo, useState, type ComponentProps } from 'react';
import { Sidebar } from '../Sidebar.tsx';
import { SessionMenu } from '../SessionMenu.tsx';
import { parsePeerKey, peerKey, peerPart } from './sidebar.ts';
import type { Devices } from './state.ts';

type SidebarProps = Omit<ComponentProps<typeof Sidebar>, 'devices'>;

export function PeerSidebar({ devices, scope, ...props }: SidebarProps & { devices: Devices; scope: 'all' | 'this' }) {
  const peers = useMemo(() => peerPart(devices.state, scope), [devices.state, scope]);
  const states = useMemo(() => (peers.sessions.length === 0 ? props.states : { ...props.states, ...peers.states }), [props.states, peers]);
  const merged = { sessions: peers.sessions.length === 0 ? props.sessions : [...props.sessions, ...peers.sessions], states, devices: peers.devices };
  const [menu, setMenu] = useState<{ device: string; sessionId: string; at: { x: number; y: number } } | null>(null);
  const open = (device: string, sessionId: string): void => devices.send({ type: 'open-remote', device, view: 'session', session: sessionId });
  const newSession = (device: string, folder: string | undefined): void => devices.send({ type: 'open-remote', device, view: 'page', page: 'new-session', ...(folder === undefined || folder === '' ? {} : { folder }) });
  const local =
    <T extends unknown[]>(run: (id: string, ...rest: T) => void) =>
    (id: string, ...rest: T): void => {
      if (parsePeerKey(id) === null) run(id, ...rest);
    };
  const shown = menu === null ? null : merged.devices?.others.find((device) => device.id === menu.device);
  return (
    <>
      <Sidebar
        {...props}
        sessions={merged.sessions}
        states={merged.states}
        {...(merged.devices === undefined ? {} : { devices: merged.devices })}
        onOpen={(id, newTab) => {
          const peer = parsePeerKey(id);
          if (peer === null) props.onOpen(id, newTab);
          else open(peer.device, peer.sessionId);
        }}
        onMenu={(id, at) => {
          const peer = parsePeerKey(id);
          if (peer === null) props.onMenu(id, at);
          else setMenu({ ...peer, at });
        }}
        {...(props.onMarkRead === undefined ? {} : { onMarkRead: local(props.onMarkRead) })}
        {...(props.onEdit === undefined ? {} : { onEdit: local(props.onEdit) })}
        {...(props.onRename === undefined ? {} : { onRename: local(props.onRename) })}
        {...(props.onMoveDrop === undefined ? {} : { onMoveDrop: local(props.onMoveDrop) })}
        onNewSessionOn={newSession}
      />
      {menu !== null && shown != null && (
        <SessionMenu
          label="Remote Session menu"
          at={menu.at}
          onClose={() => setMenu(null)}
          groups={[
            [
              {
                id: 'open',
                label: `Open from ${shown.name}`,
                ...(shown.online ? {} : { off: `${shown.name} is offline` }),
                run: () => {
                  open(menu.device, menu.sessionId);
                  return null;
                },
              },
              {
                id: 'new-session',
                label: `New Session on ${shown.name}`,
                ...(shown.online ? {} : { off: `${shown.name} is offline` }),
                run: () => {
                  newSession(menu.device, merged.sessions.find((session) => session.sessionId === peerKey(menu.device, menu.sessionId))?.project?.path);
                  return null;
                },
              },
              {
                id: 'device',
                label: `Open the whole Harness of ${shown.name}`,
                ...(shown.online ? {} : { off: `${shown.name} is offline` }),
                run: () => {
                  devices.send({ type: 'open-remote', device: menu.device, view: 'window' });
                  return null;
                },
              },
            ],
          ]}
        />
      )}
    </>
  );
}
