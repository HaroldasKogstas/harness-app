import { memo, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { diffOfTurn, type ChatLive, type ChatNote, type ChatQuestion, type ChatThinking, type ChatToolCall, type ChatTurn, type WorkItem } from '@harness/protocol/chat';
import { Icon } from '../icons.tsx';
import { copyText } from '../bridge.ts';
import { formatDuration, formatTokens, modelName } from './format.ts';
import { useFocusFold, useFold } from './folds.ts';
import { Markdown } from './Markdown.tsx';
import { settled } from './streaming.ts';
import { Stamp } from './Stamp.tsx';
import { PictureGroup } from './PictureGroup.tsx';
import { codeAt, rightClick, type Point } from './rowMenu.ts';
import { TurnFiles } from './TurnFiles.tsx';
import { TurnAgents } from './TurnAgents.tsx';
import { ExtensionSlot } from '../extensions.tsx';
import { ChatContext } from './context.ts';
import { Question } from './Question.tsx';
import { CopyButton } from './CopyButton.tsx';
import { TurnFoot } from '../compact/ChatParts.tsx';
import { usePhone } from '../compact/mode.ts';
import { Child, Compaction, ForkHere, Hooks, Interrupt, Message, Notice, Report, Tasks, ToolCalls } from './rows.tsx';

type Chip = { text: string; error?: boolean; title?: string };

const keptMost = 200;

type Running = { id: string | null; seconds: number | null; waits: boolean };

export function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [active]);
  return active ? now : 0;
}

const plural = (count: number, word: string, more = `${word}s`): string => `${count} ${count === 1 ? word : more}`;

