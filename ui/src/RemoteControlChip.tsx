import { useState } from 'react';
import { remoteControlText, type RemoteControlView } from '@harness/protocol/remote-control';
import { copyText } from './bridge.ts';
import { Icon } from './icons.tsx';
import { SessionMenu } from './SessionMenu.tsx';

const iconTone = { connected: 'text-acc2', connecting: 'text-faint animate-pulse', reconnecting: 'text-faint animate-pulse', failed: 'text-red' } as const;

export function RemoteControlChip({ view, planned = false, onConnect = () => {}, onDisconnect }: { view: RemoteControlView | undefined; planned?: boolean; onConnect?(): void; onDisconnect(): void }) {
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  if (view === undefined) return null;
  const url = view.url;
  const noLink = url === null ? { off: 'The link comes when the Session is connected' } : {};
  return (
    <>
      <button
        type="button"
        aria-label="Remote Control"
        aria-expanded={menu !== null}
        data-testid="remote-control-chip"
        data-state={view.state}
        title={planned ? 'Remote Control starts with this Session.' : remoteControlText(view)}
        onMouseDown={(event) => event.preventDefault()}
        onClick={(event) => setMenu({ x: event.clientX, y: event.clientY })}
        onContextMenu={(event) => {
          event.preventDefault();
          setMenu({ x: event.clientX, y: event.clientY });
        }}
        className={`hover-lift flex h-6 flex-none items-center gap-1 rounded-[2px] border px-1.5 font-mono text-[11px] text-muted ${view.state === 'connected' ? 'border-acc' : 'border-line2'}`}
      >
        <Icon name="phone" className={`size-3.5 flex-none ${iconTone[view.state]}`} />
        Remote
      </button>
      {menu !== null && (
        <SessionMenu
          label="Remote Control menu"
          at={menu}
          onClose={() => setMenu(null)}
          groups={
            planned
              ? [[{ id: 'off', label: 'Turn off', run: () => (onDisconnect(), null) }]]
              : [
                  [
                    { id: 'open', label: 'Open on claude.ai', ...noLink, run: () => (url !== null && window.open(url, '_blank'), null) },
                    { id: 'copy', label: 'Copy link', ...noLink, run: () => (url !== null && copyText(url), null) },
                  ],
                  [...(view.state === 'failed' ? [{ id: 'connect', label: 'Connect again', run: () => (onConnect(), null) }] : []), { id: 'disconnect', label: 'Disconnect', run: () => (onDisconnect(), null) }],
                ]
          }
        />
      )}
    </>
  );
}
