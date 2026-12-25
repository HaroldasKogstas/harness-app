import { randomUUID } from 'node:crypto';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import type { ListedSession, SessionListEvent, TranscriptEvent } from '@harness/extension-api';
import { incognitoName, inputLogLine, outputLogLine } from '@harness/protocol/incognito';
import { incognitoFolder, makeOwnFolder, ownEnvironment, removeOwnFolder, sweepOwnFolders } from '@harness/protocol/incognito-folder';
import type { Log } from '@harness/protocol/log';
import type { PipeMessage } from '@harness/protocol/pipe';
import type { Project } from '@harness/protocol/sessions';
import { realmOf, type Tab } from '@harness/protocol/tabs';
import { z } from 'zod';
import { callEach } from '../listeners.ts';
import { createSentPrompts } from '../sent-prompts.ts';
import type { TabStore } from '../tabs.ts';
import { openMemoryRows, type MemoryRows } from './rows.ts';
import { createMemoryTranscript, type MemoryTranscript } from './transcript.ts';

const Kept = z.object({
  v: z.literal(1),
  tabs: z.array(z.string()),
  home: z.string(),
  session: z.object({ sessionId: z.string(), cwd: z.string(), name: z.string().nullable(), created: z.number() }).nullable(),
  rows: z.record(z.string(), z.array(z.record(z.string(), z.unknown()))),
});

type Live = { sessionId: string; cwd: string; name: string | null; created: number; transcript: MemoryTranscript; listed: ListedSession; running: boolean };

type Place = { key: string; tabs: Set<string>; home: string; live: Live | null; ending: boolean };

export type IncognitoHost = {
  supported: boolean;
  entries: ReadonlyArray<{ key: string; data: string }>;
  running: ReadonlySet<string>;
  lines(sessionId: string): Promise<string[]>;
};

export type IncognitoOptions = {
  db: DatabaseSync;
  host: IncognitoHost;
  dataDir: string;
  claudeFolder: string;
  configFile: string;
  device: string;
  placeOf(folder: string): { project: Project | null; worktree: string | null };
  log?: Log;
};

export type IncognitoParts = {
  tabs: Pick<TabStore, 'all' | 'windowOf' | 'close' | 'subscribe'>;
  stop(sessionId: string): Promise<void>;
  ended(names: readonly string[]): void;
  left(folder: string): void;
};

export type Incognito = {
  rows: MemoryRows;
  refused(): string | null;
  setForm(tabId: string, window: string, on: boolean): boolean;
  isForm(tabId: string): boolean;
  holdsTab(tab: Pick<Tab, 'id' | 'sessionId'>): boolean;
  isHome(tabId: string): boolean;
  begin(tabId: string, cwd: string, name: string | null): string;
  undo(sessionId: string): void;
  isSession(sessionId: string): boolean;
  running(sessionId: string): boolean;
  environment(sessionId: string): Record<string, string> | null;
  filesFolder(owner: string): string | null;
  take(sessionId: string, dir: 'in' | 'out', line: string): void;
  reached(sessionId: string, uuid: string): boolean;
  over(sessionId: string): void;
  end(sessionId: string): Promise<void>;
  endAll(): Promise<void>;
  list(): ListedSession[];
  get(sessionId: string): ListedSession | undefined;
  subscribe(listener: (event: SessionListEvent) => void): () => void;
  onTranscript(listener: (event: TranscriptEvent) => void): () => void;
  replay(sessionId: string, listener: (event: TranscriptEvent) => void): void;
  connect(parts: IncognitoParts): void;
  keepAt(send: (message: PipeMessage) => void): void;
};

export const oldHostReason = 'Restart the Harness one time to use an incognito Session: the part of it that runs now is older.';

const keepMs = 200;

const removeTries = [0, 200, 500, 1000, 3000, 10_000, 30_000];

const namesOf = (tabId: string): string[] => [tabId, `tab:${tabId}`, `stash:tab:${tabId}`];

