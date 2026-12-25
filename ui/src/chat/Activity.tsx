import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import type { BackgroundKind, ChatActivity, ChatBackgroundTask, ChatLive, ChatQuestion, ChatTask, ChatToolCall, ChatTurn } from '@harness/protocol/chat';
import { Spinner } from '../Spinner.tsx';
import type { ThinkingVideo as ThinkingVideoPlace } from '@harness/protocol/settings';
import { VideoSwap, type VideoName } from '../GlyphWater.tsx';
import { BusyButton } from '../Wait.tsx';
import { ActivityRow } from '../compact/ChatParts.tsx';
import { usePhone } from '../compact/mode.ts';
import { Sheet } from '../compact/Sheet.tsx';
import { usePopup } from '../popups.ts';
import { formatDuration, formatTokens, oneLine } from './format.ts';
import { useNow } from './Turn.tsx';

export const phraseMs = 10_000;

const longHookMs = 2000;

const goingKey = 'going';

export type ActivityState =
  | { kind: 'turn'; key: string; started: number | null; activity: ChatActivity | null; hook?: ChatActivity; tokens: number | null; compacting: boolean }

  | { kind: 'background' };

export type TaskActions = { open(task: ChatBackgroundTask): void; stop?(task: ChatBackgroundTask): Promise<unknown> };

export function activityOf(turn: ChatTurn, overlay: ChatLive | null, tasks: readonly ChatTask[]): ChatActivity | null {
  const calls = overlay === null ? turn.work.filter((item): item is ChatToolCall => item.kind === 'tool' && item.result === null && !item.error) : [];
  const newest = calls.at(-1);
  const asked = overlay === null ? turn.work.findLast((item): item is ChatQuestion => item.kind === 'question' && item.state === 'waits') : undefined;
  const activity =
    overlay?.activity ??
    (newest === undefined
      ? asked === undefined
        ? null
        : { text: `Waits for your answer: ${asked.questions[0]?.question ?? ''}`, since: asked.time === null ? null : Date.parse(asked.time) }
      : { text: `${newest.activity ?? [newest.label, newest.argument].filter((part) => part !== '').join(' ')}${calls.length > 1 ? ` +${calls.length - 1}` : ''}`, since: newest.time === null ? null : Date.parse(newest.time) });
  const task = tasks.find((item) => item.status === 'in_progress');
  return activity ?? (task === undefined ? null : { text: task.active || task.subject, since: null });
}

export function activityState(turn: ChatTurn | null, overlay: ChatLive | null, tasks: readonly ChatTask[], background: readonly ChatBackgroundTask[]): ActivityState | null {
  if (turn === null || overlay?.waiting != null) return background.length > 0 ? { kind: 'background' } : null;
  const started = overlay?.startedAt ?? (turn.started === null ? null : Date.parse(turn.started));
  return { kind: 'turn', key: started === null ? goingKey : String(started), started, activity: activityOf(turn, overlay, tasks), ...(overlay?.hook === undefined ? {} : { hook: overlay.hook }), tokens: overlay?.outputTokens ?? null, compacting: overlay?.compacting === true };
}

export function videoOf(thinking: ThinkingVideoPlace, agentsVideo: boolean, state: ActivityState | null, agents: boolean): { place: 'background' | 'block'; clip: VideoName } | null {
  if (agentsVideo && agents) return { place: thinking === 'block' ? 'block' : 'background', clip: 'agents' };
  return thinking === 'off' || state?.kind !== 'turn' ? null : { place: thinking, clip: 'thinking' };
}

export function pickPhrase(phrases: readonly string[], previous: string | null, random = Math.random): string | null {
  const others = phrases.filter((phrase) => phrase !== previous);
  const pool = others.length === 0 ? phrases : others;
  return pool[Math.floor(random() * pool.length)] ?? null;
}

export function fitCount(widths: readonly number[], more: number, room: number): number {
  if (widths.reduce((sum, width) => sum + width, 0) <= room) return widths.length;
  let used = more;
  let count = 0;
  for (const width of widths) {
    if (used + width > room) break;
    used += width;
    count += 1;
  }
  return Math.min(widths.length, Math.max(1, count));
}

