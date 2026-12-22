import { startTransition, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { finalReplyTarget, endTarget, type ChatHeader as Header, type ChatLive, type ChatRow, type ChatSidePath, type ChatTask, type ChatTurn, type OpenAt, type OpenQuestion } from '@harness/protocol/chat';
import type { ForkStart } from '@harness/protocol/launch';
import type { ChatRendererSpec, TurnEndItemSpec } from '@harness/extension-api';
import { defaultActivityPhrases, TranscriptView as TranscriptViewSchema, type ThinkingVideo as VideoPlace, type TranscriptView, type VideoFit } from '@harness/protocol/settings';
import { Icon } from '../icons.tsx';
import { AskLine } from './AskLine.tsx';
import { askMark, askPlace } from './askMark.ts';
import { AskPulse } from './AskPulse.tsx';
import { ChatContext, type FileActions, type SignInActions } from './context.ts';
import { formatStart, originText } from './format.ts';
import { useChat, type ChatLink } from './link.ts';
import { noSends, type SentRow } from './sends.ts';
import { Prompt } from './Prompt.tsx';
import { Child, Command, Compaction, ForkHere, ForkMark, Forks, Gap, Hooks, Interrupt, KeepWarm, Message, Notice, Report, Shell } from './rows.tsx';
import { foldsOf, foldTable, useFocusFold, useFold } from './folds.ts';
import { useKeyPart } from '../keys.tsx';
import { zoomOf } from '../float.ts';
import { stamp } from '@harness/protocol/when';
import { Turn } from './Turn.tsx';
import { WarmSwitch } from './WarmSwitch.tsx';
import { SideQuestion } from './SideQuestion.tsx';
import { TaskList } from './TaskList.tsx';
import { rendersTool } from './renderers.tsx';
import { ActivityLine, activityState, videoOf, type TaskActions } from './Activity.tsx';
import { FindBar, useFindMarks, useFinder } from './Find.tsx';
import { Wait } from '../Wait.tsx';
import { GlyphWater, VideoSwap } from '../GlyphWater.tsx';
import { LocalNotices, noticeAnchors, placeNotices, type Notice as LocalNotice, type PlacedNotices } from './LocalNotices.tsx';
import type { MenuCommand } from '../SlashMenu.tsx';

const latestAfter = 500;
const scrollSaveMs = 400;
const jumpMargin = 16;
const pinMs = 2000;
const glideMs = 450;
const lineStep = 40;
const upInputMs = 500;
const upKeys = new Set(['PageUp', 'ArrowUp', 'Home']);
const views = TranscriptViewSchema.options;
const takenFinds = new Set<number>();
const firstRows = 32;
const rowsAbove = 4;
const wholeMs = 40;
const heldMs = 400;
const warmMs = 400;

type Held = { nodes: HTMLElement[]; top: number; column: string; header: Header | null; view: TranscriptView };

let leaving: Held | null = null;

function HeldChat({ held }: { held: Held }) {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => box.current?.replaceChildren(...held.nodes), [held]);
  return (
    <div aria-hidden="true" inert data-testid="held-chat" className="absolute inset-0 overflow-hidden px-6">
      <div ref={box} style={{ marginTop: held.top }} className={`mx-auto flex ${held.column} flex-col gap-4`} />
    </div>
  );
}

const startingTurn: ChatTurn = {
  kind: 'turn',
  id: 'starting-turn',
  work: [],
  counts: { tools: 0, subagents: 0, thinking: 0, thinkingMs: 0, errors: 0 },
  reply: '',
  end: null,
  ms: null,
  started: null,
  model: null,
  finished: null,
  outputTokens: null,
};

const nameOf = (view: TranscriptView): string => view.charAt(0).toUpperCase() + view.slice(1);

function ViewSwitch({ view, onView }: { view: TranscriptView; onView(view: TranscriptView): void }) {
  return (
    <>
    <button
      type="button"
      data-testid="view-next"
      aria-label={`Transcript view: ${nameOf(view)}`}
      title={`The view is ${nameOf(view)}. Click for the next view (Ctrl+O).`}
      onClick={() => onView(views[(views.indexOf(view) + 1) % views.length] ?? 'normal')}
      className="hidden h-7 items-center rounded-[3px] border border-line2 bg-raised px-2.5 text-xs text-text @max-[520px]:flex"
    >
      {nameOf(view)}
    </button>
    <div role="group" aria-label="Transcript view" className="flex h-7 overflow-hidden rounded-[3px] border border-line2 @max-[520px]:hidden">
      {views.map((item) => (
        <button
          key={item}
          type="button"
          aria-pressed={item === view}
          onClick={() => onView(item)}
          className={`px-2.5 text-xs ${item === view ? 'bg-raised text-text shadow-[inset_0_-2px_0_var(--acc)]' : 'text-faint'}`}
        >
          {nameOf(item)}
        </button>
      ))}
    </div>
    </>
  );
}