export async function openIncognito(options: IncognitoOptions): Promise<Incognito> {
  const places = new Map<string, Place>();
  const listeners = new Set<(event: SessionListEvent) => void>();
  const transcriptListeners = new Set<(event: TranscriptEvent) => void>();
  const dirty = new Set<string>();
  let timer: NodeJS.Timeout | undefined;
  let send: ((message: PipeMessage) => void) | null = null;
  let parts: IncognitoParts | null = null;

  const rows = openMemoryRows(options.db, (key) => keep(key));
  const sentPrompts = createSentPrompts(rows.db);

  const placeOfTab = (tabId: string): Place | undefined => [...places.values()].find((place) => place.tabs.has(tabId));
  const placeOfSession = (sessionId: string): Place | undefined => [...places.values()].find((place) => place.live?.sessionId === sessionId);
  const live = (sessionId: string): Live | undefined => placeOfSession(sessionId)?.live ?? undefined;

  function flush(): void {
    clearTimeout(timer);
    timer = undefined;
    if (send === null) return;
    for (const key of dirty) {
      const place = places.get(key);
      const session = place?.live ?? null;
      const data = place === undefined || place.ending ? null : JSON.stringify({ v: 1, tabs: [...place.tabs], home: place.home, session: session === null ? null : { sessionId: session.sessionId, cwd: session.cwd, name: session.name, created: session.created }, rows: rows.dump(key) } satisfies z.infer<typeof Kept>);
      send({ __host: 'keep-memory', key, data });
    }
    dirty.clear();
  }

  function keep(key: string, now = false): void {
    dirty.add(key);
    if (now) flush();
    else timer ??= setTimeout(flush, keepMs).unref();
  }

  function listedOf(session: Omit<Live, 'listed' | 'running'>): ListedSession {
    const { project, worktree } = options.placeOf(session.cwd);
    return { sessionId: session.sessionId, file: session.transcript.file, name: session.name ?? incognitoName, project, folder: session.cwd, worktree, origin: 'harness', device: options.device, created: session.created, lastActivity: session.transcript.lastAt() ?? session.created, length: session.transcript.lines(), link: null, incognito: true };
  }

  function makeLive(key: string, facts: { sessionId: string; cwd: string; name: string | null; created: number }): Live {
    const folder = path.join(incognitoFolder(options.dataDir, key), 'claude', 'projects', facts.cwd.replace(/[^a-zA-Z0-9]/g, '-'));
    const transcript = createMemoryTranscript({
      folder,
      sessionId: facts.sessionId,
      cwd: facts.cwd,
      sentPrompts: () => sentPrompts.of(facts.sessionId),
      emit(event) {
        callEach(transcriptListeners, [event]);
        const session = live(facts.sessionId);
        if (event.type !== 'lines' || event.file.agentId !== undefined || session === undefined) return;
        session.listed = { ...session.listed, lastActivity: transcript.lastAt() ?? session.created, length: transcript.lines() };
        callEach(listeners, [{ type: 'session-changed', session: session.listed }]);
      },
    });
    return { ...facts, transcript, listed: listedOf({ ...facts, transcript }), running: true };
  }

  async function removeFolder(key: string): Promise<void> {
    for (const wait of removeTries) {
      await new Promise((resolve) => setTimeout(resolve, wait).unref());
      if (removeOwnFolder(options.dataDir, key)) return;
    }
    options.log?.('incognito-folder-left', {});
    parts?.left(incognitoFolder(options.dataDir, key));
  }

  function dropForm(place: Place): void {
    places.delete(place.key);
    rows.end(place.key);
    parts?.ended([...place.tabs].flatMap(namesOf));
    keep(place.key, true);
    void removeFolder(place.key);
  }

  async function endPlace(place: Place): Promise<void> {
    if (place.ending) return;
    place.ending = true;
    const { live: session, key } = place;
    if (session === null) return dropForm(place);
    const names = [session.sessionId, ...[...place.tabs].flatMap(namesOf)];
    for (const tab of parts?.tabs.all().filter((item) => item.sessionId === session.sessionId) ?? []) parts?.tabs.close(tab.id);
    keep(key, true);
    await parts?.stop(session.sessionId).catch(() => {});
    parts?.ended(names);
    callEach(listeners, [{ type: 'session-removed', sessionId: session.sessionId }]);
    session.transcript.remove();
    places.delete(key);
    rows.end(key);
    send?.({ __host: 'keep-memory', key: session.sessionId, data: null });
    await removeFolder(key);
  }

  function follow(): void {
    const tabs = parts?.tabs;
    if (tabs === undefined) return;
    const all = tabs.all();
    for (const place of [...places.values()]) {
      if (place.ending) continue;
      const sessionId = place.live?.sessionId;
      const held = all.filter((tab) => (sessionId === undefined ? place.tabs.has(tab.id) : tab.sessionId === sessionId || (tab.sessionId === null && place.tabs.has(tab.id))));
      if (sessionId !== undefined) {
        const fresh = held.filter((tab) => !place.tabs.has(tab.id));
        for (const tab of fresh) {
          place.tabs.add(tab.id);
          rows.name(place.key, namesOf(tab.id));
        }
        if (fresh.length > 0) keep(place.key);
      }
      if (!held.some((tab) => realmOf(tabs.windowOf(tab.id) ?? '') === place.home)) void endPlace(place);
    }
  }

  for (const { key, data } of options.host.entries) {
    const kept = Kept.safeParse(JSON.parse(data));
    if (!kept.success) continue;
    const { tabs, home, session } = kept.data;
    rows.open(key, tabs.flatMap(namesOf));
    if (session !== null) rows.name(key, [session.sessionId], [session.sessionId]);
    rows.restore(key, kept.data.rows);
    const place: Place = { key, tabs: new Set(tabs), home, live: null, ending: false };
    places.set(key, place);
    if (session === null) continue;
    place.live = makeLive(key, session);
    for (const line of await options.host.lines(session.sessionId)) place.live.transcript.take(line);
    place.live.listed = listedOf(place.live);
    place.live.running = options.host.running.has(session.sessionId);
    if (!place.live.running) place.live.transcript.end();
  }
  if (options.host.supported) sweepOwnFolders(options.dataDir, new Set(places.keys()));

  return {
    rows,
    refused: () => (options.host.supported ? null : oldHostReason),
    setForm(tabId, window, on) {
      const place = placeOfTab(tabId);
      if (!on) {
        if (place === undefined || place.live !== null) return false;
        places.delete(place.key);
        rows.giveForm(place.key);
        keep(place.key, true);
        void removeFolder(place.key);
        return true;
      }
      if (place !== undefined || !options.host.supported) return false;
      places.set(tabId, { key: tabId, tabs: new Set([tabId]), home: realmOf(window), live: null, ending: false });
      rows.open(tabId, namesOf(tabId));
      rows.takeForm(tabId);
      keep(tabId, true);
      return true;
    },
    isForm: (tabId) => placeOfTab(tabId)?.live === null,
    holdsTab: (tab) => placeOfTab(tab.id) !== undefined || (tab.sessionId !== null && live(tab.sessionId) !== undefined),
    isHome: (tabId) => {
      const place = placeOfTab(tabId);
      return place !== undefined && realmOf(parts?.tabs.windowOf(tabId) ?? '') === place.home;
    },
    begin(tabId, cwd, name) {
      const place = placeOfTab(tabId);
      if (place === undefined) throw new Error('This form is not incognito.');
      const sessionId = randomUUID();
      makeOwnFolder({ dataDir: options.dataDir, claudeFolder: options.claudeFolder, configFile: options.configFile }, place.key);
      rows.name(place.key, [sessionId], [sessionId]);
      place.live = makeLive(place.key, { sessionId, cwd, name, created: Date.now() });
      keep(place.key, true);
      callEach(listeners, [{ type: 'session-added', session: place.live.listed }]);
      return sessionId;
    },
    undo(sessionId) {
      const place = placeOfSession(sessionId);
      if (place?.live == null) return;
      place.live.transcript.remove();
      place.live = null;
      callEach(listeners, [{ type: 'session-removed', sessionId }]);
      send?.({ __host: 'keep-memory', key: sessionId, data: null });
      keep(place.key, true);
    },
    isSession: (sessionId) => live(sessionId) !== undefined,
    running: (sessionId) => live(sessionId)?.running === true,
    environment(sessionId) {
      const place = placeOfSession(sessionId);
      return place === undefined ? null : ownEnvironment(incognitoFolder(options.dataDir, place.key), options.claudeFolder);
    },
    filesFolder(owner) {
      const place = owner.startsWith('tab:') ? placeOfTab(owner.slice('tab:'.length)) : placeOfSession(owner);
      return place === undefined ? null : path.join(incognitoFolder(options.dataDir, place.key), 'files');
    },
    take(sessionId, dir, line) {
      const session = live(sessionId);
      if (session === undefined) return;
      const kept = dir === 'out' ? outputLogLine(line) : inputLogLine(line);
      if (kept !== null) session.transcript.take(kept);
      if (dir === 'in') session.transcript.sent(line);
    },
    reached: (sessionId, uuid) => live(sessionId)?.transcript.reached(uuid) === true,
    over(sessionId) {
      const session = live(sessionId);
      if (session === undefined) return;
      session.running = false;
      session.transcript.end();
    },
    async end(sessionId) {
      const place = placeOfSession(sessionId);
      if (place !== undefined) await endPlace(place);
    },
    async endAll() {
      await Promise.all([...places.values()].map(endPlace));
    },
    list: () => [...places.values()].flatMap((place) => (place.live === null || place.ending ? [] : [place.live.listed])),
    get: (sessionId) => live(sessionId)?.listed,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    onTranscript(listener) {
      transcriptListeners.add(listener);
      return () => transcriptListeners.delete(listener);
    },
    replay(sessionId, listener) {
      live(sessionId)?.transcript.replay(listener);
    },
    connect(given) {
      parts = given;
      given.tabs.subscribe(follow);
      follow();
    },
    keepAt(given) {
      send = given;
      for (const { key } of options.host.entries) if (!places.has(key)) dirty.add(key);
      flush();
    },
  };
}
