import { useEffect, useRef, useState } from 'react';
import type { ListedSession, MarksView, SessionState } from '@harness/protocol/sessions';
import { useKeyPart } from './keys.tsx';
import { formatAgo } from './Sidebar.tsx';
import { rowName } from './sidebarView.ts';
import { isLive, StateDot } from './StateDot.tsx';

const step = 15;

const lastPart = (folder: string): string => folder.split(/[\\/]/).filter(Boolean).at(-1) ?? folder;

const pathKey = (folder: string): string => folder.replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase();

export function continueSessions(sessions: Iterable<ListedSession>, folder: string, marks: MarksView): ListedSession[] {
  const key = pathKey(folder);
  const inFolder = (session: ListedSession): boolean => (session.project !== null && pathKey(session.project.path) === key) || (session.folder !== null && pathKey(session.folder) === key);
  const at = (session: ListedSession): number => session.lastActivity ?? session.created ?? 0;
  return [...sessions].filter((session) => inFolder(session) && marks.sessions[session.sessionId]?.archived !== true).sort((a, b) => at(b) - at(a));
}

export function ContinueList({ sessions, states, now, onOpen }: { sessions: readonly ListedSession[]; states: Readonly<Record<string, SessionState>>; now: number; onOpen(sessionId: string): void }) {
  const [count, setCount] = useState(step);
  const [selected, setSelected] = useState(0);
  const box = useRef<HTMLDivElement | null>(null);
  const shown = sessions.slice(0, count);
  const at = Math.min(selected, shown.length - 1);
  const move = (by: number): void => setSelected(Math.min(Math.max(at + by, 0), shown.length - 1));
  const part = useKeyPart('Continue list', {
    'continue.up': () => move(-1),
    'continue.down': () => move(1),
    'continue.open': () => {
      const session = shown[at];
      if (session === undefined) return false;
      onOpen(session.sessionId);
    },
  });
  useEffect(() => {
    box.current?.focus();
  }, []);
  useEffect(() => {
    box.current?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest' });
  }, [at]);
  if (sessions.length === 0) return <div className="field flex h-[34px] min-w-0 flex-1 items-center text-faint">No Sessions in this Project yet</div>;
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-0.5">
      <div
        ref={(element) => {
          box.current = element;
          return part(element);
        }}
        role="listbox"
        aria-label="Sessions to continue"
        tabIndex={0}
        aria-activedescendant={shown[at] === undefined ? undefined : `continue-${shown[at].sessionId}`}
        className="field flex h-auto flex-col gap-px p-1 outline-none"
      >
        {shown.map((session, index) => (
          <div
            key={session.sessionId}
            id={`continue-${session.sessionId}`}
            role="option"
            aria-selected={index === at}
            data-session={session.sessionId}
            onMouseDown={(event) => event.preventDefault()}
            onMouseEnter={() => setSelected(index)}
            onClick={() => onOpen(session.sessionId)}
            className={`flex h-[30px] cursor-default items-center gap-2.5 rounded-[3px] border px-[9px] ${index === at ? 'edge bg-hover' : 'border-transparent'} ${isLive(states[session.sessionId]) || index === at ? 'text-text' : 'text-muted'}`}
          >
            <StateDot state={states[session.sessionId]} />
            <span title={session.longName ?? rowName(session)} className="min-w-0 flex-[1_1_auto] truncate">
              {rowName(session)}
            </span>
            {session.worktree !== null && (
              <span title={session.worktree} className="flair flair-worktree">
                {lastPart(session.worktree)}
              </span>
            )}
            {session.lastActivity !== null && <span className="w-7 flex-none text-right font-mono text-[11px] text-faint">{formatAgo(session.lastActivity, now)}</span>}
          </div>
        ))}
      </div>
      {sessions.length > count && (
        <button
          type="button"
          onClick={() => {
            setCount(count + step);
            box.current?.focus();
          }}
          className="self-start pt-0.5 pl-[9px] font-mono text-[11px] text-faint hover:text-muted">
          Show {Math.min(step, sessions.length - count)} more
        </button>
      )}
    </div>
  );
}
