import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { cacheMs } from '@harness/protocol/keep-warm';
import { sideChatHint, sideQuote, type SideChatView } from '@harness/protocol/side-chat';
import { copyText } from '../bridge.ts';
import { Icon } from '../icons.tsx';
import { tokens } from '../PromptRow.tsx';
import { Spinner } from '../Spinner.tsx';
import { Markdown } from './Markdown.tsx';

const open = new Map<string, number>();
const unseen = new Set<string>();
const shown = new Map<string, number>();
const lastIds = new Map<string, number>();
const listeners = new Set<() => void>();
let version = 0;

function changed(): void {
  version++;
  for (const listener of listeners) listener();
}

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

const useSideStore = (): number => useSyncExternalStore(subscribe, () => version);

export function showSideChat(tab: string): void {
  open.set(tab, (open.get(tab) ?? 0) + 1);
  changed();
}

export function toggleSideChat(tab: string): void {
  if (open.has(tab)) open.delete(tab);
  else open.set(tab, 1);
  changed();
}

function closeSideChat(tab: string): void {
  open.delete(tab);
  changed();
}

export function sideChatUpdate(sessionId: string, view: SideChatView): void {
  const last = view.entries.at(-1)?.id ?? 0;
  const before = lastIds.get(sessionId);
  lastIds.set(sessionId, last);
  if (before !== undefined && last > before && (shown.get(sessionId) ?? 0) === 0) {
    unseen.add(sessionId);
    changed();
  }
}

export function SideChatButton({ tab, sessionId }: { tab: string; sessionId: string }) {
  useSideStore();
  const on = open.has(tab);
  return (
    <button
      type="button"
      aria-label="Side chat"
      aria-pressed={on}
      title="Side chat: ask the agent a question while it works"
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => toggleSideChat(tab)}
      className={`relative flex h-[26px] items-center rounded-[3px] px-[7px] hover:bg-hover hover:text-text ${on ? 'bg-raised text-text' : 'text-muted'}`}
    >
      <Icon name="sideAsk" className="size-4" />
      {!on && unseen.has(sessionId) && <span data-testid="side-chat-dot" className="absolute top-[3px] right-[3px] size-[6px] rounded-full bg-acc" />}
    </button>
  );
}

function Elapsed({ since }: { since: number }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const seconds = Math.max(0, Math.floor((now - since) / 1000));
  return <span className="font-mono tabular-nums">{`${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`}</span>;
}

function ColdLine({ cacheAt, size }: { cacheAt: number | null; size: number }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (cacheAt === null || Date.now() - cacheAt >= cacheMs) return;
    const timer = setTimeout(() => setNow(Date.now()), cacheAt + cacheMs - Date.now() + 10);
    return () => clearTimeout(timer);
  }, [cacheAt, now]);
  if (cacheAt === null || now - cacheAt < cacheMs) return null;
  return (
    <p data-testid="side-chat-cold" className="px-3 pb-1.5 text-[12px] text-muted">
      The cache of this Session has ended. A side question reads its {tokens(size)} tokens of context with no cache.
    </p>
  );
}

function AnswerActions({ question, answer, onToPrompt }: { question: string; answer: string; onToPrompt(text: string): void }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(timer);
  }, [copied]);
  const action = 'flex h-6 items-center gap-1 rounded-[2px] px-1.5 text-[11.5px] text-faint hover:bg-hover hover:text-text';
  return (
    <div className="flex gap-1">
      <button
        type="button"
        className={action}
        onClick={() => {
          copyText(answer);
          setCopied(true);
        }}
      >
        <Icon name={copied ? 'check' : 'copy'} className="size-3" />
        {copied ? 'Copied' : 'Copy'}
      </button>
      <button type="button" className={action} title="Put the question and the answer as a quote into the Prompt box" onClick={() => onToPrompt(sideQuote(question, answer))}>
        <Icon name="reply" className="size-3" />
        To Prompt
      </button>
    </div>
  );
}

export type SideChatPanelProps = {
  tab: string;
  sessionId: string;
  view: SideChatView | undefined;
  blocked: string | null;
  cacheAt: number | null;
  size: number;
  onLoad(): void;
  onAsk(question: string): void;
  onStop(): void;
  onClear(): void;
  onToPrompt(text: string): void;
};

export function SideChatPanel(props: SideChatPanelProps) {
  useSideStore();
  return open.has(props.tab) ? <OpenPanel {...props} focusRound={open.get(props.tab) ?? 0} /> : null;
}

