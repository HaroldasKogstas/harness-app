import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';
import { cacheMs } from '@harness/protocol/keep-warm';
import { effortLevels, modelName, type ModelList } from '@harness/protocol/launch';
import { followsSession, sideChatHint, sideQuote, type SideChatView, type SidePick } from '@harness/protocol/side-chat';
import { copyText } from '../bridge.ts';
import { touchFirst, usePhone } from '../compact/mode.ts';
import { storageOf } from '../compact/nav.ts';
import { Sheet } from '../compact/Sheet.tsx';
import { zoomOf } from '../float.ts';
import { Icon } from '../icons.tsx';
import { Menu, ModelMenu, tokens } from '../PromptRow.tsx';
import { PickRow } from '../rowLook.tsx';
import { Spinner } from '../Spinner.tsx';
import { Markdown } from './Markdown.tsx';
import { sideLabel } from './SideQuestion.tsx';

type Kept = { open: Array<[string, number]>; unseen: string[]; lastIds: Array<[string, number]>; typed: Array<[string, string]> };

const keptKey = 'harness-side-chats';
const kept = JSON.parse(storageOf('sessionStorage')?.getItem(keptKey) ?? '{}') as Partial<Kept>;

const open = new Map(kept.open);
const unseen = new Set(kept.unseen);
const shown = new Map<string, number>();
const lastIds = new Map(kept.lastIds);
const typed = new Map(kept.typed);
const unkept = new Set<string>();
const focusedRounds = new Map(open);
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

export function keepSideChats(): void {
  const next: Kept = { open: [...open], unseen: [...unseen], lastIds: [...lastIds], typed: [...typed].filter(([sessionId, text]) => text !== '' && !unkept.has(sessionId)) };
  storageOf('sessionStorage')?.setItem(keptKey, JSON.stringify(next));
}

export function showSideChat(tab: string): void {
  open.set(tab, (open.get(tab) ?? 0) + 1);
  changed();
}

export function toggleSideChat(tab: string): void {
  if (open.has(tab)) return closeSideChat(tab);
  open.set(tab, 1);
  changed();
}

function closeSideChat(tab: string): void {
  open.delete(tab);
  focusedRounds.delete(tab);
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
      className={`line-button relative ${on ? 'bg-raised text-text' : ''}`}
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
    <p data-testid="side-chat-cold" className="border-b border-line px-3 py-1.5 text-sm text-muted">
      The cache of this Session has ended. A side question reads its {tokens(size)} tokens of context with no cache.
    </p>
  );
}

const sameLabel = 'Same as the Session';

function SideChips({ pick, session, models, onPick }: { pick: SidePick; session: { model: string; effort: string }; models: ModelList; onPick(pick: SidePick): void }) {
  const [open, setOpen] = useState<'model' | 'effort' | null>(null);
  const phone = usePhone();
  const choose = (next: SidePick): void => {
    onPick(next);
    setOpen(null);
  };
  const chip = (menu: 'model' | 'effort', label: string, value: string, own: boolean) => (
    <button
      type="button"
      aria-label={`Side chat ${label.toLowerCase()}: ${value}${own ? '' : ', the same as the Session'}`}
      aria-expanded={open === menu}
      title={own ? `${label} of the Side chat` : `${label} of the Session`}
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => setOpen(open === menu ? null : menu)}
      className={`hover-lift h-6 max-w-full truncate rounded-[2px] border px-2 font-mono text-xs ${own ? 'border-acc-line text-text' : 'border-line2 text-muted'}`}
    >
      {value}
    </button>
  );
  return (
    <div data-testid="side-chat-chips" className="flex min-w-0 items-center gap-1.5 in-data-phone:flex-wrap">
      {followsSession(pick) && <span className="flex-none text-sm text-faint">{phone ? 'As the Session:' : 'Session’s'}</span>}
      <span className="flex min-w-0 items-center gap-1.5 in-data-phone:flex-none">
        <span className="relative min-w-0">
          {chip('model', 'Model', modelName(pick.model ?? session.model, models), pick.model !== null)}
          {open === 'model' && (
            <ModelMenu models={models} current={pick.model ?? ''} onPick={(model) => choose({ ...pick, model })} onClose={() => setOpen(null)}>
              <PickRow label={sameLabel} on={pick.model === null} line onSelect={() => choose({ ...pick, model: null })} />
            </ModelMenu>
          )}
        </span>
        <span className="relative min-w-0">
          {chip('effort', 'Effort', pick.effort ?? session.effort, pick.effort !== null)}
          {open === 'effort' && <Menu title="Effort" label="Effort levels" options={[...effortLevels, sameLabel]} current={pick.effort ?? sameLabel} onPick={(effort) => choose({ ...pick, effort: effort === sameLabel ? null : effort })} onClose={() => setOpen(null)} />}
        </span>
      </span>
    </div>
  );
}

