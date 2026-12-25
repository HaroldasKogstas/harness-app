import { useState } from 'react';
import { adminLine, adminPlanLine, adminText, type AdminView } from '@harness/protocol/sessions';
import { Icon } from './icons.tsx';
import { play } from './impulse.ts';
import { OptionMark, OptionRow, SizeText, toggleClass, ToggleSize, useRowLook } from './rowLook.tsx';

const faces = {
  off: { line: 'border-line2 text-faint hover:text-muted', icon: '', lead: '' },
  planned: { line: 'border-acc', icon: 'text-acc2', lead: '' },
  asking: { line: 'border-line2', icon: 'text-acc2 opacity-60', lead: 'Windows asks' },
  on: { line: 'border-acc', icon: 'text-acc2', lead: '' },
  ended: { line: 'border-red', icon: 'text-red', lead: 'ended' },
} as const;

const details = {
  off: 'Commands with administrator rights. Windows asks you one time',
  planned: 'It starts with this Session',
  asking: 'Answer the question of Windows with Yes',
  on: 'The agent can run commands with administrator rights',
  ended: 'Its helper ended. Turn it on again',
} as const;

export function AdminButton({ view, planned = false, place = null, onToggle }: { view: AdminView | undefined; planned?: boolean; place?: string | null; onToggle(on: boolean): void }) {
  const look = useRowLook();
  const state = view?.state ?? 'off';
  const face = faces[state];
  const on = state === 'on' || state === 'planned';
  const toggle = (): void => onToggle(state === 'off' || state === 'ended');
  const leadClass = 'flex-none pl-1.5 text-xs whitespace-pre text-muted @max-[48rem]/prompt:hidden';
  if (look.kind === 'mark') return state === 'off' ? null : <OptionMark icon="shield" className={face.icon} />;
  if (look.kind === 'size') return <ToggleSize icon="shield">{face.lead !== '' && <SizeText text={face.lead} className={leadClass} />}</ToggleSize>;
  if (look.kind === 'row') return look.page !== null ? null : <OptionRow icon="shield" tone={state === 'off' ? undefined : face.icon} label="Admin mode" detail={details[state]} on={on || state === 'asking'} title={adminText(view, planned, place)} testId="admin-option" onSelect={toggle} />;
  return (
    <button
      type="button"
      aria-label="Admin mode"
      aria-pressed={on}
      data-testid="admin-toggle"
      data-state={state}
      data-on={on || undefined}
      title={adminText(view, planned, place)}
      onMouseDown={(event) => event.preventDefault()}
      onClick={(event) => {
        play(event.currentTarget);
        toggle();
      }}
      className={`warm-toggle ${toggleClass} ${face.line}`}
    >
      <Icon name="shield" className={`size-3.5 flex-none ${face.icon}`} />
      {face.lead !== '' && <span className={leadClass}>{face.lead}</span>}
    </button>
  );
}

export function AdminLine({ view, place, ready = false, onOff }: { view: AdminView | undefined; place: string | null; ready?: boolean; onOff(): void }) {
  if (place === null || view === undefined || !(view.state === 'asking' || (view.state === 'planned' && !ready))) return null;
  const asks = view.state === 'asking';
  return (
    <div data-testid="admin-line" role="status" className="flex min-h-6 min-w-0 items-center gap-1.5 text-sm text-muted">
      <Icon name="shield" className="size-3.5 flex-none text-acc2" />
      <p className="min-w-0 flex-1">{asks ? adminLine(place) : adminPlanLine(place)}</p>
      <button type="button" className="btn btn-secondary h-6 flex-none px-2 text-sm" onClick={onOff}>
        {asks ? 'Stop' : 'Turn off'}
      </button>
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
