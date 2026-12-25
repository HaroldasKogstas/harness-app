import { Fragment } from 'react';
import type { ListedSession } from '@harness/protocol/sessions';
import type { ShutdownState } from '@harness/protocol';
import { Spinner } from './Spinner.tsx';

const holdText = { turn: 'a Turn', task: 'a background task', queue: 'a Queue', incognito: 'incognito: it ends, and nothing of it is kept' };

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

function WaitsFor({ state, sessions, onOpen }: { state: ShutdownState; sessions: ReadonlyMap<string, ListedSession>; onOpen(sessionId: string): void }) {
  return (
    <>
      {state.busy.length === 1 ? '1 busy Session' : `${state.busy.length} busy Sessions`}:{' '}
      {state.busy.map((item, index) => (
        <Fragment key={item.sessionId}>
          {index > 0 && ', '}
          <button type="button" title="Open the Session" className="font-medium underline underline-offset-2 hover:text-text in-data-phone:max-w-full in-data-phone:truncate in-data-phone:align-bottom" onClick={() => onOpen(item.sessionId)}>
            {sessions.get(item.sessionId)?.name ?? item.sessionId.slice(0, 8)}
          </button>{' '}
          ({holdText[item.hold]})
        </Fragment>
      ))}
      .
    </>
  );
}

export function QuietRestart({ state, sessions, onOpen }: { state: ShutdownState; sessions: ReadonlyMap<string, ListedSession>; onOpen(sessionId: string): void }) {
  return (
    <p data-testid="quiet-restart" className="max-w-[36rem] text-sm text-acc2">
      {state.busy.length === 0 ? 'The new Session host starts with a Full restart as soon as you do not type or click here for 15 seconds.' : <>The new Session host starts with a Full restart. It waits for <WaitsFor state={state} sessions={sessions} onOpen={onOpen} /></>}
      {state.commands !== undefined && commandsText(state.commands)}
    </p>
  );
}

export function ShutdownBar({ state, sessions, onOpen, onNow, onCancel }: { state: ShutdownState; sessions: ReadonlyMap<string, ListedSession>; onOpen(sessionId: string): void; onNow(): void; onCancel(): void }) {
  const verb = state.kind === 'quit' ? 'Quit' : 'Full restart';
  return (
    <div role="status" data-testid="shutdown-bar" className="flex items-center gap-3 rounded-[3px] border border-acc bg-tint px-4 py-2 text-acc2">
      <Spinner />
      <span className="min-w-0 flex-1">
        {state.busy.length === 0 ? `${verb} runs now.` : <>{verb} waits for <WaitsFor state={state} sessions={sessions} onOpen={onOpen} /> New Prompts stay in the Queue.</>}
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
