import { useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import type {
  ChatChild,
  ChatCommand,
  ChatCompaction,
  ChatGap,
  ChatHooks,
  ChatInterrupt,
  ChatMessage,
  ChatNotice,
  ChatReport,
  ChatShell,
  ChatTasks,
  ChatToolCall,
  ChatForkMark,
  ChatForks,
  ChatKeepWarm,
} from '@harness/protocol/chat';
import type { ForkStart } from '@harness/protocol/launch';
import { resetTime } from '@harness/protocol/usage';
import { stamp } from '@harness/protocol/when';
import { withoutFolder } from '@harness/protocol/tools';
import { copyText } from '../bridge.ts';
import { Icon, type IconName } from '../icons.tsx';
import { CopyButton } from './CopyButton.tsx';
import { ChatContext, useSessionLink } from './context.ts';
import { ToolLine, ToolRenderers, useRenderers } from './renderers.tsx';
import { revealEvent } from './Find.tsx';
import { foldTable, useFocusFold, useFold } from './folds.ts';
import { formatDuration, formatTokens, oneLine, settingLine } from './format.ts';
import { Markdown } from './Markdown.tsx';
import { imageFile, rightClick, type Point } from './rowMenu.ts';
import { readParts, Snippet } from './Snippet.tsx';
import { Stamp } from './Stamp.tsx';
import { BusyButton, Wait } from '../Wait.tsx';
import { OtherDevice } from '../devices/DeviceMark.tsx';
import { commandMarks, MarkedText } from '../SlashMenu.tsx';
import { CommandFoot } from '../compact/ChatParts.tsx';
import { usePhone } from '../compact/mode.ts';

const toolIcons: Record<string, IconName> = {
  Bash: 'term',
  PowerShell: 'term',
  Read: 'file',
  Write: 'filePlus',
  Edit: 'edit',
  NotebookEdit: 'edit',
  Grep: 'search',
  Glob: 'search',
  ToolSearch: 'search',
  WebFetch: 'globe',
  WebSearch: 'globe',
  Agent: 'bot',
  Task: 'bot',
  Workflow: 'bot',
  Skill: 'skill',
  SendMessage: 'message',
  mcp__harness__run_as_admin: 'shield',
  mcp__harness__screen_prompts: 'shield',
  mcp__harness__press_prompt: 'shield',
};

const iconOf = (name: string): IconName => toolIcons[name] ?? (name.startsWith('mcp__') ? 'plug' : 'zap');

const shellTools = new Set(['Bash', 'PowerShell', 'Monitor']);

const agentTools = new Set(['Agent', 'Task']);

const fileTools = new Set(['Read', 'Write', 'Edit', 'MultiEdit', 'NotebookEdit']);

const shortLabels: Readonly<Record<string, string>> = {
  ScheduleWakeup: 'Wake up',
  CronCreate: 'New timer',
  CronDelete: 'End timer',
  CronList: 'Timers',
  TaskStop: 'Stop task',
  TaskOutput: 'Task output',
  ToolSearch: 'Tool search',
  ListAgents: 'Agents',
  SubagentHandback: 'Report',
  ListMcpResourcesTool: 'MCP list',
  ReadMcpResourceTool: 'MCP read',
  SendUserFile: 'Send file',
  EnterPlanMode: 'Plan mode',
  ExitPlanMode: 'Plan',
  EnterWorktree: 'Worktree',
  ExitWorktree: 'Leave tree',
  NotebookEdit: 'Notebook',
  WebSearch: 'Web search',
  WebFetch: 'Web page',
  SendMessage: 'Message',
  AskUserQuestion: 'Question',
};

const linkLines = /^Links:\s*\[[^\n]*\]\s*\n*/gm;

const outputClass = 'mx-3 mb-1.5 max-h-80 overflow-auto rounded-[3px] bg-well px-3 py-2 font-mono text-sm leading-[1.55] whitespace-pre-wrap text-muted [overflow-wrap:anywhere]';

type Running = { id: string | null; seconds: number | null; waits: boolean };

const hoverCopy = 'reach absolute top-1.5 right-1.5 bg-well opacity-0 transition-opacity group-hover/out:opacity-100 focus:opacity-100';

const outputCopy = `${hoverCopy} mr-3`;

function ToolRow({ call, running }: { call: ChatToolCall; running?: Running }) {
  const { output, view, known, detail, files, openMenu } = useContext(ChatContext);
  const [open, setOpen] = useFold(call.subagent === null ? 'tool-output' : 'subagent-tools', call.id);
  useFocusFold(call.id, setOpen);
  const answered = call.activity === undefined;
  const [read, setRead] = useState<{ answered: boolean; text: string | null } | null>(null);
  const text = read?.answered === answered ? read.text : answered ? known?.output(call.id) : undefined;
  const shownText = typeof text === 'string' && call.name === 'WebSearch' ? text.replace(linkLines, '').trim() : text;
  const noText = shownText?.trim() === '';
  const plainOutput = call.subagent === null && call.errorText === null && call.refused === undefined;
  const wanted = open && (plainOutput || (call.subagent !== null && answered && call.errorText === null)) && text === undefined;
  const report = call.subagent === null || typeof text !== 'string' || /^Async agent launched/.test(text) ? '' : text.replace(/\n*agentId: [\s\S]*$/, '').trim();
  useEffect(() => {
    if (!wanted) return;
    let current = true;
    void output(call.id).then((value) => current && setRead({ answered, text: value }));
    return () => {
      current = false;
    };
  }, [wanted, output, call.id, answered]);
  const renderers = useRenderers(call);
  const [asks, setAsks] = useState<Record<string, unknown> | null>(null);
  const input = asks ?? (answered ? known?.detail(call.id)?.input : undefined) ?? null;
  const askable = (shellTools.has(call.name) && (call.argument.endsWith('…') || call.argument.length > 60)) || call.name.startsWith('mcp__') || agentTools.has(call.name);
  const asking = open && askable && input === null && detail !== undefined;
  const lane = call.subagent;
  const [nested, setNested] = useState<readonly ChatToolCall[]>([]);
  const nestedNow = nested.length > 0 ? nested : (known?.detail(call.id)?.tools ?? []);
  const laneNow = open && lane !== null && detail !== undefined ? `${lane.uses} ${lane.ms} ${lane.running}` : null;
  useEffect(() => {
    if (laneNow === null) return;
    let current = true;
    void detail?.(call.id).then((value) => current && value?.tools !== undefined && setNested(value.tools), () => {});
    return () => {
      current = false;
    };
  }, [laneNow, detail, call.id]);
  useEffect(() => {
    if (!asking) return;
    let current = true;
    void detail(call.id).then((value) => current && value !== null && setAsks(value.input), () => {});
    return () => {
      current = false;
    };
  }, [asking, detail, call.id]);
  const given = !open || !askable || input === null ? '' : typeof input.command === 'string' ? input.command : agentTools.has(call.name) ? (typeof input.prompt === 'string' ? input.prompt : '') : Object.keys(input).length === 0 ? '' : Object.entries(input).map(([key, value]) => `${key}: ${typeof value === 'string' ? value : JSON.stringify(value)}`).join('\n');
  const numbered = call.name === 'Read' && typeof text === 'string' ? readParts(text) : null;
  const asked = call.name === 'AskUserQuestion' && call.time !== null ? call.time : null;
  const says = shellTools.has(call.name) && call.description !== undefined ? oneLine(call.description) : null;
  const isRunning = running?.id === call.id;
  const result = isRunning && running.waits ? 'waiting' : isRunning ? `running${running.seconds === null ? '' : ` · ${formatDuration(running.seconds * 1000)}`}` : call.result === 'exit 0' ? '' : (call.result ?? call.subagent?.type ?? '');
  function toggle(): void {
    setOpen(!open);
  }
  const inputNow = async (): Promise<Record<string, unknown>> => input ?? (await detail?.(call.id))?.input ?? {};
  const openCallMenu =
    openMenu === undefined
      ? undefined
      : (at: Point): void => {
          if (fileTools.has(call.name) && files !== undefined) {
            void inputNow().then((asks) => {
              const path = asks.file_path ?? asks.notebook_path;
              if (typeof path === 'string') files.menu(path, at, { image: imageFile.test(path), preview: false });
            });
            return;
          }
          openMenu('Actions of the tool call', at, [
            [
              ...(shellTools.has(call.name) ? [{ id: 'copy-command', label: 'Copy the command', run: async () => copyText(String((await inputNow()).command ?? call.argument)) }] : []),
              ...(answered ? [{ id: 'copy-output', label: 'Copy the output', run: async () => copyText((await output(call.id)) ?? '') }] : []),
            ],
          ]);
        };
  const plain = (
      <button
        type="button"
        aria-expanded={open}
        onClick={toggle}
        data-skill={call.name === 'Skill' ? call.argument : undefined}
        className={`hover-row flex w-full min-w-0 items-center gap-2 px-3 text-left text-base ${call.quiet ? 'h-6' : 'h-7'}`}
      >
        <Icon name={iconOf(call.name)} className={`mx-px size-3.5 flex-none ${call.error ? 'text-red' : 'text-faint'}`} />
        <span className="flex min-w-0 flex-1 items-baseline gap-2">
          <span data-testid="tool-label" title={call.label} className={`max-w-[45%] min-w-17 flex-none truncate font-medium ${says === null ? '' : '@max-[640px]:hidden'} ${call.error ? 'text-red' : 'text-text'}`}>
            {shortLabels[call.name] ?? call.label}
          </span>
          <span title={call.description === undefined ? call.argument : `${call.description}\n${call.argument}`} className={says !== null ? 'said-line' : `min-w-0 flex-1 truncate ${fileTools.has(call.name) ? 'text-left [direction:rtl]' : ''}`}>
            {says !== null && <span data-testid="tool-description" className="truncate text-muted">{says}</span>}
            {(says === null || given === '') && <bdi dir="ltr" className={`font-mono text-sm leading-4 ${says === null ? 'text-muted' : 'text-faint'}`}>{shellTools.has(call.name) ? withoutFolder(oneLine(call.argument)) : oneLine(call.argument)}</bdi>}
          </span>
          {result !== '' && <span className={`max-w-[30ch] flex-none truncate font-mono text-xs ${call.error ? 'text-red' : isRunning ? 'text-acc2' : 'text-faint'}`}>{result}</span>}
          {asked !== null && (
            <span className="flex-none font-mono text-xs text-faint">
              <Stamp iso={asked} testId="ask-time" />
            </span>
          )}
        </span>
      </button>
  );
  return (
    <div data-testid="tool-call" data-find={call.id} onContextMenu={rightClick(openCallMenu)} className={call.quiet ? 'opacity-55' : undefined}>
      <ToolLine renderers={renderers} fallback={plain} open={open} onToggle={toggle} />
      {given !== '' && (
        <div className="group/out relative">
          <div data-testid="tool-input" className={`${outputClass} text-text`}>
            {given}
          </div>
          <CopyButton text={given} className={outputCopy} />
        </div>
      )}
      {call.errorText !== null && <div className={`${outputClass} bg-red/7 text-red`}>{call.errorText}</div>}
      {call.refused !== undefined && <div data-testid="tool-refused" className={outputClass}>{call.refused}</div>}
      <ToolRenderers renderers={renderers} open={open} onToggle={toggle} />
      {call.details !== null && foldTable[view]['skill-text'] && (
        <div data-testid="skill-text" className={outputClass}>
          {call.details}
        </div>
      )}
      {call.tail !== null && call.tail.length > 0 && (
        <div data-testid="tool-tail" className={`${outputClass} text-text`}>
          {call.tail.join('\n')}
        </div>
      )}
      {open && lane !== null && nestedNow.length > 0 && (
        <div className="mb-1.5 ml-[19px] border-l border-line2">
          <ToolCalls calls={nestedNow} />
        </div>
      )}
      {open && report !== '' && (
        <div data-testid="agent-report" className="mx-3 mb-1.5 rounded-[3px] bg-well px-3 py-2.5">
          <Markdown text={report} className="text-base" />
        </div>
      )}
      {open && plainOutput && numbered !== null && (
        <div data-testid="tool-output" className="markdown mx-3 mb-1.5">
          {numbered.notes.map((note, index) => (
            <p key={index} data-testid="read-note" className="mb-2 text-sm leading-[18px] text-faint">
              {note}
            </p>
          ))}
          <Snippet label={call.argument.split(/[\\/]/).at(-1) || 'text'} copy={numbered.lines.join('\n')} lines={numbered.lines.length} start={numbered.start} className="max-h-80 overflow-y-auto">
            <code>
              {numbered.lines.map((line, index) => (
                <span key={index} className="code-line">
                  {line}
                </span>
              ))}
            </code>
          </Snippet>
        </div>
      )}
      {open && plainOutput && numbered === null && !(noText && (call.images ?? 0) > 0) && (
        <div className="group/out relative">
          <div data-testid="tool-output" className={outputClass}>
            {shownText === undefined ? <Wait text="Reading the output…" /> : noText ? 'No output.' : (shownText ?? (answered ? 'The transcript has no output for this tool call.' : 'No output yet. The tool call still runs.'))}
          </div>
          {typeof text === 'string' && !noText && <CopyButton text={text} className={outputCopy} />}
        </div>
      )}
    </div>
  );
}

export function ToolCalls({ calls, running }: { calls: readonly ChatToolCall[]; running?: Running }) {
  return (
    <>
      {calls.map((call) => (
        <ToolRow key={call.id} call={call} running={running} />
      ))}
    </>
  );
}

export function Tasks({ item }: { item: ChatTasks }) {
  return (
    <div data-testid="tasks" className="flex items-center gap-2.5 text-base text-muted">
      <Icon name="tasks" className="size-3.5 flex-none text-faint" />
      <span className="min-w-0 truncate">{`Tasks updated · ${item.done} of ${item.total} done${item.now === null ? '' : ` · now: ${oneLine(item.now)}`}`}</span>
    </div>
  );
}

const edges = { info: 'border-l-faint', warn: 'border-l-acc', error: 'border-l-red' } as const;
const noticeIcons = { info: 'info', warn: 'alert', error: 'alert' } as const;

const webAddress = /https?:\/\/[^\s<>"']+[^\s<>"'.,;:!?)\]]/g;

function Linked({ text }: { text: string }) {
  const parts: ReactNode[] = [];
  let at = 0;
  for (const match of text.matchAll(webAddress)) {
    parts.push(
      text.slice(at, match.index),
      <a key={match.index} href={match[0]} target="_blank" rel="noreferrer" className="text-acc2 hover:underline">
        {match[0]}
      </a>,
    );
    at = match.index + match[0].length;
  }
  return <>{[...parts, text.slice(at)]}</>;
}

export function Notice({ item }: { item: ChatNotice }) {
  const { signIn, markRead } = useContext(ChatContext);
  const state = item.signIn === true && signIn !== undefined ? signIn.state(item.id) : null;
  const worked = state === 'done' || state === 'sent';
  return (
    <div role="note" data-find={item.id} className={`flex flex-wrap items-center gap-x-3 gap-y-2 rounded-[3px] border border-l-2 border-line bg-field px-3 py-2 text-base text-muted ${worked ? 'border-l-green' : edges[item.tone]}`}>
      <div className="flex min-w-0 flex-auto gap-2.5">
        <Icon name={worked ? 'info' : item.resetsAt === null ? noticeIcons[item.tone] : 'hour'} className={`mt-[3px] size-3.5 flex-none ${worked ? 'text-green' : item.tone === 'error' ? 'text-red' : item.tone === 'warn' ? 'text-acc' : 'text-faint'}`} />
        <span className="min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere]">
          <Linked text={item.text} />
          {item.resetsAt !== null && ` · resets ${resetTime(item.resetsAt * 1000, Date.now())}`}
          {worked && <span className="text-green"> · The sign-in worked.</span>}
        </span>
      </div>
      <div className="ml-auto flex flex-wrap items-center gap-1 empty:hidden">
        {state === 'running' && <Wait text="The sign-in runs in the terminal pane…" delay={0} className="flex-none" />}
        {(state === 'ready' || state === 'running') && (
          <button type="button" className="btn btn-secondary h-7 flex-none" onClick={() => signIn?.start(item.id)}>
            Sign in
          </button>
        )}
        {state === 'done' && (
          <button type="button" className="btn btn-secondary h-7 flex-none" onClick={() => signIn?.resend()}>
            Send the last Prompt again
          </button>
        )}
        {markRead?.notice === item.id && state === null && markRead.again !== undefined && (
          <BusyButton busyText="Sending…" title={'Sends "Continue." to Claude'} className="btn btn-secondary h-7 flex-none" onClick={() => markRead.again?.()}>
            Try again
          </BusyButton>
        )}
        {markRead?.notice === item.id && markRead.run !== undefined && (
          <button type="button" title="The Session no longer needs you. A new error brings the mark back." className="btn btn-plain h-7 flex-none" onClick={() => markRead.run?.()}>
            Mark as read
          </button>
        )}
      </div>
    </div>
  );
}

export function Interrupt({ item }: { item: ChatInterrupt }) {
  return (
    <div data-testid="interrupt" className="flex items-center gap-1.5 font-mono text-sm text-faint">
      <Icon name="stop" className="size-[11px] text-red" />
      <span>{`Interrupted by you${item.time === null ? '' : ` · ${stamp(item.time)}`}`}</span>
    </div>
  );
}

function useLongText(id: string, value: string): { text: RefObject<HTMLDivElement | null>; full: boolean; folds: boolean; toggle(): void } {
  const [full, setFull] = useFold('long-prompt', id);
  const [folds, setFolds] = useState(false);
  const text = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = text.current;
    if (element === null || full) return;
    const measure = (): void => setFolds(element.scrollHeight > element.clientHeight + 1);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [value, full]);
  useEffect(() => {
    const element = text.current;
    if (element === null || full) return;
    const reveal = (event: Event): void => {
      event.preventDefault();
      setFull(true);
    };
    element.addEventListener(revealEvent, reveal);
    return () => element.removeEventListener(revealEvent, reveal);
  });
  return { text, full, folds, toggle: () => setFull(!full) };
}

export function Message({ item }: { item: ChatMessage }) {
  const link = useSessionLink();
  const { text, full, folds, toggle } = useLongText(item.id, item.text);
  const { openMenu, openSession } = useContext(ChatContext);
  const { session } = item;
  const openMessageMenu =
    openMenu === undefined
      ? undefined
      : (at: Point): void =>
          openMenu('Actions of the message', at, [
            [{ id: 'copy', label: 'Copy the message', run: () => copyText(item.text) }],
            session === undefined ? [] : [{ id: 'open', label: 'Open its Session', run: () => openSession(session) }],
          ]);
  return (
    <blockquote data-testid="message" data-find={item.id} onContextMenu={rightClick(openMessageMenu)} className="ml-8 flex flex-col gap-1.5 border-l-2 border-acc bg-acc/5 px-3 py-2">
      <div className="flex items-center gap-2 text-base text-muted">
        <Icon name="message" className="size-[13px] flex-none text-acc" />
        <span className="flex min-w-0 gap-1">
          <span className="flex-none">Message from </span>
          {item.session === undefined ? (
            <b className="min-w-0 truncate font-semibold text-text">{oneLine(item.from)}</b>
          ) : (
            <button type="button" data-testid="message-session" className="min-w-0 truncate text-left font-semibold text-text hover:underline" {...link(item.session)}>
              {oneLine(item.from)}
            </button>
          )}
        </span>
        {item.device !== undefined && <OtherDevice device={item.device} />}
      </div>
      <div ref={text} className={full ? '' : 'max-h-[240px] overflow-hidden'}>
        <Markdown text={item.text} className="text-base" />
      </div>
      {folds && (
        <button type="button" aria-expanded={full} onClick={toggle} className="reach self-start text-sm leading-4 text-acc2 hover:underline">
          {full ? 'Show less' : 'Show the full message'}
        </button>
      )}
    </blockquote>
  );
}

const reportIcons = { agent: 'bot', command: 'term', monitor: 'hour' } as const;

export function Report({ item }: { item: ChatReport }) {
  const [open, setOpen] = useFold('report', item.id);
  useFocusFold(item.id, setOpen);
  return (
    <div data-testid="report" data-find={item.id} className="rounded-[3px] border border-line bg-field">
      <button type="button" aria-expanded={item.text === '' ? undefined : open} disabled={item.text === ''} title={item.title} onClick={() => setOpen(!open)} className="hover-row flex h-8 w-full items-center gap-2 px-3 text-left text-base text-muted">
        <Icon name="right" className={`size-[13px] flex-none text-faint transition-transform ${open ? 'rotate-90' : ''} ${item.text === '' ? 'invisible' : ''}`} />
        <Icon name={item.from === undefined ? 'reply' : reportIcons[item.from]} className={`size-3.5 flex-none ${item.failed === true ? 'text-red' : 'text-faint'}`} />
        <span className="flex min-w-0 flex-1 items-baseline gap-2">
          <span className="min-w-0 flex-1 truncate">{oneLine(item.title)}</span>
          {item.time !== null && <span className="flex-none font-mono text-xs text-faint"><Stamp iso={item.time} testId="report-time" /></span>}
        </span>
      </button>
      {open && item.text !== '' && (
        <div className="border-t border-line px-3.5 py-2.5">
          <Markdown text={item.text} className="text-base" />
        </div>
      )}
    </div>
  );
}

export function ForkHere({ start }: { start: ForkStart }) {
  const { fork } = useContext(ChatContext);
  if (fork === undefined) return null;
  return (
    <button
      type="button"
      aria-label="Fork from here"
      title="Fork from here (Ctrl+click: a new Tab)"
      onClick={(event) => event.detail < 2 && fork(start, event.ctrlKey)}
      onMouseDown={(event) => event.button === 1 && event.preventDefault()}
      onAuxClick={(event) => event.button === 1 && fork(start, true)}
      className="flex h-[22px] items-center gap-1 rounded-[2px] px-[7px] text-muted hover:bg-hover hover:text-text"
    >
      <Icon name="branch" className="size-3 flex-none" />
    </button>
  );
}

export function ForkMark({ row }: { row: ChatForkMark }) {
  const link = useSessionLink();
  return (
    <div data-testid="fork-mark" className="flex max-w-full items-center justify-center gap-2 self-center rounded-[3px] border border-line2 bg-field px-3 py-1.5 font-mono text-sm text-muted">
      <Icon name="branch" className="size-3.5 flex-none text-acc" />
      <span className="min-w-0 truncate">
        Forked from <b className="font-semibold text-text">{oneLine(row.name)}</b> here{row.time === null ? '' : `, at ${stamp(row.time)}`}
      </span>
      <button type="button" {...link(row.source, row.at === null ? undefined : { kind: 'message', uuid: row.at })} className="flex-none text-acc2 hover:underline">
        Open the source here
      </button>
    </div>
  );
}

export function KeepWarm({ row }: { row: ChatKeepWarm }) {
  const cold = row.cacheRead !== null && row.cacheWrite !== null && row.cacheWrite > row.cacheRead;
  const result = row.cacheRead === null ? 'waits for the reply' : cold ? 'the cache was cold' : `${formatTokens(row.cacheRead)} tokens from the cache`;
  return (
    <div data-testid="keep-warm-row" className="flex items-center gap-1.5 font-mono text-sm text-faint">
      <Icon name="flame" className={`size-[11px] ${cold ? 'text-red' : 'text-acc2'}`} />
      <span>{['Keep warm', ...(row.time === null ? [] : [stamp(row.time)]), result].join(' · ')}</span>
    </div>
  );
}

export function Forks({ row }: { row: ChatForks }) {
  const [open, setOpen] = useState(false);
  const link = useSessionLink();
  return (
    <div data-testid="forks" className="flex max-w-full flex-col items-center gap-1 self-center font-mono text-sm text-muted">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex items-center gap-2 rounded-[3px] border border-line2 bg-field px-3 py-1.5">
        <Icon name="branch" className="size-3.5 text-acc" />
        <b className="font-semibold text-text">{`${row.forks.length} Fork${row.forks.length === 1 ? '' : 's'}`}</b> from here
        <Icon name="down" className={`size-3 text-faint transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <ul className="flex max-w-full flex-col gap-1">
          {row.forks.map((fork) => (
            <li key={fork.sessionId} className="flex min-w-0 justify-center">
              <button type="button" {...link(fork.sessionId)} className="min-w-0 truncate text-acc2 hover:underline">
                {oneLine(fork.name)}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function Child({ item }: { item: ChatChild }) {
  const link = useSessionLink();
  return (
    <div data-testid="child" className="flex items-center gap-2.5 text-base text-muted">
      <Icon name="nest" className="size-3.5 flex-none text-faint" />
      <span className="min-w-0 truncate">
        Started the child Session <b className="font-semibold text-text">{oneLine(item.name)}</b>
      </span>
      <span data-testid="state-place" className="contents" />
      <button type="button" {...link(item.sessionId)} className="text-sm leading-4 text-acc2 hover:underline">
        Open
      </button>
    </div>
  );
}

export function Compaction({ item }: { item: ChatCompaction }) {
  const [open, setOpen] = useFold('compaction-summary', item.id);
  useFocusFold(item.id, setOpen);
  const facts = [
    'Conversation compacted',
    item.preTokens === null || item.postTokens === null ? null : `${formatTokens(item.preTokens)} → ${formatTokens(item.postTokens)} tokens`,
    item.ms === null ? null : formatDuration(item.ms),
    item.trigger,
  ].filter((fact) => fact !== null);
  return (
    <div data-testid="compaction" data-find={item.id} className="flex flex-col gap-2.5">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} disabled={item.summary === ''} className="reach flex items-center gap-2.5 font-mono text-sm text-muted">
        <i className="h-px flex-1 bg-line2" />
        <Icon name="layers" className="size-[13px] flex-none text-acc" />
        <span className="min-w-0 truncate">{oneLine(facts.join(' · '))}</span>
        {item.summary !== '' && <Icon name="down" className={`size-3 text-faint transition-transform ${open ? 'rotate-180' : ''}`} />}
        <i className="h-px flex-1 bg-line2" />
      </button>
      {open && <Markdown text={item.summary} className="rounded-[3px] border border-line bg-field px-4 py-3 text-base text-muted" />}
    </div>
  );
}

export function Command({ row }: { row: ChatCommand }) {
  const [open, setOpen] = useState(false);
  useFocusFold(row.id, setOpen);
  const [first = '', ...rest] = row.output.split('\n');
  const [, name = '', args = row.command] = /^(\/\S+)([\s\S]*)$/.exec(row.command) ?? [];
  const { commands = [] } = useContext(ChatContext);
  const { text, full, folds, toggle } = useLongText(row.id, row.command);
  const phone = usePhone();
  const setting = settingLine(row.command, row.output, row.sending);
  if (setting !== null)
    return (
      <p data-testid="setting-line" title={row.output === '' ? undefined : row.output} className="max-w-full self-end truncate font-mono text-sm text-faint">
        <span>{setting}</span>
      </p>
    );
  return (
    <div data-testid="command" className="group/out flex max-w-[76%] flex-col items-end gap-1.5 self-end">
      <div className="max-w-full rounded-[3px] border border-line2 bg-bubble px-3.5 py-2.5 font-mono text-base whitespace-pre-wrap [overflow-wrap:anywhere]">
        <div ref={text} data-testid="command-text" className={full ? '' : 'max-h-[5lh] overflow-hidden'}>
          <span data-command className="text-acc2">{name}</span>
          <MarkedText text={args} marks={commandMarks(row.command, commands)} at={name.length} />
        </div>
        {folds && (
          <button type="button" aria-expanded={full} onClick={toggle} className="reach mt-1.5 font-sans text-sm leading-4 text-acc2 hover:underline">
            {full ? 'Show less' : 'Show the full Prompt'}
          </button>
        )}
      </div>
      {phone ? <CommandFoot row={row} /> : (
      <div className="flex min-h-[22px] items-center gap-2 font-mono text-xs text-faint">
        <CopyButton text={row.command} label="Copy the command" className="opacity-0 transition-opacity group-hover/out:opacity-100 focus:opacity-100" />
        {row.sending === true ? 'Sending…' : row.time !== null && <Stamp iso={row.time} testId="command-time" />}
      </div>
      )}
      {row.output !== '' && (
        <div className="flex max-w-full min-w-0 items-center gap-1">
          {!phone && <CopyButton text={row.output} className="flex-none opacity-0 transition-opacity group-hover/out:opacity-100 focus:opacity-100" />}
          <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} disabled={rest.length === 0} className="flex min-w-0 items-center gap-1.5 text-left font-mono text-sm leading-4 text-faint">
            <Icon name="reply" className="size-3 flex-none" />
            <span className="min-w-0 truncate">{first}</span>
            {rest.length > 0 && !open && <span className="flex-none text-muted">{`· ${rest.length} more ${rest.length === 1 ? 'line' : 'lines'}`}</span>}
          </button>
        </div>
      )}
      {open && <div className="max-w-full font-mono text-sm leading-4 whitespace-pre-wrap text-faint [overflow-wrap:anywhere]">{rest.join('\n')}</div>}
    </div>
  );
}

export function Shell({ row, running = false }: { row: ChatShell; running?: boolean }) {
  const phone = usePhone();
  const folder = phone ? row.folder?.split(/[\\/]/).at(-1) : row.folder;
  return (
    <div data-testid="shell" className="flex w-full max-w-[76%] flex-col items-stretch gap-1.5 self-end">
      <div className="max-w-full self-end rounded-[3px] border border-line2 bg-bubble px-3.5 py-2.5 font-mono text-base whitespace-pre-wrap [overflow-wrap:anywhere]">
        <span className="font-bold text-acc">!</span> {row.command}
      </div>
      {row.output !== '' && (
        <div className="group/out relative">
          <div data-testid="shell-output" className={`max-h-80 overflow-auto rounded-[3px] border border-line bg-well px-3 py-2 font-mono text-sm leading-[1.55] whitespace-pre-wrap [overflow-wrap:anywhere] ${row.error ? 'text-red' : 'text-muted'}`}>{row.output}</div>
          <CopyButton text={row.output} className={hoverCopy} />
        </div>
      )}
      <span className="max-w-full self-end font-mono text-xs text-faint [overflow-wrap:anywhere]">{[running ? 'running' : null, row.time === null ? null : stamp(row.time), folder == null ? null : `${running ? 'runs' : 'ran'} in ${folder}`].filter((part) => part !== null).join(' · ')}</span>
    </div>
  );
}

export function Gap({ row }: { row: ChatGap }) {
  const { load } = useContext(ChatContext);
  const place = useRef<HTMLDivElement>(null);
  const [asked, setAsked] = useState(false);
  useEffect(() => {
    const element = place.current;
    setAsked(false);
    if (element === null || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        setAsked(true);
        load(row.part);
      },
      { root: element.closest('[data-testid="chat-scroll"]'), rootMargin: '200% 0px' },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [row.part, load]);
  return (
    <div ref={place} data-testid="gap" className="flex flex-col items-center gap-1.5 py-1.5 [overflow-anchor:none]">
      <span className="h-2.5 w-[62%] rounded-[2px] bg-raised" />
      <span className="h-2.5 w-[40%] rounded-[2px] bg-raised" />
      {asked ? <Wait text={`Reading ${row.text.split(' · ')[0] ?? row.text}…`} className="font-mono text-sm" /> : <span className="font-mono text-sm text-faint">{row.text}</span>}
    </div>
  );
}

export function Hooks({ item }: { item: ChatHooks }) {
  const { view } = useContext(ChatContext);
  if (item.said === true)
    return (
      <div data-testid="hook-words" data-find={item.id} className="flex gap-1.5 text-sm text-muted">
        <Icon name="zap" className="mt-[3px] size-[11px] flex-none text-faint" />
        <span className="min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere]">
          <Linked text={item.text} />
        </span>
      </div>
    );
  if (!foldTable[view].hooks) return null;
  return (
    <div data-testid="hooks" className="flex items-center gap-1.5 font-mono text-xs text-faint">
      <Icon name="zap" className="size-[11px] flex-none" />
      <span className="min-w-0 truncate" title={item.text === '' ? undefined : item.text}>
        {item.text === '' ? 'Stop hooks ran' : `Stop hooks ran · ${oneLine(item.text)}`}
      </span>
    </div>
  );
}
