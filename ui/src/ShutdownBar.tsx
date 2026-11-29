import type { ListedSession } from '@harness/protocol/sessions';
import type { ShutdownState } from '@harness/protocol';
import { Spinner } from './Spinner.tsx';

const holdText = { turn: 'a turn', task: 'a background task' };

type Commands = NonNullable<ShutdownState['commands']>;

function commandsText(commands: Commands): string {
  const terminals = commands.filter((command) => command.kind !== 'git');
  const operations = commands.filter((command) => command.kind === 'git');
  const parts = [
    ...(terminals.length === 0 ? [] : [`${terminals.length === 1 ? '1 Terminal runs a command' : `${terminals.length} Terminals run a command`}, and it stops: ${terminals.map((command) => command.name).join(', ')}.`]),
    ...(operations.length === 0 ? [] : [`${operations.length === 1 ? '1 Git operation runs, and the wait includes it' : `${operations.length} Git operations run, and the wait includes them`}: ${operations.map((command) => command.name).join(', ')}.`]),
  ];
  return parts.map((part) => ` ${part}`).join('');
}

export function ShutdownBar({ state, sessions, onNow, onCancel }: { state: ShutdownState; sessions: ReadonlyMap<string, ListedSession>; onNow(): void; onCancel(): void }) {
  const verb = state.kind === 'quit' ? 'Quit' : 'Full restart';
  const list = state.busy.map((item) => `${sessions.get(item.sessionId)?.name ?? item.sessionId.slice(0, 8)} (${holdText[item.hold]})`).join(', ');
  return (
    <div role="status" data-testid="shutdown-bar" className="flex items-center gap-3 rounded-[3px] border border-acc bg-tint px-4 py-2 text-acc2">
      <Spinner />
      <span className="min-w-0 flex-1">
        {state.busy.length === 0 ? `${verb} runs now.` : `${verb} waits for ${state.busy.length === 1 ? '1 busy Session' : `${state.busy.length} busy Sessions`}: ${list}. New Prompts stay in the Queue.`}
        {state.commands !== undefined && commandsText(state.commands)}
      </span>
      <button type="button" onClick={onCancel} className="btn btn-secondary h-7">
        Cancel
      </button>
      <button type="button" onClick={onNow} className="btn btn-primary h-7">
        {state.kind === 'quit' ? 'Quit now' : 'Restart now'}
      </button>
    </div>
  );
}