function usePhrase(phrases: readonly string[], key: string | null): string | null {
  const [state, setState] = useState<{ key: string | null; phrase: string | null }>({ key: null, phrase: null });
  let current = state;
  if (state.key !== key) {
    current = { key, phrase: key === null || (state.key === goingKey && state.phrase !== null) ? state.phrase : pickPhrase(phrases, state.phrase) };
    setState(current);
  }
  useEffect(() => {
    if (key === null) return;
    const timer = setInterval(() => setState((before) => ({ key: before.key, phrase: pickPhrase(phrases, before.phrase) })), phraseMs);
    return () => clearInterval(timer);
  }, [key, phrases]);
  return key === null || phrases.length === 0 ? null : current.phrase;
}

const timeClass = 'flex-none font-mono text-xs text-faint tabular-nums';

const facts = 'flex min-w-0 flex-1 items-baseline gap-2';

const kindNames: Record<BackgroundKind, string> = { shell: 'Shell', agent: 'Subagent', workflow: 'Workflow', monitor: 'Monitor', loop: 'Loop', task: 'Task' };

const taskCount = (count: number): string => (count === 1 ? '1 background task' : `${count} background tasks`);

function Since({ from, now, testId }: { from: number | null; now: number; testId: string }) {
  if (from === null) return null;
  return (
    <span data-testid={testId} className={timeClass}>
      {formatDuration(Math.max(0, now - from))}
    </span>
  );
}

function Names({ tasks }: { tasks: readonly ChatBackgroundTask[] }) {
  const box = useRef<HTMLSpanElement>(null);
  const probe = useRef<HTMLSpanElement>(null);
  const [shown, setShown] = useState(tasks.length);
  const titles = tasks.map((task) => oneLine(task.title));
  const key = JSON.stringify(titles);
  useLayoutEffect(() => {
    const element = box.current;
    const parts = probe.current;
    if (element === null || parts === null) return;
    const fit = (): void => {
      const widths = [...parts.children].map((part) => part.getBoundingClientRect().width);
      const more = widths.pop() ?? 0;
      setShown(fitCount(widths, more, element.getBoundingClientRect().width));
    };
    fit();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(fit);
    observer.observe(element);
    return () => observer.disconnect();
  }, [key]);
  const rest = titles.length - Math.min(shown, titles.length);
  return (
    <span ref={box} className="relative flex min-w-0 flex-1 overflow-hidden">
      <span ref={probe} aria-hidden="true" className="invisible absolute top-0 left-0 flex whitespace-pre">
        {titles.map((title, index) => (
          <span key={index}>{`${index > 0 ? ' · ' : ''}${title}`}</span>
        ))}
        <span>{` · +${titles.length}`}</span>
      </span>
      <span data-testid="activity-names" className="min-w-0 truncate whitespace-pre text-muted">
        {titles.slice(0, titles.length - rest).join(' · ')}
      </span>
      {rest > 0 && <span className="flex-none whitespace-pre text-faint">{` · +${rest}`}</span>}
    </span>
  );
}

function BackgroundList({ tasks, now, actions, onClose, list }: { tasks: readonly ChatBackgroundTask[]; now: number; actions: TaskActions; onClose(): void; list: RefObject<HTMLDivElement | null> }) {
  const rows = (
    <ul className="flex flex-col">
      {tasks.map((task) => (
        <li key={task.id} data-testid="background-task" className="flex min-w-0 items-center gap-2 rounded-[3px] px-2 py-1.5 hover:bg-hover">
          <button
            type="button"
            title={task.toolUseId === null ? 'Show the Background tasks part of the Session rail' : 'Go to the tool call in the chat'}
            onClick={() => {
              onClose();
              actions.open(task);
            }}
            className="flex min-w-0 flex-1 flex-col gap-0.5 text-left"
          >
            <span className="flex min-w-0 items-center gap-2">
              <span className="chip flex-none text-muted">{kindNames[task.kind]}</span>
              <span title={task.title} className="min-w-0 flex-1 truncate text-text">{oneLine(task.title)}</span>
              <Since from={task.startedAt} now={now} testId="background-task-time" />
            </span>
            {task.line !== null && <span className="truncate font-mono text-xs text-faint">{oneLine(task.line)}</span>}
          </button>
          {task.stoppable && actions.stop !== undefined && (
            <BusyButton busyText="Stopping…" className="btn btn-secondary h-7 flex-none" onClick={() => actions.stop?.(task)}>
              Stop
            </BusyButton>
          )}
        </li>
      ))}
    </ul>
  );
  if (usePhone())
    return (
      <Sheet label="Background tasks" title={taskCount(tasks.length)} onClose={onClose}>
        {rows}
      </Sheet>
    );
  return (
    <div ref={list} role="dialog" aria-label="Background tasks" className="absolute right-0 bottom-full left-0 z-30 mb-1 flex max-h-[50vh] flex-col overflow-y-auto rounded-[3px] border border-line2 bg-raised p-1 text-base shadow-(--shadow-float)">
      {rows}
    </div>
  );
}

