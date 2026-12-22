import { Fragment, memo, useContext, useEffect, useState, type ReactNode } from 'react';
import type { ChatLive, ChatNote, ChatQuestion, ChatThinking, ChatToolCall, ChatTurn, WorkItem } from '@harness/protocol/chat';
import { Icon } from '../icons.tsx';
import { formatDuration, formatTokens, modelName } from './format.ts';
import { useFocusFold, useFold } from './folds.ts';
import { Markdown } from './Markdown.tsx';
import { Stamp } from './Stamp.tsx';
import { PictureGroup } from './PictureGroup.tsx';
import { TurnFiles } from './TurnFiles.tsx';
import { TurnAgents } from './TurnAgents.tsx';
import { ExtensionSlot } from '../extensions.tsx';
import { ChatContext } from './context.ts';
import { Question } from './Question.tsx';
import { CopyButton } from './CopyButton.tsx';
import { Child, Compaction, ForkHere, Hooks, Interrupt, Message, Notice, Report, Tasks, ToolCalls } from './rows.tsx';

type Chip = { text: string; error?: boolean; title?: string };

const promptOf = (turn: ChatTurn): string => turn.id.replace(/^turn-/, '');
type Running = { id: string | null; seconds: number | null };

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

const plural = (count: number, word: string): string => `${count} ${word}${count === 1 ? '' : 's'}`;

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
  const chips: Chip[] = [];
  if (counts.tools > 0) chips.push({ text: plural(counts.tools, 'tool call') });
  if (counts.subagents > 0 && turn.agents === undefined) chips.push({ text: plural(counts.subagents, 'subagent') });
  if (counts.thinking > 0) chips.push({ text: `thought ${counts.thinking}×${counts.thinkingMs > 0 ? ` · ${formatDuration(counts.thinkingMs)}` : ''}` });
  const tokens = tokensChip(turn, live);
  if (tokens !== null) chips.push(tokens);
  if (counts.errors > 0) chips.push({ text: plural(counts.errors, 'error'), error: true });
  if (counts.refused !== undefined) chips.push({ text: `${counts.refused} refused or stopped` });
  return chips;
}

