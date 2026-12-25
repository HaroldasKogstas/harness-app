import { useEffect, useState, type ReactNode } from 'react';
import type { RewindRestore, RewindTarget } from '@harness/protocol/sessions';
import { fullTime, stamp } from '@harness/protocol/when';
import { usePhone } from './compact/mode.ts';
import { Sheet } from './compact/Sheet.tsx';
import { relativePath } from './fileMenu.ts';
import { useDismiss } from './SessionMenu.tsx';
import { BusyButton, Wait } from './Wait.tsx';

type Option = { restore: RewindRestore; label: string; code: boolean; conversation: boolean };

export const rewindOptions: readonly Option[] = [
  { restore: 'both', label: 'Restore code and conversation', code: true, conversation: true },
  { restore: 'conversation', label: 'Restore conversation', code: false, conversation: true },
  { restore: 'code', label: 'Restore code', code: true, conversation: false },
];

const firstLine = (text: string): string => text.split('\n').find((line) => line.trim() !== '') ?? '(no text)';

const step = (by: number) => (event: Event) => {
  const box = event.target instanceof Element ? event.target.closest('[role="dialog"]') : null;
  const items = [...(box?.querySelectorAll<HTMLElement>('[role="option"], [role="menuitem"]:not([aria-disabled="true"])') ?? [])];
  const at = items.indexOf(document.activeElement as HTMLElement);
  items[at === -1 ? 0 : (at + by + items.length) % items.length]?.focus();
};

const steps = { 'menu.up': step(-1), 'menu.down': step(1) };

function When({ time }: { time: string | null }) {
  return time === null ? null : (
    <span title={fullTime(time)} className="ml-auto flex-none font-mono text-xs text-faint">
      {stamp(time)}
    </span>
  );
}

function RewindFloat({ view, onClose, children }: { view: unknown; onClose(): void; children: ReactNode }) {
  const { box, ref } = useDismiss(onClose, { keys: steps });
  useEffect(() => box.current?.querySelector<HTMLElement>('[role="option"], [role="menuitem"]:not([aria-disabled="true"])')?.focus(), [box, view]);
  return (
    <div className="no-drag fixed inset-0 z-50 grid place-items-center bg-field">
      <div ref={ref} role="dialog" aria-label="Rewind" className="pane flex max-h-[80vh] w-[560px] flex-col gap-2 overflow-y-auto p-4 text-base">
        <h2 className="text-md font-semibold">Rewind</h2>
        {children}
      </div>
    </div>
  );
}

function RewindFrame({ view, onClose, children }: { view: unknown; onClose(): void; children: ReactNode }) {
  if (!usePhone())
    return (
      <RewindFloat view={view} onClose={onClose}>
        {children}
      </RewindFloat>
    );
  return (
    <Sheet label="Rewind" title="Rewind" onClose={onClose}>
      <div className="sheet-content">{children}</div>
    </Sheet>
  );
}

export function RewindMenu({
  targets,
  folder,
  at,
  off,
  error,
  onShowDiff,
  onRestore,
  onClose,
}: {
  targets: readonly RewindTarget[] | null;
  folder: string | null;
  at: string | null;
  off: string | null;
  error: string | null;
  onShowDiff?: (prompt: string) => void;
  onRestore(prompt: string, restore: RewindRestore): void;
  onClose(): void;
}) {
  const [picked, setPicked] = useState<string | null>(at);
  const [restoring, setRestoring] = useState<RewindRestore | null>(null);
  useEffect(() => setRestoring(null), [error]);
  const phone = usePhone();
  const target = targets?.find((item) => item.uuid === picked);
  const partsOf = (file: string): string[] => {
    const inside = relativePath(file, folder);
    return (inside === null || inside.startsWith('..') ? file : inside).split(/[\\/]/);
  };
  const button = 'rounded-[3px] px-2.5 py-1.5 text-left text-text outline-none hover:bg-hover focus:bg-hover';
  return (
    <RewindFrame view={target ?? targets} onClose={onClose}>
        {off !== null ? (
          <p className="text-muted">{off}</p>
        ) : targets === null ? (
          error === null && <Wait text="Reading the Prompts of the Session…" />
        ) : target === undefined ? (
          <div role="listbox" aria-label="Prompts" className="flex flex-col in-data-phone:-mx-3">
            {targets.length === 0 && <p className="text-muted">This Session has no Prompt of its own to rewind to.</p>}
            {targets.map((item) => (
              <button key={item.uuid} type="button" role="option" aria-selected={false} onClick={() => setPicked(item.uuid)} className={`${button} flex items-baseline gap-3`}>
                <span className="min-w-0 truncate">{firstLine(item.text)}</span>
                <When time={item.time} />
              </button>
            ))}
          </div>
        ) : (
          <>
            <p className="flex items-baseline gap-3 text-muted">
              <span className="min-w-0 truncate">Before: {firstLine(target.text)}</span>
              <When time={target.time} />
            </p>
            {target.files.length > 0 && (
              <div data-testid="rewind-files" className="flex flex-col gap-1 rounded-[3px] border border-line p-2 font-mono text-sm">
                {target.files.map((file) => (
                  <div key={file.path} title={file.path} className="flex justify-between gap-3">
                    <span className="min-w-0 truncate">
                      {partsOf(file.path).at(-1)}
                      <span className="ml-2 text-faint">{partsOf(file.path).slice(0, -1).join('\\')}</span>
                    </span>
                    <span className="flex-none text-muted">
                      +{file.added} −{file.removed}
                    </span>
                  </div>
                ))}
                <p className="text-faint">The list comes from the Edit and Write calls. The restore can also undo changes of commands.</p>
                {onShowDiff !== undefined && (
                  <button type="button" onClick={() => onShowDiff(target.uuid)} className="reach self-start text-acc2">
                    Show diff
                  </button>
                )}
              </div>
            )}
            <div role="menu" aria-label="Rewind options" className="flex flex-col in-data-phone:-mx-2.5">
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
                      className={reason === undefined ? `${button} flex items-center gap-2` : `rounded-[3px] px-2.5 py-1.5 text-left text-muted ${phone ? '' : 'opacity-45'}`}
                    >
                      {reason !== undefined && phone ? (
                        <span className="flex flex-col">
                          <span className="opacity-45">{option.label}</span>
                          <span className="text-sm">{reason}</span>
                        </span>
                      ) : (
                        option.label
                      )}
                    </BusyButton>
                  );
                })}
              {at === null && (
                <button type="button" role="menuitem" disabled={restoring !== null} onClick={() => setPicked(null)} className={button}>
                  Pick another Prompt
                </button>
              )}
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
    </RewindFrame>
  );
}