const callKinds: ReadonlyArray<{ word: string; more?: string; tools: ReadonlySet<string> }> = [
  { word: 'command', tools: new Set(['Bash', 'PowerShell', 'Monitor', 'mcp__harness__run_as_admin']) },
  { word: 'read', tools: new Set(['Read', 'NotebookRead', 'ReadMcpResourceTool']) },
  { word: 'edit', tools: new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']) },
  { word: 'search', more: 'searches', tools: new Set(['Grep', 'Glob', 'WebSearch', 'ToolSearch']) },
  { word: 'web page', tools: new Set(['WebFetch']) },
];

function callChips(turn: ChatTurn): Chip[] {
  const names = turn.work.flatMap((item) => (item.kind === 'tool' && item.subagent === null ? [item.name] : []));
  const known = callKinds.map(({ word, more, tools }) => ({ word, more, count: names.filter((name) => tools.has(name)).length })).filter((kind) => kind.count > 0);
  const rest = turn.counts.tools - known.reduce((sum, kind) => sum + kind.count, 0);
  return [...known.map(({ word, more, count }) => ({ text: plural(count, word, more) })), ...(rest > 0 ? [{ text: plural(rest, known.length === 0 ? 'tool call' : 'other call') }] : [])];
}

function tokensChip(turn: ChatTurn, live: number | null): Chip | null {
  const facts = turn.workTokens;
  if (live !== null) return facts?.subagents == null ? null : { text: `${formatTokens(facts.subagents)} tokens by subagents`, title: 'Output tokens of the subagents of the Turn. The line above the Prompt box counts the tokens of the main agent.' };
  const main = facts?.main ?? turn.outputTokens;
  const subagents = facts?.subagents ?? null;
  if (main === null && subagents === null) return null;
  const parts = [
    'Output tokens of the Turn',
    ...(main === null ? [] : [`Main agent: ${formatTokens(main)}`]),
    ...(subagents === null ? [] : [`Subagents: ${formatTokens(subagents)}`]),
    ...(facts?.cacheReads == null ? [] : [`Cache reads: ${formatTokens(facts.cacheReads)}`]),
  ];
  return { text: `${formatTokens((main ?? 0) + (subagents ?? 0))} tokens`, title: parts.join('\n') };
}

function chipsOf(turn: ChatTurn, live: number | null): Chip[] {
  const { counts } = turn;
  const tokens = tokensChip(turn, live);
  return [
    ...(counts.errors > 0 ? [{ text: plural(counts.errors, 'error'), error: true }] : []),
    ...(tokens === null ? [] : [tokens]),
    ...callChips(turn),
    ...(counts.subagents > 0 && turn.agents === undefined ? [{ text: plural(counts.subagents, 'subagent') }] : []),
    ...(counts.refused === undefined ? [] : [{ text: `${counts.refused} refused or stopped` }]),
    ...(counts.thinking > 0 ? [{ text: counts.thinkingMs > 0 ? `thought ${formatDuration(counts.thinkingMs)}` : `thought ${counts.thinking}×`, title: `Thought ${counts.thinking}×` }] : []),
  ];
}

function Thinking({ item }: { item: ChatThinking }) {
  const [open, setOpen] = useFold('thinking', item.id);
  useFocusFold(item.id, setOpen);
  const label = item.ms === null ? 'Thought' : `Thought for ${formatDuration(item.ms)}`;
  if (item.text === '') return <div className="py-0.5 pr-3 pl-9 font-mono text-xs leading-4 text-faint">{label}</div>;
  return (
    <div data-find={item.id}>
      <div className="flex items-center pr-3">
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="thought flex h-6 items-center gap-2 pl-3 font-mono text-xs text-faint">
          <span className="grid w-4 place-items-center">
            <Icon name="right" className={`size-3 transition-transform ${open ? 'rotate-90' : ''}`} />
          </span>
          {label}
        </button>
        {open && <CopyButton text={item.text} className="reach" />}
      </div>
      {open && (
        <div className="pr-3 pb-2 pl-9">
          <Markdown text={item.text} className="text-base leading-[1.55] text-muted italic" />
        </div>
      )}
    </div>
  );
}

function groupsOf(work: readonly WorkItem[]): Array<WorkItem | ChatToolCall[]> {
  const groups: Array<WorkItem | ChatToolCall[]> = [];
  for (const item of work) {
    const last = groups.at(-1);
    if (item.kind === 'tool' && Array.isArray(last)) last.push(item);
    else groups.push(item.kind === 'tool' ? [item] : item);
  }
  return groups;
}

function WorkBody({ work, running, links }: { work: readonly WorkItem[]; running: Running; links: ChatTurn['links'] }) {
  return (
    <div data-testid="work-body" className="flex flex-col border-t border-line py-1.5">
      {groupsOf(work).map((group) => {
        if (Array.isArray(group)) return <ToolCalls key={group[0]?.id} calls={group} running={running} />;
        if (group.kind === 'thinking') return <Thinking key={group.id} item={group} />;
        if (group.kind === 'note')
          return (
            <div key={group.id} data-testid="note" data-find={group.id} className="note-edge my-1.5 pr-3 pl-3">
              <Markdown text={group.text} className="text-base text-text" links={links} />
            </div>
          );
        return (
          <div key={group.id} className="px-3 py-1 empty:hidden">
            <WorkItemRow item={group} />
          </div>
        );
      })}
    </div>
  );
}

function WorkItemRow({ item }: { item: WorkItem }) {
  switch (item.kind) {
    case 'tasks':
      return <Tasks item={item} />;
    case 'notice':
      return <Notice item={item} />;
    case 'interrupt':
      return <Interrupt item={item} />;
    case 'message':
      return <Message item={item} />;
    case 'report':
      return <Report item={item} />;
    case 'child':
      return <Child item={item} />;
    case 'compaction':
      return <Compaction item={item} />;
    case 'hooks':
      return <Hooks item={item} />;
    case 'question':
      return <Question item={item} />;
    default:
      return null;
  }
}

function WorkLine({ turn, live, overlay, open, setOpen }: { turn: ChatTurn; live: boolean; overlay: ChatLive | null; open: boolean; setOpen(open: boolean): void }) {
  const running = live && turn.end === null;
  const now = useNow(running);
  const agentsNow = useNow(turn.agents?.some((agent) => agent.state === 'running') === true);
  const call = running ? turn.work.findLast((item): item is ChatToolCall => item.kind === 'tool' && item.result === null && !item.error) : undefined;
  const waiting = running ? (overlay?.waiting ?? null) : null;
  const label =
    waiting !== null
      ? 'Waiting for you'
      : running
        ? 'Working'
        : turn.end === 'interrupt'
          ? 'Stopped by you'
          : `Worked${turn.ms === null ? '' : ` ${formatDuration(turn.ms)}`}`;
  const chips = chipsOf(turn, running && overlay !== null ? overlay.outputTokens : null);
  const [agentsOpen, setAgentsOpen] = useFold('agent-list', turn.id);
  const seconds = overlay?.toolSeconds ?? (call?.time == null ? null : Math.max(0, (now - Date.parse(call.time)) / 1000));
  const empty = turn.work.every((item) => item.kind === 'line');
  const plain = !running && empty && turn.agents === undefined;
  const head = (
    <span className="flex min-w-0 flex-1 items-baseline gap-2">
      <b className={`flex-none font-medium ${running ? 'text-text' : 'text-muted'}`}>{label}</b>
      <span className="fact-row flex-1 font-mono text-xs text-faint">
        {chips.map((chip: Chip) => (
          <span key={chip.text} data-testid="work-chip" title={chip.title} className={chip.error ? 'text-red' : undefined}>
            {chip.text}
          </span>
        ))}
      </span>
    </span>
  );
  const headClass = `flex h-8 min-w-0 flex-1 items-center gap-2 text-left text-base ${plain ? '' : 'pr-2 pl-3'}`;
  const chipClass = 'flex h-6 flex-none items-center gap-1 rounded-[3px] px-1.5 font-mono text-xs text-faint hover:bg-hover hover:text-text';
  const { turnDiff } = useContext(ChatContext);
  const changes = turn.changes;
  return (
    <div data-testid="work-line" data-plain={plain || undefined} className={plain ? '' : 'rounded-[3px] border border-line bg-field'}>
      <div data-open={(open && !empty) || undefined} className="work-head flex items-center gap-0.5">
        {empty ? (
          <div className={headClass}>
            {!plain && <Icon name="right" className="invisible size-[13px] flex-none" />}
            {head}
          </div>
        ) : (
          <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} title={chips.map((chip) => chip.text).join(' · ')} className={`${headClass} hover-row rounded-[2px]`}>
            <Icon name="right" className={`size-[13px] flex-none text-faint transition-transform ${open ? 'rotate-90' : ''}`} />
            {head}
          </button>
        )}
        {turn.agents !== undefined && (
          <button type="button" data-testid="agents-chip" aria-expanded={agentsOpen} title={`${plural(turn.agents.length, 'subagent')} of this Turn`} onClick={() => setAgentsOpen(!agentsOpen)} className={chipClass}>
            <Icon name="bot" className="size-3.5" />
            <span>
              {turn.agents.length}
              <span className="@max-[560px]:hidden">{turn.agents.length === 1 ? ' subagent' : ' subagents'}</span>
            </span>
            <Icon name="right" className={`size-2.5 transition-transform ${agentsOpen ? 'rotate-90' : ''}`} />
          </button>
        )}
        {changes !== undefined && turnDiff !== undefined && (
          <button type="button" data-testid="files-chip" title={`Show the changes of this Turn in ${plural(changes.files, 'file')}`} onClick={() => turnDiff(diffOfTurn(turn))} className={`${chipClass} mr-1.5`}>
            <Icon name="diff" className="size-3.5" />
            <span>
              {changes.files}
              <span className="@max-[560px]:hidden">{changes.files === 1 ? ' file' : ' files'}</span>
            </span>
          </button>
        )}
      </div>
      {agentsOpen && turn.agents !== undefined && <TurnAgents agents={turn.agents} now={agentsNow} />}
      {open && !empty && <WorkBody work={turn.work} running={{ id: call?.id ?? null, seconds, waits: waiting !== null }} links={turn.links} />}
    </div>
  );
}

