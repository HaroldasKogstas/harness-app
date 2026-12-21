import { useContext, useEffect, useRef, useState } from 'react';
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
import { copyText } from '../bridge.ts';
import { Icon, type IconName } from '../icons.tsx';
import { ChatContext, useSessionLink } from './context.ts';
import { ToolLine, ToolRenderers, useRenderers } from './renderers.tsx';
import { foldTable, useFocusFold, useFold } from './folds.ts';
import { formatDuration, formatTime, formatTokens, oneLine } from './format.ts';
import { Markdown } from './Markdown.tsx';
import { readParts, Snippet } from './Snippet.tsx';
import { Stamp } from './Stamp.tsx';
import { Wait } from '../Wait.tsx';
import { commandMarks, MarkedText } from '../SlashMenu.tsx';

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
};

const iconOf = (name: string): IconName => toolIcons[name] ?? (name.startsWith('mcp__') ? 'plug' : 'zap');

const outputClass = 'max-h-80 overflow-auto border-t border-line bg-well px-3 py-2 pl-[38px] font-mono text-xs leading-[1.55] whitespace-pre-wrap text-muted [overflow-wrap:anywhere]';

type Running = { id: string | null; seconds: number | null };

export function CopyButton({ text, className = '' }: { text: string; className?: string }) {
  return (
    <button type="button" aria-label="Copy" title="Copy" onClick={() => copyText(text)} className={`flex h-[22px] items-center rounded-[2px] px-[7px] text-muted hover:bg-hover hover:text-text ${className}`}>
      <Icon name="copy" className="size-3" />
    </button>
  );
}

const hoverCopy = 'absolute top-1.5 right-3 bg-well opacity-0 transition-opacity group-hover/out:opacity-100 focus:opacity-100';

