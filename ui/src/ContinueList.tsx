import { useEffect, useRef, useState } from 'react';
import type { ListedSession, MarksView, SessionState } from '@harness/protocol/sessions';
import { ago, fullTime } from '@harness/protocol/when';
import { FindField, Marked, searchFrom } from './controls.tsx';
import { useKeyPart } from './keys.tsx';
import { findOptions } from './optionSearch.ts';
import { usePopup } from './popups.ts';
import { rowName } from './sidebarView.ts';
import { isLive, StateDot } from './StateDot.tsx';
import { touchFirst } from './compact/mode.ts';
import { DeviceIcon } from './devices/icons.tsx';
import { parsePeerKey, type RowDevice } from './devices/sidebar.ts';

const step = 15;

const lastPart = (folder: string): string => folder.split(/[\\/]/).filter(Boolean).at(-1) ?? folder;

const pathKey = (folder: string): string => folder.replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase();

export function continueSessions(sessions: Iterable<ListedSession>, folder: string, marks: MarksView): ListedSession[] {
  const key = pathKey(folder);
  const inFolder = (session: ListedSession): boolean => (session.project !== null && pathKey(session.project.path) === key) || (session.folder !== null && parsePeerKey(session.sessionId) === null && pathKey(session.folder) === key);
  const at = (session: ListedSession): number => session.lastActivity ?? session.created ?? 0;
  return [...sessions].filter((session) => inFolder(session) && marks.sessions[session.sessionId]?.archived !== true).sort((a, b) => at(b) - at(a));
}

export function ContinueList({ sessions, states, now, deviceOf = () => null, onOpen }: { sessions: readonly ListedSession[]; states: Readonly<Record<string, SessionState>>; now: number; deviceOf?(sessionId: string): RowDevice | null; onOpen(sessionId: string): void }) {
  const [count, setCount] = useState(step);
  const [selected, setSelected] = useState(0);
  const [text, setText] = useState('');
  const box = useRef<HTMLDivElement | null>(null);
  const searches = sessions.length >= searchFrom;
  const found = findOptions(sessions.map((session) => ({ label: rowName(session), title: `${session.longName ?? ''} ${session.worktree ?? ''}` })), text);
  const shown = found.slice(0, count).flatMap((item) => sessions[item.index] ?? []);
  usePopup(text === '' ? null : () => find(''), () => []);
  const at = Math.min(selected, shown.length - 1);
  const move = (by: number): void => {
    const more = at + by >= shown.length && found.length > count;
    if (more) setCount(count + step);
    setSelected(Math.min(Math.max(at + by, 0), (more ? found.length : shown.length) - 1));
  };
  const find = (next: string): void => {
    setText(next);
    setSelected(0);
    setCount(step);
  };
  const open = (session: ListedSession): void => {
    if (deviceOf(session.sessionId)?.online !== false) onOpen(session.sessionId);
  };
  const part = useKeyPart('Continue list', {
    'continue.up': () => move(-1),
    'continue.down': () => move(1),
    'continue.open': () => {
      const session = shown[at];
      if (session === undefined || document.activeElement instanceof HTMLButtonElement) return false;
      open(session);
    },
  });
  useEffect(() => {
    if (!searches && !touchFirst()) box.current?.focus();
  }, []);
  useEffect(() => {
    if (!touchFirst()) box.current?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest' });
  }, [at]);
  if (sessions.length === 0) return <div className="field flex h-[34px] min-w-0 flex-1 items-center text-faint">No Sessions in this Project yet</div>;
  return (
    <div ref={part} className="flex min-w-0 flex-1 flex-col gap-0.5">
      {searches && (
        <div className="field option-search option-search-field">
          <FindField label="Find a Session" text={text} onText={find} />
        </div>
      )}
      <div
        ref={box}
        role="listbox"
        aria-label="Sessions to continue"
        tabIndex={0}
        aria-activedescendant={shown[at] === undefined ? undefined : `continue-${shown[at].sessionId}`}
        className="field flex h-auto flex-col gap-px p-1 outline-none"
      >
        {shown.length === 0 && <span className="flex h-[30px] items-center px-[9px] text-faint">No match</span>}
        {shown.map((session, index) => {
          const device = deviceOf(session.sessionId);
          const offline = device !== null && !device.online;
          return (
            <div
              key={session.sessionId}
              id={`continue-${session.sessionId}`}
              role="option"
              aria-disabled={offline || undefined}
              aria-selected={index === at}
              data-session={session.sessionId}
              onMouseDown={(event) => event.preventDefault()}
              onMouseMove={() => index !== at && setSelected(index)}
              onClick={() => open(session)}
              className={`flex h-[30px] cursor-default items-center gap-2.5 rounded-[3px] border px-[9px] ${index === at ? 'edge bg-hover' : 'border-transparent'} ${offline ? 'opacity-55' : ''} ${isLive(states[session.sessionId]) || index === at ? 'text-text' : 'text-muted'}`}
            >
              <StateDot state={states[session.sessionId]} />
              {device !== null && <DeviceIcon icon={device.icon} color={device.color} kind={device.kind} seed={device.id} size={13} offline={offline} label={offline ? `${device.name}, offline` : device.name} />}
              <span title={`${session.longName ?? rowName(session)}${device === null ? '' : ` · on ${device.name}${offline ? ' · offline' : ''}`}`} className="min-w-0 flex-[1_1_auto] truncate">
                <Marked text={rowName(session)} spans={found[index]?.label ?? []} />
              </span>
              {session.worktree !== null && (
                <span title={session.worktree} className="flair flair-worktree">
                  {lastPart(session.worktree)}
                </span>
              )}
              {session.lastActivity !== null && <span title={fullTime(session.lastActivity)} className="w-7 flex-none text-right font-mono text-xs text-faint">{ago(session.lastActivity, now)}</span>}
            </div>
          );
        })}
      </div>
      {found.length > count && (
        <button
          type="button"
          onClick={() => {
            setCount(count + step);
            box.current?.focus();
          }}
          className="self-start pt-0.5 pl-[9px] font-mono text-xs text-faint hover:text-muted">
          Show {Math.min(step, found.length - count)} more
        </button>
      )}
    </div>
  );
}