function Thinking({ item }: { item: ChatThinking }) {
  const [open, setOpen] = useFold('thinking', item.id);
  useFocusFold(item.id, setOpen);
  const label = item.ms === null ? 'Thought' : `Thought for ${formatDuration(item.ms)}`;
  if (item.text === '') return <div className="font-mono text-xs text-faint">{label}</div>;
  return (
    <div data-find={item.id}>
      <div className="flex items-center gap-1">
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex items-center gap-1.5 font-mono text-xs text-faint">
          <Icon name="right" className={`size-3 transition-transform ${open ? 'rotate-90' : ''}`} />
          {label}
        </button>
        {open && <CopyButton text={item.text} />}
      </div>
      {open && (
        <div className="mt-1.5 mb-0.5 ml-[5px] border-l border-line2 pl-3">
          <Markdown text={item.text} className="text-[13px] leading-[1.55] text-muted italic" />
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
    <div data-testid="work-body" className="flex flex-col gap-2 border-t border-line px-3.5 pt-2 pb-3">
      {groupsOf(work).map((group) => {
        if (Array.isArray(group)) return <ToolCalls key={group[0]?.id} calls={group} running={running} />;
        if (group.kind === 'thinking') return <Thinking key={group.id} item={group} />;
        switch (group.kind) {
          case 'note':
            return (
              <div key={group.id} data-testid="note" data-find={group.id} className="note-edge">
                <Markdown text={group.text} className="text-[12.5px] text-muted" links={links} />
              </div>
            );
          case 'tasks':
            return <Tasks key={group.id} item={group} />;
          case 'notice':
            return <Notice key={group.id} item={group} />;
          case 'interrupt':
            return <Interrupt key={group.id} item={group} />;
          case 'message':
            return <Message key={group.id} item={group} />;
          case 'report':
            return <Report key={group.id} item={group} />;
          case 'child':
            return <Child key={group.id} item={group} />;
          case 'compaction':
            return <Compaction key={group.id} item={group} />;
          case 'hooks':
            return <Hooks key={group.id} item={group} />;
          case 'question':
            return <Question key={group.id} item={group} />;
          default:
            return null;
        }
      })}
    </div>
  );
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
  const head = (
    <>
      <b className="font-semibold text-text">{label}</b>
      {chips.map((chip: Chip) => (
        <span
          key={chip.text}
          data-testid="work-chip"
          title={chip.title}
          className={`rounded-[2px] border px-[7px] font-mono text-[11px] leading-[18px] ${chip.error ? 'border-red/40 text-red' : 'border-line2 text-faint'}`}
        >
          {chip.text}
        </span>
      ))}
    </>
  );
  const headClass = 'flex min-h-9 min-w-0 flex-1 flex-wrap items-center gap-2 px-3 py-1.5 text-left text-[12.5px] text-muted';
  const { turnDiff } = useContext(ChatContext);
  const changes = turn.changes;
  return (
    <div className="rounded-[3px] border border-line bg-field">
      <div className="flex items-center">
        {turn.work.length === 0 ? (
          <div className={headClass}>{head}</div>
        ) : (
          <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className={`${headClass} hover-row rounded-[2px]`}>
            <Icon name="right" className={`size-[13px] text-faint transition-transform ${open ? 'rotate-90' : ''}`} />
            {head}
          </button>
        )}
        {turn.agents !== undefined && (
          <button
            type="button"
            data-testid="agents-chip"
            aria-expanded={agentsOpen}
            onClick={() => setAgentsOpen(!agentsOpen)}
            className="mr-3 flex items-center gap-1 rounded-[2px] border border-line2 px-[7px] font-mono text-[11px] leading-[18px] text-faint hover:text-text"
          >
            {plural(turn.agents.length, 'subagent')}
            <Icon name="right" className={`size-2.5 transition-transform ${agentsOpen ? 'rotate-90' : ''}`} />
          </button>
        )}
        {changes !== undefined && turnDiff !== undefined && (
          <button type="button" data-testid="files-chip" onClick={() => turnDiff(promptOf(turn))} className="mr-3 rounded-[2px] border border-line2 px-[7px] font-mono text-[11px] leading-[18px] text-faint hover:text-text">
            {plural(changes.files, 'file')}
          </button>
        )}
      </div>
      {agentsOpen && turn.agents !== undefined && <TurnAgents agents={turn.agents} now={agentsNow} />}
      {open && turn.work.length > 0 && <WorkBody work={turn.work} running={{ id: call?.id ?? null, seconds }} links={turn.links} />}
    </div>
  );
}

function Footer({ turn }: { turn: ChatTurn }) {
  const { turnEnds = [], sessionId } = useContext(ChatContext);
  const facts = [
    turn.replyKind === 'final' ? (
      <span data-testid="reply-label" className="text-acc2">
        Final reply
      </span>
    ) : turn.replyKind === 'interim' ? (
      <span data-testid="reply-label">Interim reply</span>
    ) : null,
    turn.model === null ? null : (
      <span data-testid="reply-model" title={turn.fast === true ? `${turn.model} · fast mode` : turn.model}>
        {modelName(turn.model)}
      </span>
    ),
    turn.effort === undefined ? null : <span data-testid="reply-effort">{turn.effort}</span>,
    turn.finished === null ? null : (
      <>
        done <Stamp iso={turn.finished} testId="reply-time" />
      </>
    ),
    turn.outputTokens === null ? null : `${formatTokens(turn.outputTokens)} tokens`,
  ].filter((fact) => fact !== null);
  return (
    <div data-testid="turn-footer" className="flex min-h-6 items-center gap-2.5 font-mono text-[11px] text-faint">
      <span>
        {facts.map((fact, index) => (
          <Fragment key={index}>
            {index > 0 && ' · '}
            {fact}
          </Fragment>
        ))}
      </span>
      {sessionId !== undefined &&
        turnEnds.map((item) => (
          <ExtensionSlot key={item.id} extension={item.extension}>
            <item.component sessionId={sessionId} turn={promptOf(turn)} changes={turn.changes ?? null} />
          </ExtensionSlot>
        ))}
      <span className="flex flex-none gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
        <span data-testid="fork-place" className="contents">
          {turn.endLine !== undefined && <ForkHere start={{ kind: 'turn', uuid: turn.endLine }} label="Fork from here" />}
        </span>
        <CopyButton text={turn.reply} />
      </span>
    </div>
  );
}

export const Turn = memo(function Turn({ turn, live, overlay = null, inside }: { turn: ChatTurn; live: boolean; overlay?: ChatLive | null; inside?: ReactNode }) {
  const [open, setOpen] = useFold('work', turn.id, turn.end === 'interrupt');
  useFocusFold(turn.id, setOpen);
  const running = live && turn.end === null;
  const streamed = live && overlay !== null && overlay.reply !== '' ? overlay.reply : turn.reply;
  const newest = turn.work.findLast((item): item is ChatNote | ChatQuestion => item.kind === 'note' || item.kind === 'question');
  const note = running && !open && streamed === '' && newest?.kind === 'note' && newest.forYou !== true ? newest.text : '';
  const reply = streamed === '' ? note : streamed;
  const inView = open ? [] : turn.work.filter((item): item is ChatNote | ChatQuestion => (item.kind === 'note' && item.forYou === true) || item.kind === 'question');
  return (
    <PictureGroup>
    <article data-testid="turn" data-reply-kind={turn.replyKind} className="group flex min-w-0 flex-col gap-2.5">
      <WorkLine turn={turn} live={live} overlay={live ? overlay : null} open={open} setOpen={setOpen} />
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
        <div data-testid="reply" data-find={`reply-${turn.id}`} className={turn.replyKind === 'interim' ? 'reply-edge' : turn.replyKind === undefined ? undefined : 'reply-edge reply-edge-final'}>
          <Markdown text={reply} className="type-prose leading-[1.62]" links={turn.links} plain={live && turn.end === null} />
        </div>
      )}
      {turn.files !== undefined && <TurnFiles files={turn.files} />}
      {(turn.end === 'reply' || (turn.end !== null && turn.reply !== '')) && <Footer turn={turn} />}
    </article>
    </PictureGroup>
  );
});