function ToolRow({ call, running }: { call: ChatToolCall; running?: Running }) {
  const { output, view } = useContext(ChatContext);
  const [open, setOpen] = useFold(call.subagent === null ? 'tool-output' : 'subagent-tools', call.id);
  useFocusFold(call.id, setOpen);
  const [text, setText] = useState<string | null | undefined>(undefined);
  const answered = call.activity === undefined;
  useEffect(() => setText(undefined), [answered]);
  const wanted = open && call.subagent === null && call.errorText === null && text === undefined;
  useEffect(() => {
    if (!wanted) return;
    let current = true;
    void output(call.id).then((value) => current && setText(value));
    return () => {
      current = false;
    };
  }, [wanted, output, call.id, answered]);
  const renderers = useRenderers(call);
  const numbered = call.name === 'Read' && typeof text === 'string' ? readParts(text) : null;
  const asked = call.name === 'AskUserQuestion' && call.time !== null ? call.time : null;
  function toggle(): void {
    setOpen(!open);
  }
  const plain = (
      <button
        type="button"
        aria-expanded={open}
        onClick={toggle}
        data-skill={call.name === 'Skill' ? call.argument : undefined}
        className={`grid w-full ${asked === null ? 'grid-cols-[16px_64px_minmax(0,1fr)_auto]' : 'grid-cols-[16px_64px_minmax(0,1fr)_auto_auto]'} items-center gap-2.5 px-3 text-left text-[12.5px] ${call.quiet ? 'h-[26px]' : 'h-8'} ${call.error ? 'text-red' : ''}`}
      >
        <Icon name={iconOf(call.name)} className={`size-3.5 ${call.error ? 'text-red' : 'text-faint'}`} />
        <span data-testid="tool-label" className="truncate font-semibold">
          {call.label}
        </span>
        <span title={call.argument} className="truncate font-mono text-xs text-muted">{oneLine(call.argument)}</span>
        <span className={`max-w-[30ch] truncate font-mono text-[11.5px] ${call.error ? 'text-red' : 'text-faint'}`}>{running?.id === call.id ? `running${running.seconds === null ? '' : ` · ${formatDuration(running.seconds * 1000)}`}` : (call.result ?? call.subagent?.type ?? '')}</span>
        {asked !== null && (
          <span className="font-mono text-[11px] text-faint">
            <Stamp iso={asked} testId="ask-time" />
          </span>
        )}
      </button>
  );
  return (
    <div data-testid="tool-call" data-find={call.id} className={`border-t border-line first:border-t-0 ${call.quiet ? 'opacity-55' : ''}`}>
      <ToolLine renderers={renderers} fallback={plain} open={open} onToggle={toggle} />
      {call.errorText !== null && <div className={`${outputClass} bg-red/7 text-red`}>{call.errorText}</div>}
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
      {open && call.subagent !== null && (
        <div className="border-t border-line pl-[26px]">
          <ToolCalls calls={call.subagent.tools} />
        </div>
      )}
      {open && call.subagent === null && call.errorText === null && numbered !== null && (
        <div data-testid="tool-output" className="markdown border-t border-line bg-well px-3 py-2 pl-[38px]">
          {numbered.notes.map((note, index) => (
            <p key={index} data-testid="read-note" className="mb-2 text-[12px] leading-[18px] text-faint">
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
      {open && call.subagent === null && call.errorText === null && numbered === null && (
        <div className="group/out relative">
          <div data-testid="tool-output" className={outputClass}>
            {text === undefined ? <Wait text="Reading the output…" /> : (text ?? 'The transcript has no output for this tool call.')}
          </div>
          {typeof text === 'string' && <CopyButton text={text} className={hoverCopy} />}
        </div>
      )}
    </div>
  );
}

export function ToolCalls({ calls, running }: { calls: readonly ChatToolCall[]; running?: Running }) {
  return (
    <div className="overflow-hidden rounded-[3px] border border-line bg-field">
      {calls.map((call) => (
        <ToolRow key={call.id} call={call} running={running} />
      ))}
    </div>
  );
}

export function Tasks({ item }: { item: ChatTasks }) {
  return (
    <div data-testid="tasks" className="flex items-center gap-2.5 text-[12.5px] text-muted">
      <Icon name="tasks" className="size-3.5 flex-none text-faint" />
      <span className="min-w-0 truncate">{`Tasks updated · ${item.done} of ${item.total} done${item.now === null ? '' : ` · now: ${oneLine(item.now)}`}`}</span>
    </div>
  );
}

const edges = { info: 'border-l-faint', warn: 'border-l-acc', error: 'border-l-red' } as const;
const noticeIcons = { info: 'info', warn: 'alert', error: 'alert' } as const;

export function Notice({ item }: { item: ChatNotice }) {
  const { signIn, markRead } = useContext(ChatContext);
  const state = item.signIn === true && signIn !== undefined ? signIn.state(item.id) : null;
  const worked = state === 'done' || state === 'sent';
  return (
    <div role="note" data-find={item.id} className={`flex items-center gap-2.5 rounded-[3px] border border-l-2 border-line bg-field px-3 py-2 text-[12.5px] text-muted ${worked ? 'border-l-green' : edges[item.tone]}`}>
      <Icon name={worked ? 'info' : item.resetsAt === null ? noticeIcons[item.tone] : 'hour'} className={`size-3.5 flex-none ${worked ? 'text-green' : item.tone === 'error' ? 'text-red' : item.tone === 'warn' ? 'text-acc' : 'text-faint'}`} />
      <span className="min-w-0 flex-1 whitespace-pre-wrap [overflow-wrap:anywhere]">
        {item.text}
        {item.resetsAt !== null && ` · resets ${resetTime(item.resetsAt * 1000, Date.now())}`}
        {worked && <span className="text-green"> · The sign-in worked.</span>}
      </span>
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
      {markRead?.notice === item.id && (
        <button type="button" title="The Session stops to need you. A new error brings it back." className="btn btn-secondary h-7 flex-none" onClick={() => markRead.run()}>
          Mark as read
        </button>
      )}
    </div>
  );
}

export function Interrupt({ item }: { item: ChatInterrupt }) {
  return (
    <div data-testid="interrupt" className="flex items-center gap-1.5 font-mono text-[11.5px] text-faint">
      <Icon name="stop" className="size-[11px] text-red" />
      <span>{`Interrupted by you${item.time === null ? '' : ` · ${formatTime(item.time)}`}`}</span>
    </div>
  );
}

export function Message({ item }: { item: ChatMessage }) {
  return (
    <blockquote data-testid="message" data-find={item.id} className="ml-8 flex flex-col gap-1.5 border-l-2 border-acc bg-acc/5 px-3 py-2">
      <div className="flex items-center gap-2 text-[12.5px] text-muted">
        <Icon name="message" className="size-[13px] flex-none text-acc" />
        <span className="min-w-0 truncate">
          Message from <b className="font-semibold text-text">{oneLine(item.from)}</b>
        </span>
      </div>
      <Markdown text={item.text} className="text-[13px]" />
    </blockquote>
  );
}

export function Report({ item }: { item: ChatReport }) {
  const [open, setOpen] = useFold('report', item.id);
  useFocusFold(item.id, setOpen);
  return (
    <div data-testid="report" data-find={item.id} className="rounded-[3px] border border-line bg-field">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex h-[34px] w-full items-center gap-2 px-3 text-left text-[12.5px] text-muted">
        <Icon name="reply" className="size-3.5 text-acc" />
        <b className="truncate font-semibold text-text">{item.title}</b>
        {item.time !== null && <span className="ml-auto font-mono text-[11px] text-faint">{formatTime(item.time)}</span>}
        <Icon name="down" className={`size-3 text-faint transition-transform ${open ? 'rotate-180' : ''} ${item.time === null ? 'ml-auto' : ''}`} />
      </button>
      {open && (
        <div className="border-t border-line px-3.5 py-2.5">
          <Markdown text={item.text} className="text-[13px]" />
        </div>
      )}
    </div>
  );
}

export function ForkHere({ start, label }: { start: ForkStart; label?: string }) {
  const { fork } = useContext(ChatContext);
  if (fork === undefined) return null;
  return (
    <button
      type="button"
      aria-label="Fork from here"
      title="Fork from here (Ctrl+click: a new Tab)"
      onClick={(event) => fork(start, event.ctrlKey)}
      onMouseDown={(event) => event.button === 1 && event.preventDefault()}
      onAuxClick={(event) => event.button === 1 && fork(start, true)}
      className="flex h-[22px] items-center gap-1 rounded-[2px] px-[7px] text-muted hover:bg-hover hover:text-text"
    >
      <Icon name="branch" className="size-3" />
      {label}
    </button>
  );
}

export function ForkMark({ row }: { row: ChatForkMark }) {
  const link = useSessionLink();
  return (
    <div data-testid="fork-mark" className="flex max-w-full items-center justify-center gap-2 self-center rounded-[3px] border border-line2 bg-field px-3 py-1.5 font-mono text-[11.5px] text-muted">
      <Icon name="branch" className="size-3.5 flex-none text-acc" />
      <span className="min-w-0 truncate">
        Forked from <b className="font-semibold text-text">{oneLine(row.name)}</b> here{row.time === null ? '' : `, at ${formatTime(row.time)}`}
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
    <div data-testid="keep-warm-row" className="flex items-center gap-1.5 font-mono text-[11.5px] text-faint">
      <Icon name="flame" className={`size-[11px] ${cold ? 'text-red' : 'text-acc2'}`} />
      <span>{['Keep warm', ...(row.time === null ? [] : [formatTime(row.time)]), result].join(' · ')}</span>
    </div>
  );
}

export function Forks({ row }: { row: ChatForks }) {
  const [open, setOpen] = useState(false);
  const link = useSessionLink();
  return (
    <div data-testid="forks" className="flex max-w-full flex-col items-center gap-1 self-center font-mono text-[11.5px] text-muted">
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
    <div data-testid="child" className="flex items-center gap-2.5 text-[12.5px] text-muted">
      <Icon name="nest" className="size-3.5 flex-none text-faint" />
      <span className="min-w-0 truncate">
        Started the child Session <b className="font-semibold text-text">{oneLine(item.name)}</b>
      </span>
      <span data-testid="state-place" className="contents" />
      <button type="button" {...link(item.sessionId)} className="text-xs text-acc2 hover:underline">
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
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} disabled={item.summary === ''} className="flex items-center gap-2.5 font-mono text-[11.5px] text-muted">
        <i className="h-px flex-1 bg-line2" />
        <Icon name="layers" className="size-[13px] flex-none text-acc" />
        <span className="min-w-0 truncate">{oneLine(facts.join(' · '))}</span>
        {item.summary !== '' && <Icon name="down" className={`size-3 text-faint transition-transform ${open ? 'rotate-180' : ''}`} />}
        <i className="h-px flex-1 bg-line2" />
      </button>
      {open && <Markdown text={item.summary} className="rounded-[3px] border border-line bg-field px-4 py-3 text-[12.5px] text-muted" />}
    </div>
  );
}

export function Command({ row }: { row: ChatCommand }) {
  const [open, setOpen] = useState(false);
  useFocusFold(row.id, setOpen);
  const [first = '', ...rest] = row.output.split('\n');
  const [, name = '', args = row.command] = /^(\/\S+)([\s\S]*)$/.exec(row.command) ?? [];
  const { commands = [] } = useContext(ChatContext);
  return (
    <div data-testid="command" className="group/out flex max-w-[76%] flex-col items-end gap-1.5 self-end">
      <div className="max-w-full rounded-[3px] border border-line2 bg-bubble px-3.5 py-2.5 font-mono text-[12.5px] whitespace-pre-wrap [overflow-wrap:anywhere]">
        <span data-command className="text-acc2">{name}</span>
        <MarkedText text={args} marks={commandMarks(row.command, commands)} at={name.length} />
      </div>
      {row.output !== '' && (
        <div className="flex max-w-full min-w-0 items-center gap-1">
          <CopyButton text={row.output} className="flex-none opacity-0 transition-opacity group-hover/out:opacity-100 focus:opacity-100" />
          <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} disabled={rest.length === 0} className="flex min-w-0 items-center gap-1.5 text-left font-mono text-xs text-faint">
            <Icon name="reply" className="size-3 flex-none" />
            <span className="min-w-0 truncate">{first}</span>
          </button>
        </div>
      )}
      {open && <div className="max-w-full font-mono text-xs whitespace-pre-wrap text-faint [overflow-wrap:anywhere]">{rest.join('\n')}</div>}
    </div>
  );
}

export function Shell({ row, running = false }: { row: ChatShell; running?: boolean }) {
  return (
    <div data-testid="shell" className="flex w-full max-w-[76%] flex-col items-stretch gap-1.5 self-end">
      <div className="max-w-full self-end rounded-[3px] border border-line2 bg-bubble px-3.5 py-2.5 font-mono text-[12.5px] whitespace-pre-wrap [overflow-wrap:anywhere]">
        <span className="font-bold text-acc">!</span> {row.command}
      </div>
      {row.output !== '' && (
        <div className="group/out relative">
          <div data-testid="shell-output" className={`max-h-80 overflow-auto rounded-[3px] border border-line bg-well px-3 py-2 font-mono text-xs leading-[1.55] whitespace-pre-wrap [overflow-wrap:anywhere] ${row.error ? 'text-red' : 'text-muted'}`}>{row.output}</div>
          <CopyButton text={row.output} className={hoverCopy} />
        </div>
      )}
      <span className="max-w-full self-end font-mono text-[11px] text-faint [overflow-wrap:anywhere]">{[running ? 'running' : null, row.time === null ? null : formatTime(row.time), row.folder === null ? null : `${running ? 'runs' : 'ran'} in ${row.folder}`].filter((part) => part !== null).join(' · ')}</span>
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
      { root: element.closest('[data-testid="chat-scroll"]'), rootMargin: '600px 0px' },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [row.part, load]);
  return (
    <div ref={place} data-testid="gap" className="flex flex-col items-center gap-1.5 py-1.5">
      <span className="h-2.5 w-[62%] rounded-[2px] bg-raised" />
      <span className="h-2.5 w-[40%] rounded-[2px] bg-raised" />
      {asked ? <Wait text={`Reading ${row.text.split(' · ')[0] ?? row.text}…`} className="font-mono text-[11.5px]" /> : <span className="font-mono text-[11.5px] text-faint">{row.text}</span>}
    </div>
  );
}

export function Hooks({ item }: { item: ChatHooks }) {
  const { view } = useContext(ChatContext);
  if (!foldTable[view].hooks) return null;
  return (
    <div data-testid="hooks" className="flex items-center gap-1.5 font-mono text-[11px] text-faint">
      <Icon name="zap" className="size-[11px] flex-none" />
      <span className="min-w-0 truncate" title={item.text === '' ? undefined : item.text}>
        {item.text === '' ? 'Stop hooks ran' : `Stop hooks ran · ${oneLine(item.text)}`}
      </span>
    </div>
  );
}
