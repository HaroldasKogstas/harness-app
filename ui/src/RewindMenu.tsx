import { useEffect, useState } from 'react';
import type { RewindRestore, RewindTarget } from '@harness/protocol/sessions';
import { useDismiss } from './SessionMenu.tsx';
import { BusyButton, Wait } from './Wait.tsx';

type Option = { restore: RewindRestore; label: string; code: boolean; conversation: boolean };

export const rewindOptions: readonly Option[] = [
  { restore: 'both', label: 'Restore code and conversation', code: true, conversation: true },
  { restore: 'conversation', label: 'Restore conversation', code: false, conversation: true },
  { restore: 'code', label: 'Restore code', code: true, conversation: false },
];

const firstLine = (text: string): string => text.split('\n')[0] ?? '';

export function RewindMenu({
  targets,
  at,
  off,
  error,
  onShowDiff,
  onRestore,
  onClose,
}: {
  targets: readonly RewindTarget[] | null;
  at: string | null;
  off: string | null;
  error: string | null;
  onShowDiff?: (prompt: string) => void;
  onRestore(prompt: string, restore: RewindRestore): void;
  onClose(): void;
}) {
  const { ref } = useDismiss(onClose);
  const [picked, setPicked] = useState<string | null>(at);
  const [restoring, setRestoring] = useState<RewindRestore | null>(null);
  useEffect(() => setRestoring(null), [error]);
  const target = targets?.find((item) => item.uuid === picked);
  const button = 'rounded-[3px] px-2.5 py-1.5 text-left text-text outline-none hover:bg-hover focus:bg-hover';
  return (
    <div className="no-drag fixed inset-0 z-50 grid place-items-center bg-field">
      <div ref={ref} role="dialog" aria-label="Rewind" className="pane flex max-h-[80vh] w-[560px] flex-col gap-2 overflow-y-auto p-4 text-[13px]">
        <h2 className="text-[14px] font-semibold">Rewind</h2>
        {off !== null ? (
          <p className="text-muted">{off}</p>
        ) : targets === null ? (
          error === null && <Wait text="Reading the Prompts of the Session…" />
        ) : target === undefined ? (
          <div role="listbox" aria-label="Prompts" className="flex flex-col">
            {targets.length === 0 && <p className="text-muted">This Session has no Prompt of its own to rewind to.</p>}
            {targets.map((item) => (
              <button key={item.uuid} type="button" role="option" aria-selected={false} onClick={() => setPicked(item.uuid)} className={`${button} truncate`}>
                {firstLine(item.text)}
              </button>
            ))}
          </div>
        ) : (
          <>
            <p className="truncate text-muted">Before: {firstLine(target.text)}</p>
            {target.files.length > 0 && (
              <div data-testid="rewind-files" className="flex flex-col gap-1 rounded-[3px] border border-line p-2 font-mono text-[12px]">
                {target.files.map((file) => (
                  <div key={file.path} className="flex justify-between gap-3">
                    <span className="truncate">{file.path}</span>
                    <span className="text-muted">
                      +{file.added} −{file.removed}
                    </span>
                  </div>
                ))}
                <p className="text-faint">The list comes from the Edit and Write calls. The restore can also undo changes of commands.</p>
                {onShowDiff !== undefined && (
                  <button type="button" onClick={() => onShowDiff(target.uuid)} className="self-start text-acc2">
                    Show diff
                  </button>
                )}
              </div>
            )}
            <div role="menu" aria-label="Rewind options" className="flex flex-col">
              {rewindOptions
                .filter((option) => !option.code || target.files.length > 0)
                .map((option) => {
                  const reason = option.conversation && target.point === null ? 'Nothing comes before the first Prompt' : undefined;
                  return (
                    <BusyButton
                      key={option.restore}
                      role="menuitem"
                      aria-disabled={reason !== undefined}
                      title={reason}
                      busy={restoring === option.restore}
                      busyText="Restoring…"
                      disabled={restoring !== null}
                      onClick={() => {
                        if (reason !== undefined) return;
                        setRestoring(option.restore);
                        onRestore(target.uuid, option.restore);
                      }}
                      className={reason === undefined ? `${button} flex items-center gap-2` : 'rounded-[3px] px-2.5 py-1.5 text-left text-muted opacity-45'}
                    >
                      {option.label}
                    </BusyButton>
                  );
                })}
              <button type="button" role="menuitem" onClick={onClose} className={button}>
                Never mind
              </button>
            </div>
          </>
        )}
        {error !== null && (
          <p role="alert" className="text-red">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}