export function ActivityLine({ state, phrases, background = [], actions = { open: () => {} }, video = null }: { state: ActivityState | null; phrases: readonly string[]; background?: readonly ChatBackgroundTask[]; actions?: TaskActions; video?: VideoName | null }) {
  const phrase = usePhrase(phrases, state?.kind === 'turn' && !state.compacting ? state.key : null);
  const now = useNow(state !== null);
  const [listOpen, setListOpen] = useState(false);
  const open = listOpen && background.length > 0;
  const frameRef = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const phone = usePhone();
  usePopup(open && !phone ? () => setListOpen(false) : null, () => [frameRef.current, list.current]);
  if (state === null) return null;
  const ring = <Spinner className="size-3" />;
  const frame = 'mb-2 flex h-8 w-full min-w-0 items-center gap-2 rounded-[3px] border border-line bg-field px-3 text-base leading-[18px] text-muted';
  const toggle = (): void => setListOpen(!open);
  const popup = open && <BackgroundList tasks={background} now={now} actions={actions} onClose={() => setListOpen(false)} list={list} />;
  const chip =
    background.length > 0 ? (
      <button type="button" data-testid="activity-tasks" aria-expanded={open} title={`${taskCount(background.length)} run`} onClick={toggle} className="chip flex-none text-muted hover:text-text">
        {background.length === 1 ? '+1 task' : `+${background.length} tasks`}
      </button>
    ) : null;
  const wrap = (line: ReactNode) => (
    <div ref={frameRef} className="relative">
      {popup}
      {video !== null && (
        <div data-testid="thinking-video-block" className="glyph-water-late relative mb-1 h-[200px] overflow-hidden rounded-[3px] border border-line">
          <VideoSwap clip={video} block />
        </div>
      )}
      {line}
    </div>
  );
  if (state.kind === 'background') {
    const text = `${taskCount(background.length)}:`;
    return wrap(
      <button type="button" data-testid="activity-line" data-state="background" aria-expanded={open} title={`${text} ${background.map((task) => task.title).join(' · ')}`} onClick={toggle} className={`${frame} text-left hover:border-line2`}>
        {ring}
        <span data-testid="activity-text" className="flex-none text-text">
          {text}
        </span>
        <Names tasks={background} />
      </button>,
    );
  }

  const tokens = state.tokens === null || state.tokens === 0 ? null : (
    <span data-testid="activity-tokens" className={timeClass}>
      {state.tokens === 1 ? '1 token' : `${formatTokens(state.tokens)} tokens`}
    </span>
  );
  const turnTime = <Since from={state.started} now={now} testId="activity-turn-time" />;
  if (state.compacting)
    return wrap(
      <div data-testid="activity-line" data-state="compacting" className={frame}>
        {ring}
        <span className={facts}>
          <b className="min-w-0 flex-1 truncate font-semibold text-text">Compacting the conversation…</b>
          {turnTime}
          {tokens}
        </span>
        {chip}
      </div>,
    );
  const activity = state.hook?.since != null && now - state.hook.since >= longHookMs ? state.hook : state.activity;
  const text = activity?.text ?? 'Waiting for Claude';
  if (phone) return wrap(<ActivityRow start={ring} text={activity === null && phrase !== null ? null : oneLine(text)} phrase={phrase} end={<>{turnTime}{chip}</>} />);
  const action = (
    <span className="flex min-w-0 flex-[1_1_auto] items-baseline gap-2">
      <span data-testid="activity-text" className={`min-w-0 truncate ${activity === null ? 'text-faint' : 'text-text'}`}>
        {oneLine(text)}
      </span>
      <Since from={activity?.since ?? null} now={now} testId="activity-time" />
    </span>
  );
  return wrap(
    <div data-testid="activity-line" data-state="turn" data-hover={text} className={frame}>
      {ring}
      <span className={facts}>
        {phrase !== null && (
          <b data-testid="activity-phrase" className="min-w-0 shrink-[1000] truncate font-semibold text-text">
            {`${phrase}…`}
          </b>
        )}
        {phrase === null ? (
          <>
            {action}
            {turnTime}
          </>
        ) : (
          <>
            {turnTime}
            {action}
          </>
        )}
        {tokens}
      </span>
      {chip}
    </div>,
  );
}
