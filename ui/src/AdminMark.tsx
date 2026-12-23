import { useState } from 'react';
import { adminText, type AdminView } from '@harness/protocol/sessions';
import { stamp } from '@harness/protocol/when';
import { Icon } from './icons.tsx';
import { play } from './impulse.ts';

const faces = {
  off: { line: 'border-line2 text-faint hover:text-muted', icon: '', lead: '' },
  asking: { line: 'border-line2', icon: 'text-acc2 opacity-60', lead: 'Windows asks' },
  on: { line: 'border-acc', icon: 'text-acc2', lead: '' },
  ended: { line: 'border-red', icon: 'text-red', lead: 'ended' },
} as const;

export function AdminButton({ view, planned = false, onToggle }: { view: AdminView | undefined; planned?: boolean; onToggle(on: boolean): void }) {
  const state = view?.state ?? 'off';
  const face = faces[state];
  return (
    <button
      type="button"
      aria-label="Admin mode"
      aria-pressed={state === 'on'}
      data-testid="admin-toggle"
      data-state={state}
      data-on={state === 'on' || undefined}
      title={adminText(view, planned)}
      onMouseDown={(event) => event.preventDefault()}
      onClick={(event) => {
        play(event.currentTarget);
        onToggle(state === 'off' || state === 'ended');
      }}
      className={`warm-toggle hover-lift flex h-6 flex-none items-center rounded-[2px] border px-1.5 @max-[28rem]/prompt:hidden ${face.line}`}
    >
      <Icon name="shield" className={`size-3.5 flex-none ${face.icon}`} />
      {face.lead !== '' && <span className="flex-none pl-1.5 text-[11px] whitespace-pre text-muted @max-[48rem]/prompt:hidden">{face.lead}</span>}
    </button>
  );
}

const stateNames = { asking: 'Windows asks now', on: 'on', ended: 'helper ended' } as const;

export function AdminSessions({ views, nameOf, onOpen, onOff }: { views: Readonly<Record<string, AdminView>>; nameOf(sessionId: string): string; onOpen(sessionId: string): void; onOff(sessionId: string | null): void }) {
  const rows = Object.entries(views).sort(([, a], [, b]) => b.since - a.since);
  if (rows.length === 0) return <span className="text-muted">No Session has Admin mode on.</span>;
  return (
    <div className="flex min-w-0 flex-col items-start gap-1.5">
      {rows.map(([sessionId, view]) => (
        <div key={sessionId} role="group" aria-label={nameOf(sessionId)} className="flex max-w-full items-center gap-2.5">
          <Icon name="shield" className={`size-3.5 flex-none ${faces[view.state].icon}`} />
          <button type="button" className="min-w-0 truncate text-left hover:underline" title={sessionId.startsWith('tab:') ? 'Open the New Session form' : 'Open the Session'} onClick={() => onOpen(sessionId)}>
            {nameOf(sessionId)}
          </button>
          <span className="flex-none text-muted">{`${stateNames[view.state]} · since ${stamp(view.since)}`}</span>
          <button type="button" className="btn btn-secondary flex-none" onClick={() => onOff(sessionId)}>
            Turn off
          </button>
        </div>
      ))}
      {rows.length > 1 && (
        <button type="button" className="btn btn-secondary" onClick={() => onOff(null)}>
          Turn off for all
        </button>
      )}
    </div>
  );
}

export function AdminLog({ onOpen }: { onOpen(): Promise<string | null> }) {
  const [problem, setProblem] = useState<string | null>(null);
  return (
    <>
      <button type="button" className="btn btn-secondary" onClick={() => void onOpen().then(setProblem)}>
        Open the log
      </button>
      {problem !== null && <span className="text-muted">{problem}</span>}
    </>
  );
}
