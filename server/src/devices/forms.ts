import fs from 'node:fs';
import type { ClientMessage, ServerMessage } from '@harness/protocol';
import { draftAtEnd, emptyDraft, type Draft, type DraftPart, type FilePart } from '@harness/protocol/draft';
import type { Ask, NewSessionState } from '@harness/protocol/launch';
import { frameFileLimit, frameFilesLimit } from '@harness/protocol/remote-frame';
import { tabKind, terminalPageOf, type Tab, type TabsState } from '@harness/protocol/tabs';
import type { StartChoice } from '../start-commands.ts';
import type { Channels, PeerWindow } from './channel.ts';

export const formWindow = (form: string): string => `p-new-session-${form}`;

export const startText = (name: string): string => `Starting on ${name}…`;

export type FormEnd = { sessionId: string | null } | { error: string | null; lost?: true };

export type AwayForm = { done: Promise<FormEnd>; asked: Promise<boolean>; answer(choice: StartChoice): void; stop(): void };

export type AwayFormOptions = {
  channels: Pick<Channels, 'window'>;
  device: string;
  name: string;
  window: string;
  viewer: string | null;
  state: NewSessionState;
  run: { draft: Draft; id: string | undefined; left(): readonly DraftPart[]; admin?: boolean } | { command: string };
  show(ask: Ask | null): void;
  read?(file: string): Promise<Buffer>;
  waits?: { show?: number; snapshot?: number; answer?: number; back?: number };
};

const closeMs = 2_000;

const isFile = (part: DraftPart): part is FilePart => part.kind === 'file';

export function filesProblem(parts: readonly DraftPart[], name: string): string | null {
  const files = parts.filter(isFile);
  const large = files.find((file) => file.size > frameFileLimit);
  if (large !== undefined) return `${large.name} is larger than 20 MB, so it cannot go to ${name}. Remove it, or start the Session on this PC.`;
  return files.reduce((sum, file) => sum + file.size, 0) > frameFilesLimit ? `The files are larger than 100 MB together, so they cannot go to ${name}.` : null;
}

