import { useState } from 'react';
import { cacheMs, type WarmCandidate } from '@harness/protocol/keep-warm';
import type { ListedSession } from '@harness/protocol/sessions';
import { usePhone } from './compact/mode.ts';
import { Checkbox } from './controls.tsx';
import { Dialog } from './Dialog.tsx';
import { tokens } from './PromptRow.tsx';
import { SessionMenu } from './SessionMenu.tsx';
import { projectName, rowName } from './sidebarView.ts';
import { Wait } from './Wait.tsx';

export type WarmAsk = { kind: 'menu'; at: { x: number; y: number } } | { kind: 'dialog' };

const many = (size: number): string => (size >= 1_000_000 ? `${(size / 1_000_000).toFixed(1)}M` : tokens(size));

export function KeepWarmMenu({ at, list, warmCount, onDialog, onAllOff, onSettings, onClose }: { at: { x: number; y: number }; list: readonly WarmCandidate[] | null; warmCount: number; onDialog(): void; onAllOff(): void; onSettings(): void; onClose(): void }) {
  const none = list !== null && list.length === 0;
  return (
    <SessionMenu
      label="Keep warm menu"
      at={at}
      onClose={onClose}
      groups={[
        [
          { id: 'keep-all', label: none ? 'No other Session has a live cache' : 'Keep all warm Sessions warm…', ...(list === null ? { off: 'Reading the cache clocks…' } : none ? { off: 'No other Session has a live cache' } : {}), run: () => (onDialog(), null) },
          { id: 'all-off', label: `Turn Keep warm off for all (${warmCount})`, ...(warmCount === 0 ? { off: 'Keep warm is off for each Session' } : {}), run: () => (onAllOff(), null) },
        ],
        [{ id: 'settings', label: 'Keep warm settings', run: () => (onSettings(), null) }],
      ]}
    />
  );
}

export function KeepWarmDialog({ list, sessions, hours, minutes, onKeep, onClose }: { list: readonly WarmCandidate[] | null; sessions: ReadonlyMap<string, ListedSession>; hours: number; minutes: number; onKeep(sessionIds: string[]): void; onClose(): void }) {
  const [left, setLeft] = useState<ReadonlySet<string>>(new Set());
  const phone = usePhone();
  const now = Date.now();
  const picked = (list ?? []).filter((item) => !left.has(item.sessionId));
  const sum = picked.reduce((total, item) => total + item.size, 0);
  return (
    <Dialog
      title={`Keep ${picked.length} ${picked.length === 1 ? 'Session' : 'Sessions'} warm?`}
      label="Keep Sessions warm"
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className="btn btn-secondary">
            Cancel
          </button>
          <button
            type="button"
            disabled={picked.length === 0}
            onClick={() => {
              onKeep(picked.map((item) => item.sessionId));
              onClose();
            }}
            className="btn btn-primary"
          >
            Keep {picked.length} warm
          </button>
        </>
      }
    >
      {list === null ? (
        <Wait text="Reading the cache clocks…" />
      ) : list.length === 0 ? (
        <p className="text-muted">No other Session has a live cache.</p>
      ) : (
        <>
          <ul className="flex flex-col gap-1">
            {list.map((item) => {
              const session = sessions.get(item.sessionId);
              const name = session === undefined ? item.sessionId.slice(0, 8) : rowName(session);
              const minutesLeft = Math.max(0, Math.floor((item.cacheAt + cacheMs - now) / 60_000));
              return (
                <li key={item.sessionId} data-testid="keep-warm-row">
                  <Checkbox label={name} checked={!left.has(item.sessionId)} onChange={(on) => setLeft((current) => (on ? new Set([...current].filter((id) => id !== item.sessionId)) : new Set([...current, item.sessionId])))} className="flex w-full items-center gap-2 rounded-[3px] px-1 py-1 hover:bg-hover">
                    {phone ? (
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="truncate">{name}</span>
                        <span className="truncate text-sm text-faint">{[...(session === undefined ? [] : [projectName(session)]), `${many(item.size)} tokens`, `${minutesLeft} min left`].join(' · ')}</span>
                      </span>
                    ) : (
                      <>
                        <span className="w-40 flex-none truncate font-mono text-xs text-faint">{session === undefined ? '' : projectName(session)}</span>
                        <span className="min-w-0 flex-1 truncate">{name}</span>
                        <span className="flex-none font-mono text-xs text-muted">{many(item.size)} tokens</span>
                        <span className="w-24 flex-none text-right font-mono text-xs text-muted">{minutesLeft} min left</span>
                      </>
                    )}
                  </Checkbox>
                </li>
              );
            })}
          </ul>
          <p className="text-muted">
            Keep warm sends a ping to each Session each {minutes} minutes for {hours} {hours === 1 ? 'hour' : 'hours'}. Each ping reads the context of a Session from the cache: about {many(sum)} tokens for each round of pings.
          </p>
        </>
      )}
    </Dialog>
  );
}