function OpenPanel({ tab, sessionId, view, blocked, cacheAt, size, onLoad, onAsk, onStop, onClear, onToPrompt, focusRound }: SideChatPanelProps & { focusRound: number }) {
  const panel = useRef<HTMLElement | null>(null);
  const thread = useRef<HTMLDivElement | null>(null);
  const field = useRef<HTMLTextAreaElement | null>(null);
  const [text, setText] = useState('');
  const [height, setHeight] = useState<number | null>(null);
  const loaded = view !== undefined;

  useEffect(() => {
    if (!loaded) onLoad();
  }, [loaded, sessionId]);

  useEffect(() => {
    shown.set(sessionId, (shown.get(sessionId) ?? 0) + 1);
    if (unseen.delete(sessionId)) changed();
    return () => {
      shown.set(sessionId, (shown.get(sessionId) ?? 1) - 1);
    };
  }, [sessionId]);

  useEffect(() => {
    field.current?.focus();
  }, [focusRound]);

  useEffect(() => {
    const root = panel.current?.closest('[data-chat-view]');
    if (root === null || root === undefined) return;
    const measure = (): void => setHeight(Math.round(root.clientHeight * 0.6));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(root);
    return () => observer.disconnect();
  }, []);

  const entries = view?.entries ?? [];
  const running = view?.running ?? null;
  useLayoutEffect(() => {
    const element = thread.current;
    if (element !== null) element.scrollTop = element.scrollHeight;
  }, [entries.length, running !== null, loaded]);

  const ask = (): void => {
    const question = text.trim();
    if (question === '' || running !== null || blocked !== null) return;
    onAsk(question);
    setText('');
  };

  const head = 'flex h-6 items-center rounded-[2px] px-1.5 text-[12px] text-muted hover:bg-hover hover:text-text disabled:opacity-40';
  return (
    <section
      ref={panel}
      aria-label="Side chat"
      data-own-keys=""
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        closeSideChat(tab);
      }}
      style={height === null ? undefined : { maxHeight: height }}
      className="absolute right-0 bottom-full z-20 mb-1.5 flex max-h-[60vh] w-[440px] max-w-full flex-col overflow-hidden rounded-[3px] border border-line2 bg-raised shadow-(--shadow-float)"
    >
      <div className="flex flex-none items-center gap-1 border-b border-line px-3 py-1.5">
        <Icon name="sideAsk" className="size-3.5 text-acc2" />
        <h2 className="ml-1 min-w-0 flex-1 text-[13px] font-semibold text-text">Side chat</h2>
        <button type="button" className={head} disabled={entries.length === 0 && running === null} onClick={onClear}>
          Clear
        </button>
        <button type="button" aria-label="Close the Side chat" className={head} onClick={() => closeSideChat(tab)}>
          <Icon name="x" className="size-3.5" />
        </button>
      </div>
      <p className="flex-none px-3 pt-1.5 text-[11.5px] text-faint">{sideChatHint}</p>
      <div ref={thread} data-testid="side-chat-thread" className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-3 py-2.5">
        {!loaded && <Spinner />}
        {entries.map((entry) => (
          <div key={entry.id} data-testid="side-chat-entry" className="flex flex-col gap-1.5">
            <p className="self-end rounded-[3px] border border-line2 bg-bubble px-2.5 py-1.5 text-[12.5px] whitespace-pre-wrap text-text [overflow-wrap:anywhere]">{entry.question}</p>
            {entry.answer !== null ? (
              <>
                <Markdown text={entry.answer} className="type-prose text-[13px] leading-[1.55] text-text" />
                <AnswerActions question={entry.question} answer={entry.answer} onToPrompt={onToPrompt} />
              </>
            ) : (
              <p role="alert" className="text-[12.5px] text-red">
                {entry.error}
              </p>
            )}
          </div>
        ))}
        {running !== null && (
          <div className="flex flex-col gap-1.5">
            <p className="self-end rounded-[3px] border border-line2 bg-bubble px-2.5 py-1.5 text-[12.5px] whitespace-pre-wrap text-text [overflow-wrap:anywhere]">{running.question}</p>
            <div data-testid="side-chat-wait" role="status" className="flex items-center gap-2 text-[12.5px] text-muted">
              <Spinner />
              <span>The agent answers on the side</span>
              <Elapsed since={running.since} />
              <span className="flex-1" />
              <button type="button" className="btn btn-secondary h-6 px-2 text-[12px]" onClick={onStop}>
                Stop
              </button>
            </div>
          </div>
        )}
      </div>
      <ColdLine cacheAt={cacheAt} size={size} />
      {blocked !== null ? (
        <p role="status" className="flex-none border-t border-line px-3 py-2 text-[12.5px] text-acc2">
          {blocked}
        </p>
      ) : (
        <div className="flex flex-none items-end gap-2 border-t border-line px-3 py-2">
          <textarea
            ref={field}
            aria-label="Side question"
            rows={Math.min(6, Math.max(1, text.split('\n').length))}
            placeholder="Ask about this Session"
            value={text}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
              event.preventDefault();
              ask();
            }}
            className="min-w-0 flex-1 resize-none rounded-[3px] border border-line2 bg-well px-2.5 py-1.5 text-[12.5px] leading-[18px] text-text outline-none placeholder:text-faint focus:border-acc-line"
          />
          <button type="button" className="btn btn-primary h-[32px]" disabled={text.trim() === '' || running !== null} onClick={ask}>
            Ask
          </button>
        </div>
      )}
    </section>
  );
}