function Footer({ turn, last }: { turn: ChatTurn; last: boolean }) {
  const { turnEnds = [], sessionId, toPrompt } = useContext(ChatContext);
  return (
    <div data-testid="turn-footer" className="flex min-h-6 items-center gap-3 font-mono text-xs text-faint">
      <span className="fact-row">
        {turn.replyKind !== undefined && turn.replyKind !== 'only' && (
          <span data-testid="reply-label" className={turn.replyKind === 'final' ? 'text-acc2' : undefined}>
            {turn.replyKind === 'final' ? 'Final reply' : 'Interim reply'}
          </span>
        )}
        {turn.finished !== null && (
          <span>
            <Stamp iso={turn.finished} testId="reply-time" />
          </span>
        )}
        {turn.model !== null && (
          <span data-testid="reply-model" title={turn.fast === true ? `${turn.model} · fast mode` : turn.model}>
            {modelName(turn.model)}
          </span>
        )}
        {turn.effort !== undefined && <span data-testid="reply-effort">{turn.effort}</span>}
        {turn.outputTokens !== null && <span>{`${formatTokens(turn.outputTokens)} tokens`}</span>}
      </span>
      {sessionId !== undefined &&
        turnEnds.map((item) => (
          <ExtensionSlot key={item.id} extension={item.extension}>
            <item.component sessionId={sessionId} turn={diffOfTurn(turn)} changes={turn.changes ?? null} />
          </ExtensionSlot>
        ))}
      <span className={`ml-auto flex flex-none gap-0.5 ${last ? '' : 'opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100'}`}>
        {toPrompt !== undefined && (
          <button type="button" aria-label="Go to your Prompt" title="Go to your Prompt" onClick={() => toPrompt(turn.id)} className="flex h-[22px] items-center rounded-[2px] px-[7px] text-muted hover:bg-hover hover:text-text">
            <Icon name="arrowDown" className="size-3 rotate-180" />
          </button>
        )}
        <span data-testid="fork-place" className="contents">
          {turn.endLine !== undefined && <ForkHere start={{ kind: 'turn', uuid: turn.endLine }} />}
        </span>
        <CopyButton text={turn.reply} />
      </span>
    </div>
  );
}

