import { useState, type ReactNode } from 'react';
import { stamp, type GitOperationView } from '@harness/extension-api';
import { closeActivity, nameOf, removeLock, repoOf, resultText, serverOnly, spanText, useActivity, useNow } from '../Activity.tsx';
import { failureHint } from '../dialog/texts.ts';
import type { GitUi } from '../Page.tsx';
import { Empty, Glyph } from './parts.tsx';

const shownOutput = 20_000;

function OperationItem({ api, operation, now, open, onToggle }: { api: GitUi; operation: GitOperationView; now: number; open: boolean; onToggle(): void }) {
  const live = operation.endedAt === null;
  const failed = operation.state === 'failed' || operation.state === 'unknown';
  const hint = operation.state === 'failed' ? failureHint(operation) : '';
  return (
    <div data-testid="phone-operation" className="border-b border-line">
      <button type="button" aria-expanded={open} onClick={onToggle} className="flex min-h-14 w-full items-center gap-3 px-3 py-1.5 text-left active:bg-hover">
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-md text-text">{operation.title}</span>
          <span className="truncate text-sm text-faint">{[nameOf(operation.folder), stamp(operation.startedAt), spanText((operation.endedAt ?? now) - operation.startedAt)].join(' · ')}</span>
        </span>
        {live && <api.Spinner />}
        <span className={`max-w-[45%] flex-none truncate text-sm ${failed ? 'text-red' : operation.state === 'done' ? 'text-green' : 'text-muted'}`}>{resultText(operation)}</span>
        <Glyph name={open ? 'up' : 'down'} className="size-4 text-faint" />
      </button>
      {open && (
        <div className="flex flex-col gap-2.5 px-3 pb-3">
          {hint !== '' && <p className="text-md text-text">{hint}</p>}
          {operation.state === 'running' && !operation.survives && <p className="text-sm text-faint">{serverOnly}</p>}
          <pre className="overflow-x-hidden rounded-[3px] border border-line bg-well px-3 py-2 font-mono text-xs [overflow-wrap:anywhere] whitespace-pre-wrap text-muted select-text">
            {operation.command}
            {operation.output.trim() !== '' && <span className="mt-2 block border-t border-line pt-2 text-text">{operation.output.slice(-shownOutput)}</span>}
          </pre>
          <div className="flex gap-2 empty:hidden">
            {live && (
              <api.BusyButton className="btn btn-secondary flex-1" busyText="Canceling…" onClick={() => api.call('cancelOperation', { id: operation.id })}>
                Cancel
              </api.BusyButton>
            )}
            {operation.state === 'failed' && operation.failure === 'locked' && (
              <button type="button" className="btn btn-secondary flex-1" onClick={() => removeLock(api, repoOf(operation.folder))}>
                Remove the lock
              </button>
            )}
            {operation.output.trim() !== '' && (
              <api.CopyButton text={operation.output} className="btn btn-secondary flex-1">
                Copy the output
              </api.CopyButton>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function Operations({ api }: { api: GitUi }) {
  const { focus } = useActivity();
  const all = api.useData('operations') ?? [];
  const now = useNow(all.some((operation) => operation.endedAt === null));
  const [toggled, setToggled] = useState<ReadonlySet<string>>(new Set(focus === null ? [] : [focus]));
  const [automaticOpen, setAutomaticOpen] = useState(all.some((operation) => operation.automatic && operation.id === focus));
  const newest = [...all].sort((a, b) => b.startedAt - a.startedAt);
  const rowsOf = (automatic: boolean): ReactNode[] =>
    newest
      .filter((operation) => operation.automatic === automatic)
      .map((operation) => (
        <OperationItem
          key={operation.id}
          api={api}
          operation={operation}
          now={now}
          open={toggled.has(operation.id)}
          onToggle={() => setToggled((current) => (current.has(operation.id) ? new Set([...current].filter((id) => id !== operation.id)) : new Set([...current, operation.id])))}
        />
      ));
  const own = rowsOf(false);
  const automatic = rowsOf(true);
  return (
    <>
      {own.length === 0 ? <Empty>No operations yet.</Empty> : own}
      {automatic.length > 0 && (
        <>
          <button type="button" aria-expanded={automaticOpen} onClick={() => setAutomaticOpen(!automaticOpen)} className="flex min-h-12 w-full items-center gap-2 px-3 text-left text-md text-muted active:bg-hover">
            <span className="min-w-0 flex-1">{`Automatic fetches (${automatic.length})`}</span>
            <Glyph name={automaticOpen ? 'up' : 'down'} className="size-4 text-faint" />
          </button>
          {automaticOpen && automatic}
        </>
      )}
    </>
  );
}

export function ActivitySheet({ api }: { api: GitUi }) {
  const { open, focus } = useActivity();
  if (!open) return null;
  return (
    <api.Sheet key={focus ?? ''} full label="Activity log" onClose={closeActivity}>
      <Operations api={api} />
    </api.Sheet>
  );
}
