import { useState } from 'react';
import type { DeletePlan } from '@harness/protocol/sessions';
import { useDismiss } from './SessionMenu.tsx';
import { BusyButton, Wait } from './Wait.tsx';

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function DeleteConfirm({ plan, device = null, onConfirm, onClose }: { plan: DeletePlan | null; device?: string | null; onConfirm(): void; onClose(): void }) {
  const { ref } = useDismiss(onClose, { modal: true });
  const [sent, setSent] = useState(false);
  const bin = device === null ? '' : ` of ${device}`;
  const counts = new Map<string, number>();
  for (const warning of plan?.sessions.flatMap((item) => item.warnings) ?? []) counts.set(warning, (counts.get(warning) ?? 0) + 1);
  const shared = [...counts].filter(([, count]) => count > 1);
  return (
    <div className="no-drag fixed inset-0 z-50 grid place-items-center bg-field">
      <div ref={ref} role="dialog" aria-modal="true" aria-label="Delete" className="pane flex max-h-[80vh] w-[600px] max-w-[90vw] flex-col gap-3 p-4 text-[13px]">
        {plan === null ? (
          <Wait text="Reading the Session files…" />
        ) : (
          <>
            <h2 className="flex-none text-[14px] font-semibold">
              {plan.count === 0 ? `${plan.sessions.length === 1 ? 'This Session' : 'These Sessions'} cannot go to the Recycle Bin${bin} now` : `Move ${plan.count} ${plan.count === 1 ? 'Session' : 'Sessions'} (${formatSize(plan.size)}) to the Recycle Bin${bin}?`}
            </h2>
            <ul className="flex min-h-0 flex-col gap-2 overflow-y-auto">
              {plan.sessions.map((item) => (
                <li key={item.sessionId} data-testid="delete-row" className="flex flex-none flex-col gap-0.5">
                  <span className="flex justify-between gap-3">
                    <span className="min-w-0 truncate" title={item.name ?? undefined}>{item.name ?? item.sessionId.slice(0, 8)}</span>
                    <span className="flex-none pr-2 font-mono text-[11px] text-muted">
                      {item.files.length} {item.files.length === 1 ? 'file' : 'files'}, {formatSize(item.size)}
                    </span>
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
            {shared.map(([warning, count]) => (
              <p key={warning} className="flex-none text-acc2">
                {count} Sessions: {warning}
              </p>
            ))}
            {plan.count > 0 && <p className="flex-none text-muted">The files go to the Recycle Bin{bin}, so you can restore them. The space frees when the bin empties.</p>}
          </>
        )}
        <div className="flex flex-none justify-end gap-2">
          <button type="button" onClick={onClose} className="btn btn-secondary">
            Cancel
          </button>
          <BusyButton
            busy={sent}
            busyText="Moving to the Recycle Bin…"
            disabled={plan === null || plan.count === 0}
            onClick={() => {
              setSent(true);
              onConfirm();
            }}
            className="btn btn-primary"
          >
            Delete
          </BusyButton>
        </div>
      </div>
    </div>
  );
}
