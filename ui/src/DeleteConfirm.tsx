import { useState } from 'react';
import type { DeletePlan } from '@harness/protocol/sessions';
import { Dialog } from './Dialog.tsx';
import { BusyButton, Wait } from './Wait.tsx';

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

const rowsWaiting = 60;

const whole = (count: number): string => count.toLocaleString('en-US');

export function DeleteConfirm({ plan, count = 1, name = null, device = null, onConfirm, onClose }: { plan: DeletePlan | null; count?: number; name?: string | null; device?: string | null; onConfirm(): void; onClose(): void }) {
  const [sent, setSent] = useState(false);
  const on = device === null ? '' : ` on ${device}`;
  const bin = `the Recycle Bin${device === null ? '' : ` of ${device}`}`;
  const sessions = [...(plan?.sessions ?? [])].sort((a, b) => Number(b.refused !== null) - Number(a.refused !== null));
  const only = sessions.length === 1 ? sessions[0] : undefined;
  const called = only === undefined ? name : (only.name ?? name ?? only.sessionId.slice(0, 8));
  const one = plan === null ? count === 1 : only !== undefined;
  const counts = new Map<string, number>();
  for (const warning of sessions.flatMap((item) => item.warnings)) counts.set(warning, (counts.get(warning) ?? 0) + 1);
  const shared = [...counts].filter(([, count]) => count > 1);
  const some = plan?.count ?? count;
  const title = some === 0 ? `${one ? `“${called}”` : 'These Sessions'} cannot be deleted now` : one ? `Delete ${called === null ? 'this Session' : `“${called}”`}${on}?` : `Delete ${whole(some)} ${some === 1 ? 'Session' : 'Sessions'}${on}?`;
  const files = only === undefined || only.files.length === 1 ? 'Its file' : `Its ${only.files.length} files`;
  const single = only?.files.length === 1;
  return (
    <Dialog
      label="Delete"
      title={title}
      small={one}
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className="btn btn-secondary">
            Cancel
          </button>
          <BusyButton
            busy={sent}
            busyText="Moving…"
            disabled={plan === null || plan.count === 0}
            onClick={() => {
              setSent(true);
              onConfirm();
            }}
            className="btn btn-danger"
          >
            Delete
          </BusyButton>
        </>
      }
    >
      {plan === null ? (
        <>
          <div className={one ? '' : 'min-h-[2lh] flex-none'}>
            <Wait text="Reading the Session files…" />
          </div>
          {!one && (
            <ul aria-hidden="true" className="flex flex-col gap-1.5">
              {Array.from({ length: Math.min(count, rowsWaiting) }, (_, at) => (
                <li key={at} className="flex-none">
                  &nbsp;
                </li>
              ))}
            </ul>
          )}
        </>
      ) : only !== undefined ? (
        <div data-testid="delete-row" className="flex flex-col gap-2">
          {only.refused !== null ? (
            <p className="text-red">{only.refused}</p>
          ) : (
            <p className="text-muted">
              {files} ({formatSize(only.size)}) {single ? 'goes' : 'go'} to {bin}. You can restore {single ? 'it' : 'them'} from there.
            </p>
          )}
          {only.warnings.map((warning) => (
            <p key={warning} className="text-acc2">
              {warning}
            </p>
          ))}
        </div>
      ) : (
        <>
          {plan.count > 0 && (
            <p className="min-h-[2lh] flex-none text-muted">
              The files ({formatSize(plan.size)}) go to {bin}. You can restore them from there. You get the space back when you empty the bin.
            </p>
          )}
          {shared.map(([warning, count]) => (
            <p key={warning} className="flex-none text-acc2">
              {count} Sessions: {warning}
            </p>
          ))}
          <ul className="flex flex-col gap-1.5">
            {sessions.map((item) => (
              <li key={item.sessionId} data-testid="delete-row" className="flex flex-none flex-col gap-0.5">
                <span className="flex items-baseline justify-between gap-3">
                  <span className="min-w-0 truncate" title={item.name ?? undefined}>{item.name ?? item.sessionId.slice(0, 8)}</span>
                  <span className="flex-none pr-2 text-sm text-muted tabular-nums">{formatSize(item.size)}</span>
                </span>
                {item.refused !== null && <span className="text-red">Left out: {item.refused}</span>}
                {item.warnings.filter((warning) => (counts.get(warning) ?? 0) < 2).map((warning) => (
                  <span key={warning} className="text-acc2">
                    {warning}
                  </span>
                ))}
              </li>
            ))}
          </ul>
        </>
      )}
    </Dialog>
  );
}