function useReplyMenu(turn: ChatTurn): ((at: Point, target: Element) => void) | undefined {
  const { fork, openMenu, toPrompt, turnDiff } = useContext(ChatContext);
  if (openMenu === undefined) return undefined;
  const { endLine, reply, changes } = turn;
  return (at, target) => {
    const code = codeAt(target);
    const place = target.closest<HTMLElement>('[data-find]')?.dataset.find;
    const note = turn.work.find((item) => item.kind === 'note' && item.id === place);
    openMenu('Actions of the reply', at, [
      [
        ...(code === null ? [] : [{ id: 'copy-code', label: 'Copy the code', run: () => copyText(code) }]),
        ...(note?.kind === 'note' ? [{ id: 'copy-text', label: 'Copy this text', run: () => copyText(note.text) }] : []),
        ...(reply === '' ? [] : [{ id: 'copy', label: 'Copy the reply', run: () => copyText(reply) }]),
      ],
      [
        ...(endLine === undefined || fork === undefined ? [] : [{ id: 'fork', label: 'Fork from here', run: () => fork({ kind: 'turn', uuid: endLine }, false) }]),
        ...(toPrompt === undefined ? [] : [{ id: 'to-prompt', label: 'Go to your Prompt', run: () => toPrompt(turn.id) }]),
        ...(turnDiff === undefined || (changes?.files ?? 0) === 0 ? [] : [{ id: 'changes', label: 'Show the changes', run: () => turnDiff(diffOfTurn(turn)) }]),
      ],
    ]);
  };
}

