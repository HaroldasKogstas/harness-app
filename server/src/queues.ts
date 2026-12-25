import { randomUUID } from 'node:crypto';
import type { QueueRow } from '@harness/protocol';
import { agentPartsOf, agentRowText, type AgentMessage } from '@harness/protocol/agent-message';
import { draftAtEnd, draftText, fileNames, isCommand, type Draft, type DraftPart } from '@harness/protocol/draft';
import type { Drafts } from './drafts.ts';
import { callEach } from './listeners.ts';
import type { Queued, QueueStore } from './queue.ts';

export type QueueSession = {
  view(): { state: string };
  queue(uuid: string, parts: readonly DraftPart[], priority: 'next' | 'now'): boolean;
  send(parts: readonly DraftPart[]): boolean;
  cancel(uuid: string): void;
  interrupt(): void;
};

export type Queues = {
  add(sessionId: string, parts: readonly DraftPart[], id?: string): void;
  remove(uuid: string): { sessionId: string; parts: DraftPart[] } | null;
  edit(uuid: string): DraftPart[] | null;
  move(sessionId: string, order: readonly string[]): void;
  sendNow(sessionId: string, uuid?: string, draft?: readonly DraftPart[]): void;
  takeBack(sessionId: string): DraftPart[];
  flush(sessionId: string): boolean;
  pending(sessionId: string): boolean;
  stop(sessionId: string): void;
  edge(sessionId: string, edge: 'tools' | 'end'): void;
  release(attached: ReadonlySet<string>): void;
  ended(sessionId: string): void;
  recheck(sessionId: string): void;
  all(): Record<string, QueueRow[]>;
  subscribe(listener: (sessionId: string, rows: QueueRow[]) => void): () => void;
};

const alone = (item: Queued): boolean => item.later || agentPartsOf(item.parts) !== null;

function rowText(parts: readonly DraftPart[]): string {
  const agent = agentPartsOf(parts);
  return agent === null ? draftText(parts) : agentRowText(agent);
}

export function joined(groups: ReadonlyArray<readonly DraftPart[]>, between: string): DraftPart[] {
  let id = 0;
  const numbered = (parts: readonly DraftPart[]): DraftPart[] => parts.map((part) => (part.kind === 'paste' ? { ...part, id: ++id } : part));
  return groups.filter((parts) => parts.length > 0).flatMap((parts, index) => (index === 0 ? numbered(parts) : [{ kind: 'text' as const, text: between }, ...numbered(parts)]));
}

