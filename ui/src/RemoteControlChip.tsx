import { useState } from 'react';
import { remoteControlText, type RemoteControlView } from '@harness/protocol/remote-control';
import { copyText } from './bridge.ts';
import { Icon } from './icons.tsx';
import { OptionMark, OptionRow, SizeText, toggleClass, ToggleSize, useRowLook } from './rowLook.tsx';
import { SessionMenu } from './SessionMenu.tsx';

const iconTone = { connected: 'text-acc2', connecting: 'text-faint animate-pulse', reconnecting: 'text-faint animate-pulse', failed: 'text-red' } as const;

const stateWords = { connected: 'Connected', connecting: 'Connects…', reconnecting: 'Connects again…', failed: 'Lost the connection' } as const;

export function RemoteControlChip({ view, planned = false, onConnect = () => {}, onDisconnect }: { view: RemoteControlView | undefined; planned?: boolean; onConnect?(): void; onDisconnect(): void }) {
  const look = useRowLook();
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  if (view === undefined) return null;
  if (look.kind === 'mark') return <OptionMark icon="phone" className={iconTone[view.state]} />;
  if (look.kind === 'size') return <ToggleSize icon="phone"><SizeText text="Remote" className="pl-1 font-mono text-xs" /></ToggleSize>;
  const url = view.url;
  const noLink = url === null ? { off: 'The link comes when the Session is connected' } : {};
  if (look.kind === 'row') {
    if (look.page !== null && look.page !== 'remote') return null;
    const run = (action: () => void) => (): void => {
      action();
      look.go(null);
    };
    const actions = (
      <>
        {!planned && url !== null && <OptionRow icon="external" label="Open on claude.ai" onSelect={run(() => window.open(url, '_blank'))} />}
        {!planned && url !== null && <OptionRow icon="copy" label="Copy link" onSelect={run(() => copyText(url))} />}
        {!planned && view.state === 'failed' && <OptionRow icon="plug" label="Connect again" onSelect={run(onConnect)} />}
        <OptionRow icon="x" label={planned ? 'Turn off' : 'Disconnect'} onSelect={run(onDisconnect)} />
      </>
    );
    if (look.page === 'remote') return actions;
    return (
      <OptionRow icon="phone" tone={iconTone[view.state]} label="Remote Control" detail={planned ? 'Starts with this Session' : stateWords[view.state]} title={planned ? undefined : remoteControlText(view)} opens testId="remote-control-option" onSelect={() => look.go('remote')}>
        {actions}
      </OptionRow>
    );
  }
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
        className={`${toggleClass} text-muted ${view.state === 'connected' ? 'border-acc' : 'border-line2'}`}
      >
        <Icon name="phone" className={`size-3.5 flex-none ${iconTone[view.state]}`} />
        <span className="pl-1 font-mono text-xs">Remote</span>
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
