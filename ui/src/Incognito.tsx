import { incognitoFacts, incognitoName } from '@harness/protocol/incognito';
import type { NewSessionState } from '@harness/protocol/launch';
import { Dialog } from './Dialog.tsx';
import { Icon } from './icons.tsx';

export const incognitoForm = (state: NewSessionState, on: boolean): NewSessionState => ({ ...state, incognito: on ? true : undefined, ...(on ? { worktree: false } : {}) });

export function IncognitoMark({ on, className = 'size-3' }: { on: boolean | undefined; className?: string }) {
  if (on !== true) return null;
  return (
    <span data-testid="incognito-mark" role="img" aria-label={incognitoName} title={`${incognitoName}\n${incognitoFacts}`} className="inline-flex flex-none text-text">
      <Icon name="ghost" className={className} />
    </span>
  );
}

export function IncognitoChip({ on }: { on: boolean | undefined }) {
  if (on !== true) return null;
  return (
    <span data-testid="incognito-chip" title={incognitoFacts} className="incognito-chip">
      <Icon name="ghost" className="size-3 flex-none" />
      Incognito
    </span>
  );
}

export function IncognitoToggle({ on, off, onToggle }: { on: boolean; off: string | null; onToggle(on: boolean): void }) {
  return (
    <button
      type="button"
      data-testid="incognito-toggle"
      aria-pressed={on}
      aria-disabled={(off !== null && !on) || undefined}
      title={off ?? incognitoFacts}
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => onToggle(!on)}
      className={`btn btn-plain incognito-toggle h-7 px-2 text-muted ${off !== null && !on ? 'opacity-60' : ''}`}
    >
      <Icon name="ghost" className="size-3.5 flex-none" />
      Incognito
    </button>
  );
}

export function EndIncognitoDialog({ busy, onEnd, onClose }: { busy: boolean; onEnd(): void; onClose(): void }) {
  return (
    <Dialog
      title="End the incognito Session?"
      small
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className="btn btn-secondary">
            Cancel
          </button>
          <button type="button" autoFocus onClick={onEnd} className="btn btn-primary">
            End it
          </button>
        </>
      }
    >
      <p className="text-muted">Nothing of it is kept.{busy ? ' Its Turn still runs, and it stops.' : ''}</p>
    </Dialog>
  );
}