export const Turn = memo(function Turn({ turn: whole, live, overlay = null, last = false, unanswered = false, inside }: { turn: ChatTurn; live: boolean; overlay?: ChatLive | null; last?: boolean; unanswered?: boolean; inside?: ReactNode }) {
  const turn = live && overlay?.waiting != null ? { ...whole, work: whole.work.filter((item) => item.kind !== 'question' || item.state !== 'waits') } : whole;
  const [open, setOpen] = useFold('work', turn.id, turn.end === 'interrupt');
  useFocusFold(turn.id, setOpen);
  const phone = usePhone();
  const openReplyMenu = useReplyMenu(turn);
  const running = live && turn.end === null;
  const streamed = live && overlay !== null && overlay.reply !== '' ? overlay.reply : turn.reply;
  const stop = turn.end === 'interrupt' && turn.reply !== '' ? turn.work.findLast((item) => item.kind === 'interrupt') : undefined;
  const newest = turn.work.findLast((item): item is ChatNote | ChatQuestion => item.kind === 'note' || item.kind === 'question');
  const note = running && !open && streamed === '' && newest?.kind === 'note' && newest.forYou !== true ? newest.text : '';
  const reply = streamed === '' ? note : streamed;
  const inView = open ? [] : turn.work.filter((item): item is ChatNote | ChatQuestion => (item.kind === 'note' && item.forYou === true) || item.kind === 'question');
  const place = useRef<HTMLDivElement>(null);
  const kept = useRef(0);
  useLayoutEffect(() => {
    const element = place.current;
    const text = running ? element?.firstElementChild : undefined;
    kept.current = text instanceof HTMLElement ? Math.max(kept.current, Math.min(text.offsetHeight, keptMost)) : 0;
    if (element !== null) element.style.minHeight = kept.current === 0 ? '' : `${kept.current}px`;
  });
  return (
    <PictureGroup>
    <article data-testid="turn" data-reply-kind={turn.replyKind} onContextMenu={rightClick(openReplyMenu)} className="group flex min-w-0 flex-col gap-2.5">
      <WorkLine turn={stop === undefined ? turn : { ...turn, work: turn.work.filter((item) => item !== stop) }} live={live} overlay={live ? overlay : null} open={open} setOpen={setOpen} />
      {inView.map((item) =>
        item.kind === 'question' ? (
          <Question key={item.id} item={item} />
        ) : (
          <div key={item.id} data-testid="for-you" data-find={item.id} className="reply-edge">
            <Markdown text={item.text} className="type-prose leading-[1.62]" links={turn.links} />
          </div>
        ),
      )}
      {inside}
      {reply !== '' && (
        <div ref={place}>
          <div data-testid="reply" data-find={`reply-${turn.id}`} className={turn.replyKind === 'interim' ? 'reply-edge' : turn.replyKind === undefined ? undefined : 'reply-edge reply-edge-final'}>
            <Markdown text={running ? settled(reply) : reply} className="type-prose leading-[1.62]" links={turn.links} plain={running} />
          </div>
        </div>
      )}
      {stop !== undefined && <Interrupt item={stop} />}
      {(unanswered || turn.cut === true) && turn.end === null && reply === '' && (
        <p data-testid="no-answer" className="text-base text-muted">
          {turn.cut === true ? 'This Turn stopped before its end.' : 'This Turn ended with no answer.'}
        </p>
      )}
      {turn.files !== undefined && <TurnFiles files={turn.files} />}
      {(turn.end === 'reply' || (turn.end !== null && turn.reply !== '')) && (phone ? <TurnFoot turn={turn} /> : <Footer turn={turn} last={last} />)}
    </article>
    </PictureGroup>
  );
});