export function startAway(options: AwayFormOptions): AwayForm {
  const { name, state, run } = options;
  const waits = { show: 300, snapshot: 20_000, answer: 90_000, back: 3_000, ...options.waits };
  const read = options.read ?? ((file: string) => fs.promises.readFile(file));
  const ended = Promise.withResolvers<FormEnd>();
  const asked = Promise.withResolvers<boolean>();
  const attached = new Map<number, (answer: { part: FilePart | null; error: string | null }) => void>();
  let link: PeerWindow | null = null;
  let tab: string | null = null;
  let count = 0;
  let sent = false;
  let open = true;
  let timer: NodeJS.Timeout | undefined;
  let slow: NodeJS.Timeout | undefined;

  const show = (ask: Ask | null): void => {
    clearTimeout(slow);
    options.show(ask);
  };
  const showWait = (): void => {
    slow = setTimeout(() => show({ kind: 'wait', text: startText(name) }), waits.show);
    slow.unref();
  };
  const end = (result: FormEnd): void => {
    if (!open) return;
    open = false;
    clearTimeout(timer);
    show(null);
    if (link !== null && tab !== null && !('sessionId' in result) && result.lost !== true) {
      link.send({ type: 'save-draft', owner: `tab:${tab}`, draft: emptyDraft });
      link.send({ type: 'tab-close', tab });
    }
    if (link !== null) setTimeout(link.close, closeMs).unref();
    for (const done of attached.values()) done({ part: null, error: 'the start ended' });
    asked.resolve(false);
    ended.resolve(result);
  };
  const fail = (text: string): void => end({ error: text });
  const limit = (ms: number, text: string, lost = false): void => {
    clearTimeout(timer);
    timer = setTimeout(() => end({ error: text, ...(lost ? { lost } : {}) }), ms);
    timer.unref();
  };
  const thing = 'command' in run ? 'Terminal' : 'Session';
  const lostText = `${name} did not say that the ${thing} started. Do it again: that opens the ${thing} if it started, else it starts it.`;
  const waitForStart = (): void => limit(waits.answer, lostText, true);

  const upload = async (owner: string, parts: readonly DraftPart[]): Promise<DraftPart[]> => {
    const next: DraftPart[] = [];
    for (const part of parts) {
      if (!isFile(part)) {
        next.push(part);
        continue;
      }
      const data = await read(part.path).catch(() => null);
      if (!open || link === null) return next;
      if (data === null) throw new Error(`${part.name} cannot be read, so it did not go to ${name}.`);
      if (data.length > frameFileLimit) throw new Error(`${part.name} is larger than 20 MB, so it cannot go to ${name}.`);
      const id = ++count;
      const answer = new Promise<{ part: FilePart | null; error: string | null }>((resolve) => attached.set(id, resolve));
      limit(waits.answer, `${name} did not take ${part.name}.`);
      link.send({ type: 'attach-data', id, owner, name: part.name, mime: part.mime, data: data.toString('base64') });
      const taken = await answer;
      attached.delete(id);
      if (taken.part === null) throw new Error(`${part.name} did not go to ${name}: ${taken.error ?? 'unknown error'}.`);
      next.push({ ...taken.part, text: part.text });
    }
    return next;
  };

  const isDone = (item: Tab): boolean => ('command' in run ? terminalPageOf(item.page) !== null : tabKind(item) === 'session');

  const started = async (sessionId: string | null): Promise<void> => {
    const left = 'draft' in run ? run.left() : [];
    if (left.length > 0 && link !== null && sessionId !== null) {
      const parts = await upload(sessionId, left).catch(() => left.filter((part) => !isFile(part)));
      link.send({ type: 'save-draft', owner: sessionId, draft: draftAtEnd(parts) });
    }
    end({ sessionId });
  };

  const fill = async (tabs: TabsState): Promise<void> => {
    const held = tabs.tabs.find(isDone);
    if (held !== undefined) return end({ sessionId: held.sessionId });
    tab = tabs.tabs.find((item) => tabKind(item) === 'new-session')?.id ?? null;
    if (tab === null || link === null) return fail(`${name} opened no New Session form. Try again.`);
    link.send({ type: 'tab-page-state', tab, page: 'new-session', state });
    const parts = 'draft' in run ? await upload(`tab:${tab}`, run.draft.parts) : [];
    if (!open) return;
    sent = true;
    waitForStart();
    link.send('command' in run ? { type: 'terminal-run', tab, command: run.command } : { type: 'send-prompt', tab, ...(run.id === undefined ? {} : { id: run.id }), ...(run.admin === true ? { admin: true as const } : {}), draft: { ...run.draft, parts } });
  };

  const receive = (message: ServerMessage): void => {
    if (!open) return;
    if (message.type === 'snapshot') void fill(message.tabs).catch((error: unknown) => fail(error instanceof Error ? error.message : String(error)));
    else if (message.type === 'attached') attached.get(message.id)?.(message);
    else if (message.type === 'remote-refused') fail(message.text);
    else if (tab === null) return;
    else if (message.type === 'tabs') {
      const done = sent ? message.tabs.tabs.find((item) => item.id === tab && isDone(item)) : undefined;
      if (done !== undefined) {
        sent = false;
        void started(done.sessionId);
      }
    } else if (message.type === 'ask' && message.tab === tab) {
      if (message.ask === null) {
        show(null);
        showWait();
        waitForStart();
        return;
      }
      if (message.ask.kind === 'error') return fail(message.ask.text);
      clearTimeout(timer);
      show(message.ask.kind === 'wait' ? message.ask : { ...message.ask, on: name });
      if (message.ask.kind !== 'wait') asked.resolve(true);
    } else if (message.type === 'notice' && message.sessionId === `tab:${tab}`) fail(message.text.replace(/^(Not sent|The Prompt did not go out): /, ''));
    else if (message.type === 'draft' && message.owner === `tab:${tab}` && message.load !== true && message.draft.parts.length > 0 && sent) limit(waits.back, `${name} did not take the Prompt. Try again.`);
  };

  showWait();
  options.channels
    .window(options.device, options.window, options.viewer, {
      message: (message) => (link === null ? void queueMicrotask(() => receive(message)) : receive(message)),
      end: (error) => end(sent ? { error: lostText, lost: true } : { error }),
    })
    .then(
      (opened) => {
        link = opened;
        if (!open) opened.close();
        else limit(waits.snapshot, `${name} did not answer. Try again.`);
      },
      (error: unknown) => fail(error instanceof Error ? error.message : String(error)),
    );

  return {
    done: ended.promise,
    asked: asked.promise,
    answer(choice) {
      if (!open || link === null || tab === null) return;
      link.send({ type: 'ask-answer', tab, yes: choice === 'yes', ...(choice === 'wait' ? { wait: true } : {}) });
      if (choice === 'no') end({ error: null });
    },
    stop: () => end({ error: null }),
  };
}
