import { showsRunning, type NeedsKind, type SessionState } from '@harness/protocol/sessions';
import { useContext } from 'react';
import type { DotLook, TaskbarLook } from '@harness/protocol/settings';
import { Icon } from './icons.tsx';
import { LiveLooks, liveClass } from './Spinner.tsx';

const needsText: Record<NeedsKind, string> = {
  permission: 'a permission prompt',
  question: 'a question',
  plan: 'a plan to approve',
  error: 'an error stopped the turn',
  'cut-off': 'a cut-off stopped the turn',
};

export const isLive = (state: SessionState | undefined): boolean => state?.state === 'needs-you' || showsRunning(state) || state?.unread === true;

export function RunningDot({ look }: { look?: DotLook }) {
  const chosen = useContext(LiveLooks).dot;
  const shown = look ?? chosen;
  return <span data-testid="state-dot" data-look={shown} className={`dot dot-run ${liveClass(shown)}`} title="Running" />;
}

export function LogoDot({ look }: { look: TaskbarLook }) {
  return <span data-testid="logo-dot" data-look={look} title="A Session runs" className={`logo-dot dot dot-run ${look === 'none' ? 'live live-still' : liveClass(look)}`} />;
}

export function TasksIcon() {
  return (
    <span data-testid="tasks-icon" title="Background tasks run" className="flex-none text-faint">
      <Icon name="tasks" className="size-3" />
    </span>
  );
}

export function StateDot({ state, tasks = true }: { state: SessionState | undefined; tasks?: boolean }) {
  const dot =
    state?.state === 'needs-you' ? (
      <span data-testid="state-dot" className="dot dot-needs" title={`Needs you: ${state.needs === null ? 'it waits for you' : needsText[state.needs.kind]}`} />
    ) : showsRunning(state) ? (
      <RunningDot />
    ) : state?.unread === true ? (
      <span data-testid="state-dot" className="dot dot-unread" title="Unread" />
    ) : (
      <span className="dot" />
    );
  return (
    <>
      {dot}
      {tasks && state?.tasks === true && <TasksIcon />}
    </>
  );
}