export function createQueues(options: { store: QueueStore; sessions: { get(sessionId: string): QueueSession | undefined }; paused?: (sessionId: string) => boolean; starts?: (sessionId: string, message: AgentMessage) => boolean }): Queues {
  const { store } = options;
  const listeners = new Set<(sessionId: string, rows: QueueRow[]) => void>();
  const rowsOf = (sessionId: string): QueueRow[] => store.list(sessionId).map((item) => ({ uuid: item.uuid, text: rowText(item.parts), later: item.later, ...(item.parts.some((part) => part.kind === 'file') ? { files: fileNames(item.parts) } : {}) }));
  const changed = (sessionId: string): void => callEach(listeners, [sessionId, rowsOf(sessionId)]);
  const session = (sessionId: string): QueueSession | undefined => options.sessions.get(sessionId);

  function letGo(sessionId: string, item: Queued): void {
    if (item.held) session(sessionId)?.cancel(item.uuid);
  }

  function starts(sessionId: string, item: Queued): boolean {
    const agent = agentPartsOf(item.parts);
    if (agent === null || options.starts?.(sessionId, agent) !== false) return true;
    letGo(sessionId, item);
    store.remove(item.uuid);
    return false;
  }

  function give(sessionId: string, item: Queued): void {
    if (item.later || options.paused?.(sessionId) === true || session(sessionId)?.view().state !== 'running' || !starts(sessionId, item)) return;
    if (session(sessionId)?.queue(item.uuid, item.parts, 'next') === true) store.hold(item.uuid, true);
  }

  function goOut(sessionId: string): boolean {
    const current = session(sessionId);
    const items = store.list(sessionId);
    if (current === undefined || items.length === 0 || current.view().state === 'running' || options.paused?.(sessionId) === true) return false;
    const prompts = items.filter((item) => !alone(item));
    if (prompts.length > 0 && current.send(joined(prompts.map((item) => item.parts), '\n\n'))) for (const item of prompts) store.remove(item.uuid);
    for (const item of items.filter(alone)) {
      if (current.view().state === 'running') give(sessionId, item);
      else if (starts(sessionId, item) && current.send(item.parts)) store.remove(item.uuid);
    }
    changed(sessionId);
    return true;
  }

  return {
    add(sessionId, parts, id) {
      const item = store.add(sessionId, parts, isCommand(parts), id);
      give(sessionId, item);
      changed(sessionId);
    },
    remove(uuid) {
      const item = store.find(uuid);
      if (item === null) return null;
      letGo(item.sessionId, item);
      store.remove(uuid);
      changed(item.sessionId);
      return agentPartsOf(item.parts) === null ? { sessionId: item.sessionId, parts: item.parts } : null;
    },
    edit(uuid) {
      const item = store.find(uuid);
      if (item === null) return null;
      letGo(item.sessionId, item);
      store.remove(uuid);
      changed(item.sessionId);
      const agent = agentPartsOf(item.parts);
      return agent === null ? item.parts : [{ kind: 'text', text: agent.text }];
    },
    move(sessionId, order) {
      const items = store.list(sessionId);
      for (const item of items) letGo(sessionId, item);
      store.move(sessionId, order);
      for (const item of store.list(sessionId)) {
        store.hold(item.uuid, false);
        give(sessionId, { ...item, held: false });
      }
      changed(sessionId);
    },
    sendNow(sessionId, uuid, draft = []) {
      const current = session(sessionId);
      if (current === undefined) return;
      const running = current.view().state === 'running';
      const items = store.list(sessionId).filter((item) => (uuid === undefined ? !alone(item) : item.uuid === uuid) && !(running && item.later)).filter((item) => starts(sessionId, item));
      if (running && isCommand(draft)) {
        store.add(sessionId, draft, true);
        draft = [];
      }
      for (const item of items) {
        letGo(sessionId, item);
        store.hold(item.uuid, false);
      }
      const parts = joined([...items.map((item) => item.parts), draft], '\n\n');
      const taken = parts.length === 0 || (running ? current.queue(randomUUID(), parts, 'now') : current.send(parts));
      if (taken) for (const item of items) store.remove(item.uuid);
      changed(sessionId);
    },
    takeBack(sessionId) {
      const items = store.list(sessionId).filter((item) => agentPartsOf(item.parts) === null);
      for (const item of items) {
        letGo(sessionId, item);
        store.remove(item.uuid);
      }
      changed(sessionId);
      return joined(items.map((item) => item.parts), '\n');
    },
    flush: goOut,
    pending: (sessionId) => store.list(sessionId).length > 0 && options.paused?.(sessionId) !== true,
    stop(sessionId) {
      for (const item of store.list(sessionId)) {
        letGo(sessionId, item);
        store.hold(item.uuid, false);
      }
      session(sessionId)?.interrupt();
    },
    edge(sessionId, edge) {
      const held = store.list(sessionId).filter((item) => item.held);
      for (const item of held) store.remove(item.uuid);
      if (held.length > 0) changed(sessionId);
      if (edge === 'end') goOut(sessionId);
    },
    release(attached) {
      for (const sessionId of store.sessions()) {
        if (attached.has(sessionId)) continue;
        for (const item of store.list(sessionId)) store.hold(item.uuid, false);
      }
    },
    ended(sessionId) {
      for (const item of store.list(sessionId)) if (item.held) store.hold(item.uuid, false);
    },
    recheck(sessionId) {
      const held = store.list(sessionId).filter((item) => item.held);
      if (held.filter((item) => !starts(sessionId, item)).length > 0) changed(sessionId);
    },
    all: () => Object.fromEntries(store.sessions().map((sessionId) => [sessionId, rowsOf(sessionId)])),
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

export function backIntoDraft(drafts: Pick<Drafts, 'load' | 'save'>, owner: string, parts: readonly DraftPart[], asked = false): Draft {
  const current = drafts.load(owner);
  const end = draftAtEnd(parts.filter((part) => part.kind !== 'file')).cursor;
  const draft = { parts: joined([parts, current.parts], '\n'), cursor: asked || current.parts.length === 0 ? end : end + 1 + current.cursor };
  drafts.save(owner, draft);
  return draft;
}