function ChatHeader({ header, view, onView, onFind, onBranch, items }: { header: Header | null; view: TranscriptView; onView(view: TranscriptView): void; onFind(): void; onBranch?: (() => void) | undefined; items?: ReactNode }) {
  return (
    <header data-testid="chat-header" className="flex h-12 flex-none items-center gap-2 border-b border-line pr-3 pl-[18px] text-[13px] text-muted">
      {header?.project != null && (
        <>
          <Icon name="folder" className="size-3.5 text-faint" />
          <b className="truncate font-semibold text-text" title={header.project.path}>
            {header.project.name}
          </b>
        </>
      )}
      {header?.branch != null && (
        <>
          <span className="text-faint">/</span>
          {onBranch === undefined ? (
            <>
              <Icon name="branch" className="size-3.5 text-faint" />
              <span className="truncate">{header.branch}</span>
            </>
          ) : (
            <button type="button" title="Open in Git" onClick={onBranch} className="flex min-w-0 items-center gap-2 rounded-[3px] hover:text-text">
              <Icon name="branch" className="size-3.5 text-faint" />
              <span className="truncate">{header.branch}</span>
            </button>
          )}
        </>
      )}
      <div data-testid="chat-header-items" className="ml-auto flex flex-none items-center gap-1.5">
        {header !== null && <ViewSwitch view={view} onView={onView} />}
        {header !== null && (
          <button type="button" aria-label="Find" title="Find (Ctrl+F)" onClick={onFind} className="flex size-7 items-center justify-center rounded-[3px] text-faint hover:bg-hover hover:text-text">
            <Icon name="search" className="size-3.5" />
          </button>
        )}
        {items}
      </div>
    </header>
  );
}

function FirstRow({ header }: { header: Header }) {
  const parts = ['Session start', ...(header.start === null ? [] : [formatStart(header.start)]), originText(header.origin, header.version)];
  return (
    <p data-testid="first-row" className="self-center font-mono text-[11.5px] text-faint">
      {parts.join(' · ')}
    </p>
  );
}

export function lastErrorNotice(rows: readonly ChatRow[]): string | null {
  for (const row of rows.toReversed()) {
    if (row.kind === 'prompt') return null;
    if (row.kind === 'notice' && row.tone === 'error') return row.id;
    const notice = row.kind === 'turn' ? row.work.findLast((item) => item.kind === 'notice' && item.tone === 'error') : undefined;
    if (notice !== undefined) return notice.id;
  }
  return null;
}

const rowShown = (row: ChatRow, view: TranscriptView): boolean => row.kind !== 'line' && (row.kind !== 'hooks' || foldTable[view].hooks) && (row.kind !== 'warm-switch' || view === 'verbose') && (row.kind !== 'side-question' || row.turn === null);

const shownRows = (rows: readonly ChatRow[], view: TranscriptView): ChatRow[] => rows.filter((row) => rowShown(row, view));

const noNotices: readonly LocalNotice[] = [];

