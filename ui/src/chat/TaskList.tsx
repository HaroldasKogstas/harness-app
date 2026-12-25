import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ChatTask } from '@harness/protocol/chat';
import { isPhone } from '../compact/mode.ts';
import { Icon } from '../icons.tsx';
import { Spinner } from '../Spinner.tsx';
import { oneLine } from './format.ts';

const folded = new Map<string, boolean>();

const tightHeight = 560;

function StateIcon({ status, running }: { status: string; running: boolean }) {
  if (status === 'in_progress') return running ? <Spinner /> : <span aria-hidden="true" data-testid="task-still" className="grid size-3.5 flex-none place-items-center"><i className="size-2 rounded-full bg-acc" /></span>;
  if (status === 'completed')
    return (
      <svg aria-hidden="true" viewBox="0 0 16 16" className="size-3.5 flex-none text-faint">
        <circle cx="8" cy="8" r="7" fill="currentColor" />
        <path d="m4.8 8.2 2.2 2.2 4.2-4.6" fill="none" stroke="var(--field)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  return <span aria-hidden="true" className="size-3.5 flex-none rounded-full border-[1.5px] border-dashed border-faint" />;
}

const states: Readonly<Record<string, string>> = { completed: 'Completed', in_progress: 'In progress' };

export function TaskList({ sessionId, tasks, running, docked = false }: { sessionId: string; tasks: readonly ChatTask[]; running: boolean; docked?: boolean }) {
  const [closed, setClosed] = useState(() => folded.get(sessionId) ?? isPhone());
  const [peek, setPeek] = useState(false);
  const [tight, setTight] = useState(false);
  const squeezed = docked || tight;
  const shut = squeezed ? !peek : closed;
  const card = useRef<HTMLElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const current = useRef<HTMLLIElement>(null);
  const now = tasks.find((task) => task.status === 'in_progress');
  const done = tasks.filter((task) => task.status === 'completed').length;
  const shown = tasks.length > 0 && (running || done < tasks.length);

  useLayoutEffect(() => {
    const box = list.current;
    const item = current.current;
    if (box === null || item === null) return;
    if (item.offsetTop < box.scrollTop) box.scrollTop = item.offsetTop;
    else if (item.offsetTop + item.offsetHeight > box.scrollTop + box.clientHeight) box.scrollTop = item.offsetTop + item.offsetHeight - box.clientHeight;
  }, [now, shut, shown]);

  useEffect(() => {
    if (!squeezed) setPeek(false);
  }, [squeezed]);

  useEffect(() => {
    const view = card.current?.closest<HTMLElement>('[data-testid="chat-view"]');
    if (view == null || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => setTight(view.clientHeight < tightHeight));
    observer.observe(view);
    return () => observer.disconnect();
  }, [shown]);

  if (!shown) return null;
  const toggle = (): void => {
    if (squeezed) return setPeek(!peek);
    folded.set(sessionId, !closed);
    setClosed(!closed);
  };
  return (
    <section ref={card} data-testid="task-card" aria-label="Task list" className="mb-2 rounded-[3px] border border-line bg-field">
      <button type="button" aria-expanded={!shut} data-now={(shut && now !== undefined) || undefined} onClick={toggle} className="flex h-8 w-full min-w-0 items-center gap-2 px-3 text-left text-base text-muted">
        <Icon name="right" className={`size-[13px] flex-none text-faint transition-transform ${shut ? '' : 'rotate-90'}`} />
        <b className="flex-none font-semibold text-text">Task list</b>
        <span data-testid="task-count" className="flex-none font-mono text-xs text-faint tabular-nums">{`${done} / ${tasks.length}`}</span>
        {shut && now !== undefined && (
          <span data-testid="task-now" title={now.subject} className="min-w-0 flex-1 truncate text-text">
            {oneLine(now.subject)}
          </span>
        )}
      </button>
      {!shut && (
        <ul ref={list} data-testid="task-rows" className="relative max-h-[min(12rem,25vh)] overflow-y-auto border-t border-line py-1">
          {tasks.map((task, index) => (
            <li
              key={index}
              ref={task === now ? current : undefined}
              data-status={task.status}
              title={`${states[task.status] ?? 'Pending'}: ${task.subject}`}
              className={`flex h-6 min-w-0 items-center gap-2.5 px-3 text-base ${task === now ? 'bg-tint text-text' : task.status === 'completed' ? 'text-faint' : 'text-muted'}`}
            >
              <StateIcon status={task.status} running={running} />
              <span className="min-w-0 flex-1 truncate">{oneLine(task.subject)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