function AnswerActions({ question, answer, label, onToPrompt }: { question: string; answer: string; label: string; onToPrompt(text: string): void }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(timer);
  }, [copied]);
  const action = 'flex h-6 items-center gap-1 rounded-[2px] px-1.5 text-sm text-faint hover:bg-hover hover:text-text';
  return (
    <div className="side-actions flex gap-1">
      <button
        type="button"
        className={action}
        onClick={() => {
          copyText(answer);
          setCopied(true);
        }}
      >
        <Icon name={copied ? 'check' : 'copy'} className="size-3" />
        <span className="grid after:invisible after:col-start-1 after:row-start-1 after:content-['Copied']">
          <span className="col-start-1 row-start-1">{copied ? 'Copied' : 'Copy'}</span>
        </span>
      </button>
      <button type="button" className={action} title="Put the question and the answer as a quote into the Prompt box" onClick={() => onToPrompt(sideQuote(question, answer))}>
        <Icon name="reply" className="size-3" />
        To Prompt
      </button>
      {label !== '' && <span className="ml-auto flex h-6 items-center truncate font-mono text-xs text-faint">{label}</span>}
    </div>
  );
}

const leastPanel = 240;

export function panelPlace(above: number, whole: number, own: number): { height: number; drop: number } {
  const height = Math.round(Math.min(Math.max(above, Math.min(leastPanel, whole - 16)), Math.max(whole * 0.6, 420)));
  return { height, drop: Math.max(0, Math.round(Math.min(height, own) - above)) };
}

