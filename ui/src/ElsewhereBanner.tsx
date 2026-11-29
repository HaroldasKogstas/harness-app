import { useState } from 'react';
import type { Elsewhere } from '@harness/protocol/sessions';
import { Icon } from './icons.tsx';

export const programName = (info: Elsewhere): string => (info.program === 'app' ? 'the Claude app' : 'a CLI');

function stateText(info: Elsewhere): string {
  if (info.status === 'busy') return 'it runs a turn now';
  if (info.status === 'waiting') return 'it waits for an answer';
  if (info.status === 'shell') return 'it runs a shell command';
  return 'it is idle';
}

function offReason(info: Elsewhere): string | null {
  const program = info.program === 'app' ? 'The Claude app' : 'The CLI';
  if (info.status === 'busy') return `${program} runs a turn now`;
  if (info.status === 'waiting') return `${program} waits for an answer`;
  return null;
}

export function ElsewhereBanner({ info, onFork, onOpenAnyway }: { info: Elsewhere; onFork(): void; onOpenAnyway(): void }) {
  const [asking, setAsking] = useState(false);
  const closer = info.program === 'app' ? 'the app closes' : 'the CLI closes';
  const off = offReason(info);
  return (
    <div role="status" data-testid="elsewhere-banner" className="flex flex-none items-center gap-3 border-b border-line bg-tint px-[18px] py-[9px] text-[12.5px] text-muted">
      <span className="text-acc">
        <Icon name="lock" className="size-3.5" />
      </span>
      {asking && off === null ? (
        <>
          <span className="min-w-0 flex-1">
            <b className="font-semibold text-text">Open here anyway?</b> Then {programName(info)} must not write to this Session again.
          </span>
          <button type="button" onClick={() => setAsking(false)} className="btn btn-secondary h-7">
            Cancel
          </button>
          <button
            type="button"
            onClick={() => {
              setAsking(false);
              onOpenAnyway();
            }}
            className="btn btn-primary h-7"
          >
            Open here
          </button>
        </>
      ) : (
        <>
          <span className="min-w-0 flex-1">
            <b className="font-semibold text-text">Open in {programName(info)}</b> · {stateText(info)}. This Tab is read-only until {closer} the Session.
          </span>
          <span title={off ?? undefined}>
            <button type="button" disabled={off !== null} onClick={() => setAsking(true)} className="btn btn-secondary h-7">
              Open here anyway
            </button>
          </span>
          <button type="button" onClick={onFork} className="btn btn-primary h-7">
            Fork
          </button>
        </>
      )}
    </div>
  );
}