function SidePath({ row }: { row: ChatSidePath }) {
  const { view } = useContext(ChatContext);
  const [open, setOpen] = useFold('side-path', row.id);
  useFocusFold(row.id, setOpen);
  return (
    <div data-testid="side-path" className="rounded-[3px] border border-dashed border-line2">
      <div className="flex h-9 items-center gap-2 px-3 text-[12.5px] text-muted">
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex min-w-0 flex-1 items-center gap-2 text-left">
          <Icon name="rewind" className="size-3.5 text-faint" />
          <span className="truncate">{`Side path · ${row.count} message${row.count === 1 ? '' : 's'} that a rewind left${row.time === null ? '' : ` at ${stamp(row.time)}`}`}</span>
          <Icon name="down" className={`ml-auto size-3 text-faint transition-transform ${open ? 'rotate-180' : ''}`} />
        </button>
        <span data-testid="fork-place" className="contents" />
      </div>
      {open && (
        <div className="flex flex-col gap-2.5 border-t border-dashed border-line2 px-3.5 py-3 opacity-55">
          {shownRows(row.rows, view).map((item) => (
            <div key={item.id} data-row={item.id} className="flex min-w-0 flex-col">
              <Row row={item} live={false} overlay={null} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function Row({ row, live, overlay, inside }: { row: ChatRow; live: boolean; overlay: ChatLive | null; inside?: ReactNode }) {
  switch (row.kind) {
    case 'prompt':
      return <Prompt prompt={row} />;
    case 'turn':
      return <Turn turn={row} live={live} overlay={overlay} inside={inside} />;
    case 'command':
      return <Command row={row} />;
    case 'shell':
      return <Shell row={row} />;
    case 'report':
      return <Report item={row} />;
    case 'message':
      return <Message item={row} />;
    case 'child':
      return <Child item={row} />;
    case 'notice':
      return <Notice item={row} />;
    case 'interrupt':
      return <Interrupt item={row} />;
    case 'compaction':
      return <Compaction item={row} />;
    case 'gap':
      return <Gap row={row} />;
    case 'side-path':
      return <SidePath row={row} />;
    case 'hooks':
      return <Hooks item={row} />;
    case 'fork-mark':
      return <ForkMark row={row} />;
    case 'forks':
      return <Forks row={row} />;
    case 'keep-warm':
      return <KeepWarm row={row} />;
    case 'warm-switch':
      return <WarmSwitch row={row} />;
    case 'side-question':
      return <SideQuestion row={row} />;
    default:
      return null;
  }
}

export function ChatView({
  link,
  sessionId,
  footer,
  banner,
  cover,
  tail,
  notices = noNotices,
  onNotice,
  replies,
  headerItems,
  strip,
  compact = false,
  onOpenSession = () => {},
  onSessionMenu,
  onFork,
  onRewind,
  onStop,
  onBranch,
  onTasks,
  onMarkRead,
  sends = noSends,
  onSent,
  cut = false,
  find,
  renderers = [],
  turnEnds,
  onTurnDiff,
  files,
  signIn,
  phrases = defaultActivityPhrases,
  thinkingVideo = 'off',
  thinkingVideoFit = 'fill',
  agentsVideo = false,
  wrap = true,
  commands,
}: {
  link: Pick<ChatLink, 'watch' | 'output' | 'scroll' | 'view'> & Partial<Pick<ChatLink, 'closeAsk' | 'detail' | 'last' | 'keep' | 'leave' | 'knownOutput' | 'knownDetail'>>;
  renderers?: readonly ChatRendererSpec[];
  turnEnds?: ReadonlyArray<TurnEndItemSpec & { extension: string }>;
  onTurnDiff?: (turn: string) => void;
  sessionId: string;
  footer?: ReactNode;
  banner?: ReactNode;
  cover?: ReactNode;
  tail?: ReactNode;
  notices?: readonly LocalNotice[];
  onNotice?: (sessionId: string, id: number) => void;
  replies?: { current: string[] };
  headerItems?: ReactNode;
  strip?: (tasks: readonly ChatTask[]) => ReactNode;
  compact?: boolean;
  onOpenSession?: (sessionId: string, options?: { newTab?: boolean; at?: OpenAt }) => void;
  onSessionMenu?: (sessionId: string, at: { x: number; y: number }) => void;
  onFork?: (start: ForkStart, newTab: boolean) => void;
  onRewind?: (promptId: string) => void;
  onStop?: () => void;
  onBranch?: () => void;
  onTasks?: { show(): void; stop(taskId: string): Promise<unknown> };
  onMarkRead?: () => void;
  sends?: readonly SentRow[];
  onSent?: (ids: readonly string[]) => void;
  cut?: boolean;
  find?: { query: string; id: number } | undefined;
  files?: FileActions;
  signIn?: SignInActions;
  phrases?: readonly string[];
  thinkingVideo?: VideoPlace;
  thinkingVideoFit?: VideoFit;
  agentsVideo?: boolean;
  wrap?: boolean;
  commands?: readonly MenuCommand[];
}) {
  const { chat, jumping, jumpLate, load, find: findHits, jump } = useChat(link, sessionId);
  const errorNotice = useMemo(() => (chat === undefined ? null : lastErrorNotice(chat.order.flatMap((id) => chat.rows.get(id) ?? []))), [chat]);
  const focus = chat?.focus ?? null;
  const asked = chat?.asked ?? null;
  const askShown = useRef<OpenQuestion | null>(null);
  const askFocused = focus !== null && askShown.current !== null && focus.mark === askMark(askShown.current) ? askShown.current : null;
  const [marked, setMarked] = useState<{ ask: OpenQuestion; run: number } | null>(null);
  const [held, setHeld] = useState<Held | null>(null);
  const [waited, setWaited] = useState(false);
  const [whole, setWhole] = useState(false);
  const view = chat?.view ?? held?.view ?? 'normal';
  const [askedView, setAskedView] = useState<TranscriptView | null>(null);
  const viewAsk = useRef(0);
  const drawn = useRef<{ view: TranscriptView; whole: boolean } | null>(null);
  const reading = useRef<{ element: HTMLElement; top: number } | null>(null);
  const column = chat?.width === 'full' ? 'max-w-none' : 'max-w-[800px]';
  const topRows = (): HTMLElement[] => (content.current === null ? [] : [...content.current.querySelectorAll<HTMLElement>(':scope > [data-row]')]);
  const finder = useFinder(
    findHits,
    jump,
    () => prompt.current?.(),
    sessionId,
    (row) => {
      const at = topRows().findIndex((item) => item.dataset.row === row);
      return at < 0 ? null : at;
    },
    () => {
      const top = scroller.current?.getBoundingClientRect().top ?? 0;
      return topRows().find((item) => item.getBoundingClientRect().bottom > top)?.dataset.row ?? null;
    },
    () => scroller.current,
  );
  const session = useKeyPart('Session view', {
    'chat.view': () => askView(views[(views.indexOf(askedView ?? view) + 1) % views.length] ?? 'normal'),
    'chat.find': () => finder.show(),
    'chat.findNext': () => finder.step(1),
    'chat.findPrevious': () => finder.step(-1),
    'chat.nextFinalReply': () => jumpToFinalReply('next'),
    'chat.previousFinalReply': () => jumpToFinalReply('previous'),
  });
  const scrollKeys = useKeyPart('Chat view', {
    'chat.lineUp': () => scrollBy(-lineStep),
    'chat.lineDown': () => scrollBy(lineStep),
    'chat.pageUp': (event) => pageBy(event, -1),
    'chat.pageDown': (event) => pageBy(event, 1),
    'chat.stop': (event) => (onStop === undefined || editable(event) ? false : onStop()),
    'chat.selectAll': (event) => {
      if (editable(event) || content.current === null) return false;
      document.getSelection()?.selectAllChildren(content.current);
    },
    'chat.toBox': toBox,
  });
  const scroller = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const prompt = useRef<(() => void) | null>(null);
  const drop = useRef<((files: File[]) => void) | null>(null);
  const dragDepth = useRef(0);
  const [dragging, setDragging] = useState(false);
  const callbacks = useRef({ onOpenSession, onSessionMenu, onFork, onRewind, onTurnDiff, onTasks });
  callbacks.current = { onOpenSession, onSessionMenu, onFork, onRewind, onTurnDiff, onTasks };
  const stable = useMemo(
    () => ({
      openSession: (id: string, options?: { newTab?: boolean; at?: OpenAt }) => callbacks.current.onOpenSession(id, options),
      sessionMenu: (id: string, at: { x: number; y: number }) => callbacks.current.onSessionMenu?.(id, at),
      fork: (start: ForkStart, newTab: boolean) => callbacks.current.onFork?.(start, newTab),
      rewind: (promptId: string) => callbacks.current.onRewind?.(promptId),
      turnDiff: (turn: string) => callbacks.current.onTurnDiff?.(turn),
      detail: (toolUseId: string) => link.detail?.(sessionId, toolUseId) ?? Promise.resolve(null),
      output: (toolUseId: string) => link.output(sessionId, toolUseId),
      known: { output: (toolUseId: string) => link.knownOutput?.(sessionId, toolUseId), detail: (toolUseId: string) => link.knownDetail?.(sessionId, toolUseId) },
    }),
    [link, sessionId],
  );
  const actions = useMemo(
    () => ({
      output: stable.output,
      known: stable.known,
      openSession: stable.openSession,
      load,
      focus,
      view,
      prompt,
      drop,
      page: (direction: number) => scrollBy(direction * pageStep()),
      ...(onRewind === undefined ? {} : { rewind: stable.rewind }),
      ...(onSessionMenu === undefined ? {} : { sessionMenu: stable.sessionMenu }),
      ...(onFork === undefined ? {} : { fork: stable.fork }),
      sessionId,
      renderers,
      ...(turnEnds === undefined ? {} : { turnEnds }),
      ...(onTurnDiff === undefined ? {} : { turnDiff: stable.turnDiff }),
      ...(link.detail === undefined ? {} : { detail: stable.detail }),
      ...(files === undefined ? {} : { files }),
      ...(signIn === undefined ? {} : { signIn }),
      ...(onMarkRead === undefined || errorNotice === null ? {} : { markRead: { notice: errorNotice, run: onMarkRead } }),
      folds: foldsOf(link),
      ...(commands === undefined ? {} : { commands }),
    }),
    [link, stable, sessionId, onSessionMenu === undefined, onFork === undefined, onRewind === undefined, load, focus, view, renderers, turnEnds, onTurnDiff === undefined, files, signIn, onMarkRead, errorNotice, commands],
  );
  const taskActions = useMemo<TaskActions>(
    () => ({
      open: (task) => (task.toolUseId === null ? callbacks.current.onTasks?.show() : jump(`item:${task.toolUseId}`)),
      ...(onTasks === undefined ? {} : { stop: (task) => callbacks.current.onTasks?.stop(task.id) ?? Promise.resolve() }),
    }),
    [link, sessionId, onTasks === undefined],
  );
  const atEnd = useRef(true);
  const lastTop = useRef(0);
  const upInput = useRef(Number.NEGATIVE_INFINITY);
  const focused = useRef<number | null>(null);
  const unpin = useRef<() => void>(() => {});
  const jumpTarget = useRef<(() => Pick<Element, 'getBoundingClientRect'> | null) | null>(null);
  const pinnedFocus = useRef<number | null>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [latest, setLatest] = useState(false);
  const listed: ChatRow[] = [...(chat === undefined ? [] : chat.order.flatMap((id) => chat.rows.get(id) ?? [])), ...sends.filter((row) => chat?.rows.has(row.id) !== true)];
  const overlay = chat?.live ?? null;
  const starting = overlay !== null && listed.findLast((row) => row.kind !== 'hooks' && row.kind !== 'warm-switch' && row.kind !== 'side-question')?.kind !== 'turn';
  const rows = starting ? [...listed, startingTurn] : listed;
  if (replies !== undefined) replies.current = listed.flatMap((row) => (row.kind === 'turn' && row.reply !== '' ? [row.reply] : []));
  const lastTurn = rows.findLast((row) => row.kind === 'turn');
  const liveId = !cut && lastTurn?.kind === 'turn' && lastTurn.end === null ? lastTurn.id : null;
  const open = lastTurn?.kind === 'turn' && lastTurn.id === liveId && lastTurn.reply === '' && (overlay?.reply ?? '') === '' ? liveId : null;
  const shown = (list: readonly LocalNotice[]): LocalNotice[] => list.filter((item) => view !== 'verbose' || item.warm !== true);
  const placed = [
    ...placeNotices(listed, notices, noticeAnchors, chat !== undefined && !starting, open, (row) => rowShown(row, view)).flatMap((item): Array<PlacedNotices<ChatRow>> => {
      if ('notices' in item) return shown(item.notices).length === 0 ? [] : [{ ...item, notices: shown(item.notices) }];
      const { inside, ...rest } = item;
      return [inside === undefined || shown(inside).length === 0 ? rest : { ...rest, inside: shown(inside) }];
    }),
    ...(starting ? [{ row: startingTurn }] : []),
  ];
  const sideIn = Map.groupBy(listed.filter((row) => row.kind === 'side-question' && row.turn !== null), (row) => (row.kind === 'side-question' ? row.turn : null));
  const noticeBox = (list: LocalNotice[], key?: string): ReactNode => <LocalNotices key={key} notices={list} {...(onNotice === undefined ? {} : { onAction: (id: number) => onNotice(sessionId, id) })} />;
  const insideOf = (id: string, list: LocalNotice[] | undefined): ReactNode =>
    list === undefined && !sideIn.has(id) ? undefined : (
      <>
        {sideIn.get(id)?.map((side) => <Row key={side.id} row={side} live={false} overlay={null} />)}
        {list !== undefined && noticeBox(list)}
      </>
    );
  const endLoaded = rows.at(-1)?.kind !== 'gap';
  const focusAt = focus === null ? -1 : placed.findIndex((item) => 'row' in item && item.row.id === focus.row);
  const from = whole || placed.length <= firstRows ? 0 : focusAt < 0 ? placed.length - firstRows : Math.max(0, focusAt - rowsAbove);
  const listedRows = whole ? placed : placed.slice(from, from + firstRows);
  const activity = chat === undefined ? null : activityState(lastTurn?.kind === 'turn' && lastTurn.id === liveId ? lastTurn : overlay === null ? null : startingTurn, overlay, chat.tasks, chat.background);
  const agentsRun = chat !== undefined && (chat.background.some((task) => task.kind === 'agent') || (lastTurn?.kind === 'turn' && lastTurn.id === liveId && lastTurn.agents?.some((agent) => agent.state === 'running') === true));
  const video = videoOf(thinkingVideo, agentsVideo, activity, agentsRun);
  const videoBehind = video?.place === 'background';

  if (chat !== undefined && drawn.current !== null && (drawn.current.view !== view || drawn.current.whole !== whole)) reading.current = readingPlace();

  function readingPlace(): { element: HTMLElement; top: number } | null {
    const element = scroller.current;
    if (element === null) return null;
    const { top } = element.getBoundingClientRect();
    const inView = (item: HTMLElement): boolean => item.getBoundingClientRect().bottom > top + 1;
    const row = topRows().find(inView);
    const part = row === undefined ? undefined : ([...row.querySelectorAll<HTMLElement>('[data-testid="reply"] > .markdown > *, [data-testid="for-you"], [data-testid="tool-call"], [data-testid="note"], [data-find]')].find((item) => inView(item) && item.getBoundingClientRect().top < top + element.clientHeight) ?? row);
    return part === undefined ? null : { element: part, top: (part.getBoundingClientRect().top - top) / zoomOf(element) };
  }

  function look(): Held | null {
    const element = scroller.current;
    if (chat === undefined || element === null || content.current === null) return null;
    const box = element.getBoundingClientRect();
    const nodes = [...content.current.children].filter((item): item is HTMLElement => {
      const { top, bottom } = item.getBoundingClientRect();
      return item instanceof HTMLElement && bottom > box.top && top < box.bottom;
    });
    const first = nodes[0];
    return first === undefined ? null : { nodes, top: (first.getBoundingClientRect().top - box.top) / zoomOf(element), column, header: chat.header, view };
  }

  function warm(next: TranscriptView): Array<Promise<unknown>> {
    const element = scroller.current;
    if (next === 'normal' || chat === undefined || element === null) return [];
    const box = element.getBoundingClientRect();
    const near = new Set(topRows().flatMap((item) => (item.getBoundingClientRect().bottom > box.top - box.height && item.getBoundingClientRect().top < box.bottom + box.height ? [item.dataset.row] : [])));
    const calls = listed.flatMap((row) => (row.kind === 'turn' && near.has(row.id) ? row.work.flatMap((item) => (item.kind === 'tool' && item.activity === undefined ? [item] : [])) : []));
    return calls.flatMap((call) => [
      ...(next === 'verbose' && call.subagent === null && call.errorText === null && call.refused === undefined && link.knownOutput !== undefined && link.knownOutput(sessionId, call.id) === undefined ? [link.output(sessionId, call.id)] : []),
      ...(link.detail !== undefined && link.knownDetail?.(sessionId, call.id) === undefined && renderers.some((renderer) => renderer.detail !== false && rendersTool(renderer, call.name)) ? [link.detail(sessionId, call.id)] : []),
    ]);
  }

  function askView(next: TranscriptView): void {
    const ask = ++viewAsk.current;
    const send = (): void => {
      if (ask === viewAsk.current) link.view(sessionId, next);
    };
    const waits = warm(next);
    setAskedView(next);
    if (waits.length === 0) return send();
    void Promise.race([Promise.allSettled(waits), new Promise((resolve) => setTimeout(resolve, warmMs))]).then(send);
  }

  function pin(target: () => Pick<Element, 'getBoundingClientRect'> | null, gap: number, { glide = false, jumps = false } = {}): void {
    const element = scroller.current;
    const box = content.current;
    unpin.current();
    if (element === null || box === null) return;
    if (jumps) jumpTarget.current = target;
    let height = box.offsetHeight;
    let pinned = element.scrollTop;
    let rest = 0;
    let frame = 0;
    const distance = (): number | null => {
      const item = target();
      return item === null ? null : (item.getBoundingClientRect().top - element.getBoundingClientRect().top) / zoomOf(element) + gap;
    };
    const place = (): void => {
      const far = distance();
      if (far === null) return;
      if (Math.abs(far - rest) >= 1) element.scrollTop += far - rest;
      pinned = element.scrollTop;
    };
    if (glide) {
      const far = distance() ?? 0;
      const start = Math.sign(far) * Math.min(Math.abs(far), element.clientHeight / 2);
      const from = performance.now();
      const step = (now: number): void => {
        const part = Math.min(1, Math.max(0, now - from) / glideMs);
        rest = start * (part < 0.5 ? 1 - 4 * part ** 3 : 4 * (1 - part) ** 3);
        place();
        if (part < 1) frame = requestAnimationFrame(step);
      };
      rest = start;
      frame = requestAnimationFrame(step);
    }
    place();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      if (box.offsetHeight === height) return;
      height = box.offsetHeight;
      place();
    });
    observer.observe(box);
    const inputs = ['wheel', 'pointerdown', 'keydown', 'touchstart'] as const;
    const moved = (): void => {
      if (box.offsetHeight === height && Math.abs(element.scrollTop - pinned) > 1) release();
    };
    const release = (): void => {
      jumpTarget.current = null;
      observer.disconnect();
      cancelAnimationFrame(frame);
      clearTimeout(stop);
      for (const input of inputs) element.removeEventListener(input, release);
      element.removeEventListener('scroll', moved);
    };
    const stop = setTimeout(release, pinMs);
    for (const input of inputs) element.addEventListener(input, release, { passive: true });
    element.addEventListener('scroll', moved, { passive: true });
    unpin.current = release;
  }

  function measure(): void {
    const element = scroller.current;
    if (element === null) return;
    const bar = `${element.offsetWidth - element.clientWidth}px`;
    const view = element.closest<HTMLElement>('[data-chat-view]');
    if (view !== null && view.style.getPropertyValue('--chat-bar') !== bar) view.style.setProperty('--chat-bar', bar);
    const distance = element.scrollHeight - element.scrollTop - element.clientHeight;
    const up = element.scrollTop < lastTop.current - 1;
    lastTop.current = element.scrollTop;
    atEnd.current = endLoaded && (distance < 2 || (atEnd.current && !up));
    setLatest(distance > latestAfter || !endLoaded);
  }

  function placeNow(): { row: string; offset: number } | null {
    const element = scroller.current;
    if (element === null || atEnd.current) return null;
    const top = element.getBoundingClientRect().top;
    const first = topRows().find((row) => row.getBoundingClientRect().bottom > top);
    return first?.dataset.row === undefined ? null : { row: first.dataset.row, offset: (top - first.getBoundingClientRect().top) / zoomOf(element) };
  }

  function save(): void {
    const place = placeNow();
    link.scroll(sessionId, place?.row ?? null, place?.offset ?? 0);
  }

  function onScroll(): void {
    measure();
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      saveTimer.current = undefined;
      save();
    }, scrollSaveMs);
  }

  function scrollBy(distance: number): void {
    const element = scroller.current;
    unpin.current();
    if (distance < 0) upInput.current = performance.now();
    if (element !== null) element.scrollTop += distance;
  }

  function editable(event: Event): boolean {
    return (event.target as HTMLElement).closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])') !== null;
  }

  function pageBy(event: Event, direction: number): false | void {
    const space = event instanceof KeyboardEvent && event.key === ' ';
    if (space && (editable(event) || (event.target as HTMLElement).closest('button, a, [role="button"]') !== null)) return false;
    scrollBy(direction * pageStep());
  }

  function toBox(event: Event): false {
    if (!editable(event) && (document.getSelection()?.isCollapsed ?? true)) prompt.current?.();
    return false;
  }

  function jumpToFinalReply(direction: 'next' | 'previous'): void {
    const element = scroller.current;
    if (element === null || content.current === null) return;
    const top = element.getBoundingClientRect().top + jumpMargin + 1;
    const row = [...content.current.querySelectorAll<HTMLElement>(':scope > [data-row]')].find((item) => item.getBoundingClientRect().bottom > top);
    if (row?.dataset.row !== undefined) jump(finalReplyTarget(direction, row.dataset.row));
  }

  function pageStep(): number {
    return Math.max(lineStep, (scroller.current?.clientHeight ?? 0) * 0.9);
  }

  function toEnd(): void {
    const element = scroller.current;
    unpin.current();
    if (!endLoaded) jump(endTarget);
    atEnd.current = true;
    if (element !== null) element.scrollTop = element.scrollHeight;
  }

  const leave = (): void => {
    if (chat !== undefined) link.leave?.(sessionId, placeNow());
  };
  const late = useRef({ save, look, leave, measure });
  late.current = { save, look, leave, measure };

  useLayoutEffect(() => {
    if (chat === undefined) setHeld(leaving);
    leaving = null;
    return () => {
      const seen = late.current.look();
      late.current.leave();
      leaving = seen;
      setTimeout(() => {
        if (leaving === seen) leaving = null;
      });
      if (saveTimer.current === undefined) return;
      clearTimeout(saveTimer.current);
      late.current.save();
    };
  }, []);

  useEffect(() => {
    if (held === null) return;
    const timer = setTimeout(() => {
      setHeld(null);
      setWaited(true);
    }, heldMs);
    return () => clearTimeout(timer);
  }, [held]);

  useEffect(() => {
    if (chat === undefined) return;
    setHeld(null);
    const timer = setTimeout(() => startTransition(() => setWhole(true)), wholeMs);
    return () => clearTimeout(timer);
  }, [chat === undefined]);

  useEffect(() => setAskedView(null), [view]);

  useLayoutEffect(() => {
    if (sends.length > 0) toEnd();
  }, [sends.at(-1)?.id]);

  useEffect(() => {
    const done = sends.flatMap((row) => (chat?.rows.has(row.id) === true ? [row.id] : []));
    if (done.length > 0) onSent?.(done);
  }, [chat, sends, onSent]);

  useLayoutEffect(() => {
    const element = scroller.current;
    const place = reading.current;
    reading.current = null;
    if (chat !== undefined) drawn.current = { view, whole };
    if (focus !== null && focused.current !== focus.id && element !== null) {
      const row = element.querySelector<HTMLElement>(`[data-row="${CSS.escape(focus.row)}"]`);
      if (row !== null) {
        focused.current = focus.id;
        atEnd.current = false;
        if (askFocused === null) element.scrollTop += (row.getBoundingClientRect().top - element.getBoundingClientRect().top) / zoomOf(element) + (focus.offset ?? -jumpMargin);
      }
    } else if (atEnd.current && !(element !== null && performance.now() - upInput.current < upInputMs && element.scrollTop < lastTop.current - 1 && element.scrollHeight - element.scrollTop - element.clientHeight >= 2)) {
      toEnd();
    } else if (place !== null && !atEnd.current && (jumpTarget.current?.() ?? null) === null) {
      const row = place.element.closest<HTMLElement>('[data-row]')?.dataset.row ?? '';
      pin(() => (place.element.isConnected ? place.element : (element?.querySelector<HTMLElement>(`[data-row="${CSS.escape(row)}"]`) ?? null)), -place.top);
    }
    measure();
  }, [chat, whole]);

  useEffect(() => {
    const element = scroller.current;
    if (element === null || content.current === null || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      if (atEnd.current) element.scrollTop = element.scrollHeight;
      else late.current.measure();
    });
    observer.observe(element);
    observer.observe(content.current);
    const up = (): void => {
      upInput.current = performance.now();
    };
    const wheel = (event: WheelEvent): void => {
      if (event.deltaY < 0) up();
    };
    const key = (event: KeyboardEvent): void => {
      if (upKeys.has(event.key)) up();
    };
    const press = (event: PointerEvent): void => {
      if (event.target === element) up();
    };
    element.addEventListener('wheel', wheel, { passive: true });
    element.addEventListener('keydown', key);
    element.addEventListener('pointerdown', press);
    element.addEventListener('touchmove', up, { passive: true });
    return () => {
      observer.disconnect();
      element.removeEventListener('wheel', wheel);
      element.removeEventListener('keydown', key);
      element.removeEventListener('pointerdown', press);
      element.removeEventListener('touchmove', up);
    };
  }, []);

  useEffect(() => {
    if (focus === null || pinnedFocus.current === focus.id) return;
    pinnedFocus.current = focus.id;
    if (askFocused !== null) {
      setMarked({ ask: askFocused, run: focus.id });
      pin(() => askPlace(scroller.current, askFocused, jumpMargin), 0, { glide: !matchMedia('(prefers-reduced-motion: reduce)').matches, jumps: true });
      return () => unpin.current();
    }
    if (finder.open) return;
    const selector = focus.mark === undefined ? `[data-row="${CSS.escape(focus.row)}"]` : `[data-find="${CSS.escape(focus.mark)}"]`;
    pin(() => scroller.current?.querySelector<HTMLElement>(selector) ?? null, focus.mark === undefined ? (focus.offset ?? -jumpMargin) : -jumpMargin, { jumps: true });
    return () => unpin.current();
  }, [focus?.id, finder.open]);

  useFindMarks(scroller, finder, focus?.id ?? null, chat);

  useEffect(() => {
    if (find === undefined || takenFinds.has(find.id)) return;
    takenFinds.add(find.id);
    finder.show(find.query);
  }, [find?.id]);

  return (
    <ChatContext value={actions}>
    <div
      ref={session}
      data-testid="chat-view"
      onDragEnter={(event) => {
        if (drop.current === null || !event.dataTransfer.types.includes('Files')) return;
        dragDepth.current += 1;
        setDragging(true);
      }}
      onDragOver={(event) => {
        if (drop.current !== null && event.dataTransfer.types.includes('Files')) event.preventDefault();
      }}
      onDragLeave={() => {
        dragDepth.current = Math.max(0, dragDepth.current - 1);
        if (dragDepth.current === 0) setDragging(false);
      }}
      onDrop={(event) => {
        dragDepth.current = 0;
        setDragging(false);
        if (event.defaultPrevented || drop.current === null || event.dataTransfer.files.length === 0) return;
        event.preventDefault();
        drop.current([...event.dataTransfer.files]);
      }}
      data-chat-view=""
      className={`relative flex min-h-0 flex-col ${compact ? 'flex-none' : 'flex-1'} ${videoBehind ? 'chat-video' : ''}`}
    >
      {videoBehind && <VideoSwap clip={video.clip} fit={thinkingVideoFit} className="glyph-water-late" />}
      {dragging && (
        <div data-testid="drop-hint" className="pointer-events-none absolute inset-0 z-20 grid place-items-center rounded-[3px] border-2 border-dashed border-acc bg-glass text-[13px] text-acc2">
          Drop the files to add them to the Draft
        </div>
      )}
      <div className="chat-top @container relative flex flex-none flex-col">
        <ChatHeader header={chat === undefined ? (held?.header ?? null) : chat.header} view={askedView ?? view} onView={askView} onFind={() => finder.show()} onBranch={onBranch} items={headerItems} />
        {banner}
        {chat !== undefined && strip?.(chat.tasks)}
      </div>
      {finder.open && (
        <div className="relative h-0">
          <FindBar finder={finder} />
        </div>
      )}
      {jumpLate && (
        <div className="relative h-0">
          <p role="alert" className="absolute top-2 left-1/2 z-10 -translate-x-1/2 rounded-[3px] border border-line2 bg-raised px-3 py-1 text-xs text-red shadow-(--shadow-float)">
            The message did not come. Try again.
          </p>
        </div>
      )}
      {jumping && chat !== undefined && (
        <div className="relative h-0">
          <Wait text="Going to the message…" className="absolute top-2 left-1/2 z-10 -translate-x-1/2 rounded-[3px] border border-line2 bg-raised px-3 py-1 text-xs shadow-(--shadow-float)" />
        </div>
      )}
      <div className={`relative isolate flex flex-col ${compact ? '' : 'min-h-9 flex-1'}`}>
        <div
          ref={(element) => {
            scroller.current = element;
            return scrollKeys(element);
          }}
          tabIndex={0}
          onScroll={onScroll}
          data-testid="chat-scroll"
          className={`min-h-0 flex-1 overflow-y-auto px-6 pt-5 [scrollbar-gutter:stable] pb-4 outline-none ${compact ? 'hidden' : ''} ${chat === undefined ? 'relative' : ''}`}
        >
          {chat === undefined && listed.length === 0 && (held === null ? <GlyphWater className="glyph-water-late" /> : <HeldChat held={held} />)}
          <div ref={content} data-backed={videoBehind || undefined} className={`@container relative mx-auto flex ${column} ${wrap ? '' : 'min-w-[800px]'} flex-col gap-4`}>
            {chat === undefined && held === null && listed.length === 0 && <Wait {...(waited ? { delay: 0 } : {})} text="Opening the Session…" className="water-veil relative self-center px-4 py-1" />}
            {chat?.header === null && (
              <p role="status" className="self-center font-mono text-[11.5px] text-faint">
                The Harness has no Session with the ID {sessionId}.
              </p>
            )}
            {chat === undefined && listed.length > 0 && <FirstRow header={{ project: null, branch: null, origin: 'harness', start: null, version: null }} />}
            {chat?.header != null && rows[0]?.kind !== 'gap' && from === 0 && <FirstRow header={chat.header} />}
            {listedRows.map((item) =>
              'notices' in item ? (
                noticeBox(item.notices, item.key)
              ) : (
                rowShown(item.row, view) && (
                  <div key={item.row.id} data-row={item.row.id} className="flex min-w-0 flex-col">
                    <Row row={item.row} live={item.row.id === liveId} overlay={item.row.id === liveId ? overlay : null} inside={insideOf(item.row.id, 'inside' in item ? item.inside : undefined)} />
                  </div>
                )
              ),
            )}
            {tail}
            {marked !== null && <AskPulse content={content} {...marked} onEnd={() => setMarked(null)} />}
          </div>
        </div>
      </div>
      <div className="relative h-0">
        {latest && (
          <button
            type="button"
            onMouseDown={(event) => event.preventDefault()}
            onClick={toEnd}
            className={`absolute ${wrap ? 'bottom-2' : 'bottom-5'} left-[calc(50%-var(--chat-bar,0px)/2)] z-10 flex h-7 -translate-x-1/2 items-center gap-1.5 rounded-[3px] border border-line2 bg-raised px-3 text-xs text-muted shadow-(--shadow-float)`}
          >
            <Icon name="arrowDown" className="size-3.5" />
            Latest
          </button>
        )}
      </div>
      {footer !== undefined && (
        <div className="chat-foot relative flex-none pt-1.5 pb-3.5 pl-6">
          <div className={`mx-auto ${column}`}>
            {chat !== undefined && <TaskList sessionId={sessionId} tasks={chat.tasks} running={liveId !== null} docked={overlay?.waiting != null} />}
            {chat !== undefined && <ActivityLine state={activity} phrases={phrases} background={chat.background} actions={taskActions} video={video?.place === 'block' ? video.clip : null} />}
            {asked !== null && (
              <AskLine
                ask={asked}
                onShow={() => {
                  askShown.current = asked;
                  jump(asked.target);
                }}
                {...(link.closeAsk === undefined ? {} : { onClose: () => link.closeAsk?.(sessionId, asked.target) })}
              />
            )}
            {footer}
          </div>
        </div>
      )}
      {cover}
    </div>
    </ChatContext>
  );
}