export type SideChatPanelProps = {
  tab: string;
  sessionId: string;
  incognito: boolean;
  view: SideChatView | undefined;
  blocked: string | null;
  cacheAt: number | null;
  size: number;
  models: ModelList;
  session: { model: string; effort: string };
  onPick(pick: SidePick): void;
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

function OpenPanel({ tab, sessionId, incognito, view, blocked, cacheAt, size, models, session, onPick, onLoad, onAsk, onStop, onClear, onToPrompt, focusRound }: SideChatPanelProps & { focusRound: number }) {
  const panel = useRef<HTMLElement | null>(null);
  const thread = useRef<HTMLDivElement | null>(null);
  const field = useRef<HTMLTextAreaElement | null>(null);
  const [text, setTyped] = useState(() => typed.get(sessionId) ?? '');
  const setText = (next: string): void => {
    if (incognito) unkept.add(sessionId);
    typed.set(sessionId, next);
    setTyped(next);
  };
  const [height, setHeight] = useState<number | null>(null);
  const [drop, setDrop] = useState(0);
  const phone = usePhone();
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
    if (focusedRounds.get(tab) === focusRound || (phone && !loaded)) return;
    focusedRounds.set(tab, focusRound);
    if (!phone || (view?.entries.length ?? 0) === 0) field.current?.focus();
  }, [tab, focusRound, loaded]);

  useEffect(() => {
    const element = panel.current;
    const root = element?.closest('[data-chat-view]');
    const anchor = element?.parentElement;
    if (element == null || root == null || anchor == null) return;
    const measure = (): void => {
      const zoom = zoomOf(element);
      const box = root.getBoundingClientRect();
      const place = panelPlace((anchor.getBoundingClientRect().top - box.top) / zoom - 12, box.height / zoom, element.getBoundingClientRect().height / zoom);
      setHeight(place.height);
      setDrop(place.drop);
    };
    measure();
    const observer = new ResizeObserver(() => flushSync(measure));
    observer.observe(root);
    observer.observe(anchor);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const entries = view?.entries ?? [];
  const running = view?.running ?? null;
  useLayoutEffect(() => {
    const element = thread.current;
    if (element === null) return;
    const last = running !== null ? undefined : [...element.children].at(-1);
    element.scrollTop = last instanceof HTMLElement ? last.offsetTop - element.offsetTop - parseFloat(getComputedStyle(element).paddingTop) : element.scrollHeight;
  }, [entries.length, running !== null, loaded]);
  useEffect(() => {
    const element = thread.current;
    if (element === null || typeof ResizeObserver === 'undefined') return;
    let end = 0;
    let rest = 0;
    let width = element.clientWidth;
    const mark = (): void => {
      end = element.scrollTop + element.clientHeight;
      rest = element.scrollHeight - end;
    };
    const observer = new ResizeObserver(() => {
      if (rest < 4) element.scrollTop = element.scrollHeight;
      else if (element.clientWidth === width) element.scrollTop = end - element.clientHeight;
      width = element.clientWidth;
    });
    mark();
    element.addEventListener('scroll', mark, { passive: true });
    observer.observe(element);
    return () => {
      element.removeEventListener('scroll', mark);
      observer.disconnect();
    };
  }, []);

  const ask = (): void => {
    const question = text.trim();
    if (question === '' || running !== null || blocked !== null) return;
    onAsk(question);
    setText('');
  };

  const toPrompt = (quote: string): void => {
    onToPrompt(quote);
    if (phone) closeSideChat(tab);
  };

  const head = 'flex h-6 items-center rounded-[2px] px-1.5 text-sm text-muted hover:bg-hover hover:text-text disabled:opacity-40';
  const chips = <SideChips pick={view?.pick ?? { model: null, effort: null }} session={session} models={models} onPick={onPick} />;
  const clear = (
    <button type="button" className={head} disabled={entries.length === 0 && running === null} onClick={onClear}>
      Clear
    </button>
  );
  const lines = (
    <>
      {entries.length === 0 && running === null && drop === 0 && <p className="px-3 pb-1.5 text-sm text-faint">{sideChatHint}</p>}
      {view !== undefined && !followsSession(view.pick) && (
        <p data-testid="side-chat-other" className="px-3 pb-1.5 text-sm text-acc2">
          Another model or effort answers in a run of its own: it reads the whole Session again ({tokens(size)} tokens) with no cache.
        </p>
      )}
    </>
  );
  const questions = (
    <div ref={thread} data-testid="side-chat-thread" className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-3 py-2.5 empty:-mb-px empty:py-0">
      {!loaded && <Spinner />}
      {entries.map((entry) => (
        <div key={entry.id} data-testid="side-chat-entry" className="flex flex-col gap-1.5">
          <p className="self-end rounded-[3px] border border-line2 bg-bubble px-2.5 py-1.5 text-base whitespace-pre-wrap text-text [overflow-wrap:anywhere]">{entry.question}</p>
          {entry.answer !== null ? (
            <>
              <Markdown text={entry.answer} className="type-prose text-base leading-[1.55] text-text" />
              <AnswerActions question={entry.question} answer={entry.answer} label={sideLabel(entry.model, entry.effort)} onToPrompt={toPrompt} />
            </>
          ) : (
            <p role="alert" className="text-base text-red">
              {entry.error}
            </p>
          )}
        </div>
      ))}
      {running !== null && (
        <div className="flex flex-col gap-1.5">
          <p className="self-end rounded-[3px] border border-line2 bg-bubble px-2.5 py-1.5 text-base whitespace-pre-wrap text-text [overflow-wrap:anywhere]">{running.question}</p>
          <div data-testid="side-chat-wait" role="status" className="flex items-center gap-2 text-base text-muted">
            <Spinner />
            <span>The agent answers on the side</span>
            <Elapsed since={running.since} />
            <span className="flex-1" />
            <button type="button" className="btn btn-secondary h-6 px-2 text-sm" onClick={onStop}>
              Stop
            </button>
          </div>
        </div>
      )}
    </div>
  );
  const foot = (
    <div data-testid="side-chat-foot" className="keyboard-dock flex-none rounded-b-[3px] border-t border-line bg-raised">
      <ColdLine cacheAt={cacheAt} size={size} />
      {blocked !== null ? (
        <p role="status" className="px-3 py-2 text-base text-acc2">
          {blocked}
        </p>
      ) : (
        <div className="flex items-end gap-2 px-3 py-2">
          <textarea
            ref={field}
            aria-label="Side question"
            rows={1}
            placeholder="Ask about this Session"
            value={text}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== 'Enter' || event.shiftKey || touchFirst() || event.nativeEvent.isComposing) return;
              event.preventDefault();
              ask();
            }}
            className="max-h-[122px] min-w-0 flex-1 resize-none rounded-[3px] border border-line2 bg-well px-2.5 py-1.5 text-base [field-sizing:content] leading-[18px] text-text outline-none placeholder:text-faint focus:border-acc-line"
          />
          <button type="button" aria-label="Ask" className="btn btn-primary h-[32px]" disabled={text.trim() === '' || running !== null} onClick={ask}>
            {phone ? <Icon name="arrowUp" className="size-4" /> : 'Ask'}
          </button>
        </div>
      )}
    </div>
  );
  if (phone)
    return (
      <Sheet label="Side chat" full onClose={() => closeSideChat(tab)}>
        <div className="side-sheet">
          <div className="side-sheet-head">
            {chips}
            {clear}
          </div>
          {lines}
          {questions}
          {foot}
        </div>
      </Sheet>
    );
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
      style={height === null ? undefined : { maxHeight: height, ...(drop > 0 && { marginBottom: 6 - drop }) }}
      className="absolute right-0 bottom-full z-20 mb-1.5 flex max-h-[60vh] w-[440px] max-w-full flex-col rounded-[3px] border border-line2 bg-raised shadow-(--shadow-float)"
    >
      <div data-testid="side-chat-head" className="flex-none rounded-t-[3px] border-b border-line bg-raised">
        <div className="flex items-center gap-1 px-3 py-1.5">
          <Icon name="sideAsk" className="size-3.5 text-acc2" />
          <h2 className="mr-1.5 ml-1 flex-none text-base font-semibold text-text">Side chat</h2>
          <div className="min-w-0 flex-1">{chips}</div>
          {clear}
          <button type="button" aria-label="Close the Side chat" className={head} onClick={() => closeSideChat(tab)}>
            <Icon name="x" className="size-3.5" />
          </button>
        </div>
        {lines}
      </div>
      {questions}
      {foot}
    </section>
  );
}
