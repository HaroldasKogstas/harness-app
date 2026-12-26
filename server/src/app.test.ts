import type { MarkName, MarksView, MarkTarget, SeenAction } from '@harness/protocol/sessions';
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import type { HarnessConfig } from '@harness/protocol/config';
import { keepGoing as keepGoingCall } from '../../tools/keep-going.ts';
import { diffReview } from '../../test/helpers/real-extensions.ts';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import WebSocket from 'ws';
import { openChannels } from './devices/channel.ts';
import { openDevices, type Devices } from './devices/devices.ts';
import type { FileChange } from '@harness/protocol/diffs';
import { loadIdentity } from './devices/identity.ts';
import { createDeviceMessages } from './devices/messages.ts';
import type { FileCopies } from './devices/file-copies.ts';
import { createNetworkFiles } from './devices/network-files.ts';
import { createSigner } from './devices/signed.ts';
import { fakeTailscale } from './devices/tailscale.ts';
import type { ListedSession, RegistryProcess, SessionList, SessionListEvent, SessionRegistry, SessionState } from '@harness/extension-api';
import type { ClientMessage, LimitHitEvent, LimitView, ServerMessage } from '@harness/protocol';
import type { BuildsList } from '@harness/protocol/builds';
import { draftText, type DraftPart } from '@harness/protocol/draft';
import { defaultSettings, defaultStatusLine } from '@harness/protocol/settings';
import { startEngineServer, type EngineServer, type EngineServerOptions } from './app.ts';
import { openChats, type Chats } from './chat/chats.ts';
import { createDrafts } from './drafts.ts';
import { createStashes } from './stashes.ts';
import { createAttachments } from './attachments.ts';
import { createEngines } from './engines.ts';
import { openExtensionStores } from './extension-stores.ts';
import { startExtensions } from './extensions.ts';
import { migrations } from './migrations.ts';
import { openAcceptedProcesses, openElsewhere } from './elsewhere.ts';
import { createRenames } from './rename.ts';
import { createShutdown, type Shutdown } from './shutdown.ts';
import type { PipeMessage } from '@harness/protocol/pipe';
import { createForks } from './fork.ts';
import { openLaunchStore } from './launch-store.ts';
import { agentPrompt } from '@harness/protocol/agent-message';
import { openToolSessions } from './agent-tools.ts';
import { createAgentCalls } from './agent-reach.ts';
import { createQueueStore } from './queue.ts';
import { createQueues, type Queues } from './queues.ts';
import { openFolderTrust } from './trust.ts';
import { emptySideChat } from '@harness/protocol/side-chat';
import { gitEnv, openSessionFolders, openWorktreeRecord } from './worktrees.ts';
import { createNewSessions } from './new-sessions.ts';
import { openProjectViews } from './project-views.ts';
import { openSearchIndex, type SearchIndex } from './search/search-index.ts';
import { createGrants } from './grants.ts';
import { createHistory, type History } from './history/history.ts';
import { createSentPrompts } from './sent-prompts.ts';
import { createSession } from './session.ts';
import { watchSettings, type SettingsWatcher } from './settings.ts';
import { openSideStore, type SideStore } from './side-store.ts';
import { openSessionStates } from './states/session-states.ts';
import { openTabs } from './tabs.ts';
import { readSession } from './transcript/reader.ts';
import { noSeen } from '../../test/helpers/no-seen.ts';
import { chatFakes } from '../../test/helpers/chat-fakes.ts';
import { endChildren } from '../../test/helpers/end-children.ts';
import { sessionHooks } from '../../test/helpers/session-fakes.ts';
import { createCuts } from './cuts.ts';
import { createTurnRecords } from './turn-records.ts';
import { openLastUsed } from './last-used.ts';
import { newSessionStateOf, noProjectSettings, type ProjectSettings } from '@harness/protocol/launch';
import { noNetworks, type Networks } from '@harness/protocol/network-paths';
import { terminalPageOf, type TabsState } from '@harness/protocol/tabs';
import { createTerminals, type ChannelEvents, type TerminalLink, type TerminalRequest } from './terminals.ts';
import { openRecentCommands } from './recent-commands.ts';
import { hostStartRunner, startCheck, type StartEvents } from './start-commands.ts';
import { hostCommands, hostKeepsCommands } from './host-link.ts';
import { randomUUID } from 'node:crypto';
import net from 'node:net';
import { createLineSplitter } from '@harness/protocol/lines';
import { hostLine, parseHostLine } from '@harness/protocol/pipe';
import { sessionGuard } from '@harness/protocol/sessions';

const repo = path.join(import.meta.dirname, '..', '..');
const token = 'c'.repeat(64);

let tmp: string;
let server: EngineServer | undefined;
let store: SideStore | undefined;
let settings: SettingsWatcher | undefined;
let search: SearchIndex | undefined;
let sessionStates: ReturnType<typeof openSessionStates> | undefined;
let chats: Chats | undefined;
let sessions: SessionList & { emit(event: SessionListEvent): void };
let registry: SessionRegistry & { change(processes: RegistryProcess[]): void };
let queues: Queues | undefined;
let shutdown: Shutdown | undefined;
let liveEngines: ReturnType<typeof createEngines> | undefined;
const toHost: PipeMessage[] = [];

function memoryList(listed: ListedSession[]): SessionList & { emit(event: SessionListEvent): void } {
  const listeners = new Set<(event: SessionListEvent) => void>();
  return {
    list: () => listed,
    get: (sessionId) => listed.find((item) => item.sessionId === sessionId),
    links: (sessionId) => ({ link: null, forks: [], children: [], chain: [sessionId], newest: sessionId }),
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    emit(event) {
      for (const listener of listeners) listener(event);
    },
  };
}

function memoryRegistry(processes: RegistryProcess[]): SessionRegistry & { change(processes: RegistryProcess[]): void } {
  const listeners = new Set<(processes: readonly RegistryProcess[]) => void>();
  let current = processes;
  return {
    processes: () => current,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    change(next) {
      current = next;
      for (const listener of listeners) listener(current);
    },
  };
}

const settingsFile = (): string => path.join(tmp, 'data', 'settings.json');

let extra: Partial<EngineServerOptions> = {};

let extraExtensions: Array<{ name: string; load: () => Promise<unknown> }> = [];

let gitDiff = async (_folder: string, _kind: string): Promise<FileChange[] | null> => null;

beforeEach(() => {
  extra = {};
  extraExtensions = [];
  gitDiff = async () => null;
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-app-'));
  for (const dir of ['claude', 'project', 'ui', 'data']) fs.mkdirSync(path.join(tmp, dir));
  fs.copyFileSync(path.join(repo, 'test', 'fixtures', 'runs', 'hello.jsonl'), path.join(tmp, 'claude', 'fake-engine-run.jsonl'));
  fs.writeFileSync(path.join(tmp, 'ui', 'index.html'), '<!doctype html><title>Harness</title>');
  fs.writeFileSync(settingsFile(), '{}');
  sessions = memoryList([]);
  registry = memoryRegistry([]);
  queues = undefined;
  shutdown = undefined;
  toHost.length = 0;
});

async function stop(): Promise<void> {
  await server?.close();
  await search?.close();
  chats?.close();
  store?.close();
  settings?.close();
  server = undefined;
  search = undefined;
  chats = undefined;
  store = undefined;
  settings = undefined;
}

afterEach(async () => {
  await stop();
  await endChildren(spawnedChildren);
  await fs.promises.rm(tmp, { recursive: true, force: true });
});

const limitView: LimitView = { limit: 'five_hour', name: '5-hour limit', percent: 31, resetsAt: 1793487000000, asOf: 1793480000000, source: 'usage-run', forecast: null };
let shownCalls: boolean[] = [];
const limitListeners = new Set<(limit: LimitView) => void>();
const hitListeners = new Set<(event: LimitHitEvent) => void>();
const fakeHits = {
  subscribe(listener: (event: LimitHitEvent) => void) {
    hitListeners.add(listener);
    return () => hitListeners.delete(listener);
  },
};
const fakeLimits = {
  latest: () => [limitView],
  subscribe(listener: (limit: LimitView) => void) {
    limitListeners.add(listener);
    return () => limitListeners.delete(listener);
  },
  windowShown: (shown: boolean) => void shownCalls.push(shown),
};

const asked: string[] = [];
const sessionActions = {
  openInApp: async (sessionId: string) => (asked.push(`app ${sessionId}`), sessionId === 'broken' ? 'claude --desktop ended with code 1: made up' : null),
  showInExplorer: async (sessionId: string) => (asked.push(`explorer ${sessionId}`), null),
  openInEditor: async (file: string, line: number | null) => (asked.push(`rider ${line} ${file}`), null),
  showPath: async (target: string) => (asked.push(`explorer path ${target}`), null),
  openPath: async (target: string) => (asked.push(`open path ${target}`), null),
  openShared: async (action: string, target: { path: string; folder: boolean }) => (asked.push(`shared ${action} ${target.folder ? 'folder' : 'file'} ${target.path}`), null),
  showProject: async (project: string) => (asked.push(`explorer ${project}`), null),
};

const spawnedArgs: string[][] = [];
const spawnedCwds: string[] = [];
const spawnedChildren: ChildProcess[] = [];

let seenCalls: unknown[] = [];
const viewWindows = new Set<object>();
const markListeners = new Set<(view: MarksView) => void>();
const seenFake = {
  view(window: object, view: { focused: boolean; away: boolean } | null) {
    if (view === null && !viewWindows.delete(window)) return;
    if (view !== null) viewWindows.add(window);
    seenCalls.push(view);
  },
  mark: (sessionId: string, action: SeenAction) => void seenCalls.push({ sessionId, action }),
};
const marksFake = {
  all: (): MarksView => ({ sessions: {}, projects: {} }),
  set(target: MarkTarget, mark: MarkName, on: boolean) {
    seenCalls.push({ target, mark, on });
    for (const listener of markListeners) listener({ sessions: { s1: { pinned: on, unimportant: false, archived: false } }, projects: {} });
  },
  order: (sessionIds: readonly string[]) => void seenCalls.push({ order: sessionIds }),
  subscribe(listener: (view: MarksView) => void) {
    markListeners.add(listener);
    return () => markListeners.delete(listener);
  },
};

async function start(): Promise<EngineServer> {
  store = openSideStore(path.join(tmp, 'data'), migrations);
  const sentPrompts = createSentPrompts(store.db);
  const grants = createGrants(store.db);
  const engines = createEngines(({ launch, resume }) =>
    createSession({
      ...sessionHooks(),
      enginePath: path.join(repo, 'tools', 'fake-engine.ts'),
      cwd: launch?.cwd ?? path.join(tmp, 'project'),
      launch,
      resume: resume?.sessionId,
      allowedTools: resume?.allowedTools,
      sentPrompts,
      grants,
      onGone: (sessionId) => void engines.stop(sessionId, false),
      spawn: (options) => {
        spawnedArgs.push(options.args);
        spawnedCwds.push(options.cwd ?? '');
        const child = spawn(options.command, options.args, {
          cwd: options.cwd,
          env: { Path: process.env.Path ?? process.env.PATH, SystemRoot: process.env.SystemRoot, ...options.env, CLAUDE_CONFIG_DIR: path.join(tmp, 'claude') },
          stdio: ['pipe', 'pipe', 'pipe'],
          windowsHide: true,
        });
        spawnedChildren.push(child);
        return child;
      },
    }),
  );
  liveEngines = engines;
  shutdown = createShutdown({ engines: { ids: () => Object.keys(engines.states()), hold: (sessionId) => engines.get(sessionId)?.hold() ?? null, waiting: (sessionId) => (engines.get(sessionId)?.view().waits.length ?? 0) > 0, stop: (sessionId) => engines.stop(sessionId), subscribe: (listener) => engines.subscribe((sessionId) => listener(sessionId)) }, toHost: (message) => void toHost.push(message) });
  settings = watchSettings(settingsFile());
  const states = openSessionStates({ transcripts: { ready: Promise.resolve(), subscribe: () => () => {} }, sessions: { ready: Promise.resolve(), list: () => [] }, registry });
  sessionStates = states;
  const extensions = startExtensions([{ name: 'sample', load: () => import('../../test/extensions/sample/server.ts') }, ...extraExtensions] as Parameters<typeof startExtensions>[0], {
    isOn: () => true,
    stores: openExtensionStores(store.db),
    core: { transcripts: { readSession, subscribe: () => () => {} }, sessions, registry, harnessEvents: { list: () => [], subscribe: () => () => {} }, states, usage: { totals: async () => ({ input: 0, output: 0, cached: 0, total: 0, cost: 0, noPrice: [], workMs: 0, linesAdded: 0, linesRemoved: 0, words: { you: { words: 0, chars: 0 }, claude: { words: 0, chars: 0 } } }), sums: async () => ({ buckets: [], projects: [], sessions: [], noPrice: [] }), wordSums: async () => ({ buckets: [] }), stats: async () => ({ heatmap: [], streaks: { current: 0, longest: 0, activeDays: 0 }, sessionsByOrigin: {}, promptsByOrigin: {}, workMs: 0, peakHour: null, linesByProject: [], models: [], favoriteModel: null, efforts: [], fastShare: 0, cacheShare: 0, averageContext: 0, tools: [], subagents: 0, webSearches: 0, webFetches: 0, compactions: { manual: 0, auto: 0 }, apiErrors: [], limitHits: 0, records: { biggestDay: null, longestSession: null, costliestSession: null }, limitHistory: [] }), heatmap: async () => [], ranks: async () => ({ models: [], projects: [] }), partialBefore: async () => null, progress: async () => ({ filling: false, done: 0, total: 0 }), subscribe: () => () => {} }, limits: { latest: async () => [], subscribe: () => () => {}, failedAt: async () => null, subscribeRun: () => () => {}, hits: async () => [], subscribeHits: () => () => {} }, ...noSeen, pageStates: { get: async () => null, set: async () => {} }, git: { facts: async () => null, watch: () => () => {}, diff: async (folder: string, kind: string) => gitDiff(folder, kind) }, context: { get: async () => null, detail: async () => null, subscribe: () => () => {} }, place: { of: async () => ({ extraFolders: [], engine: null }), subscribe: () => () => {} }, mcp: { status: async () => null, reconnect: async () => {}, toggle: async () => {}, subscribe: () => () => {} }, tasks: { list: async () => null, stop: async () => {}, output: async () => '', subscribe: () => () => {} }, },
  });
  search = openSearchIndex({ dataDir: path.join(tmp, 'data'), claudeFolder: path.join(tmp, 'claude'), log: () => {}, transcripts: { subscribe: () => () => {} } });
  chats = openChats({ ...chatFakes(), sessions, transcripts: { readSession, subscribe: () => () => {} }, search });
  const turnRecords = createTurnRecords(store.db);
  server = await startEngineServer({ port: 0, seen: seenFake, marks: marksFake, token, uiDir: path.join(tmp, 'ui'), engines, tabs: openTabs(store.db), projectViews: openProjectViews(store.db), sessionActions, newSessions: createNewSessions({ claudeFolder: path.join(tmp, 'claude'), scratchFolder: path.join(tmp, 'project'), sessions }), launches: openLaunchStore(store.db), grants, forks: createForks({ claudeFolder: path.join(tmp, 'claude'), db: store.db, sessions, readSession, launches: openLaunchStore(store.db), grants, newSessions: createNewSessions({ claudeFolder: path.join(tmp, 'claude'), scratchFolder: path.join(tmp, 'project'), sessions }) }), renames: createRenames({ claudeFolder: path.join(tmp, 'claude'), sessions }), folderTrust: openFolderTrust({ db: store.db, configFile: path.join(tmp, 'claude', '.claude.json') }), worktrees: openWorktreeRecord(store.db), sessionFolders: openSessionFolders(store.db), elsewhere: openElsewhere({ registry, owned: () => new Set([4242]), accepted: openAcceptedProcesses(store.db) }), queues: queues ?? createQueues({ store: createQueueStore(store.db), sessions: engines, paused: () => shutdown?.holds() === true }), drafts: createDrafts(store.db), stashes: createStashes(store.db, { unsent: () => {} }), attachments: createAttachments(path.join(tmp, 'data')), settings, extensions, sessions, registry, states, chats, limits: fakeLimits, limitHits: fakeHits, builds: fakeBuilds, shutdown, records: turnRecords, cuts: createCuts(turnRecords), onCutOff: () => {}, toolSessions: openToolSessions(store.db), ...extra } as EngineServerOptions);
  return server;
}

type Reply = { status: number; headers: http.IncomingHttpHeaders; body: string };

function request(port: number, headers: Record<string, string>, method = 'GET', urlPath = '/'): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path: urlPath, headers }, (res) => {
      let body = '';
      res.on('data', (chunk: Buffer) => (body += chunk.toString()));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body }));
    });
    req.on('error', reject);
    req.end();
  });
}

const good = (port: number): Record<string, string> => ({
  Host: `127.0.0.1:${port}`,
  Origin: `http://127.0.0.1:${port}`,
  Cookie: `harness_token=${token}`,
});

function openSocket(port: number, headers: Record<string, string>, socketPath = '/ws'): { socket: WebSocket; messages: ServerMessage[]; next(type: string): Promise<ServerMessage> } {
  const socket = new WebSocket(`ws://127.0.0.1:${port}${socketPath}`, { headers });
  const messages: ServerMessage[] = [];
  const waiters: Array<{ type: string; resolve: (message: ServerMessage) => void }> = [];
  socket.on('message', (data) => {
    const message = JSON.parse(String(data)) as ServerMessage;
    messages.push(message);
    for (const waiter of waiters.filter((w) => w.type === message.type)) {
      waiters.splice(waiters.indexOf(waiter), 1);
      waiter.resolve(message);
    }
  });
  return {
    socket,
    messages,
    next: (type) => {
      const seen = messages.find((m) => m.type === type);
      return seen !== undefined ? Promise.resolve(seen) : new Promise((resolve) => waiters.push({ type, resolve }));
    },
  };
}

const { port: _port, pipeName: _pipeName, claudeFolder: _claudeFolder, devicePort: _devicePort, ...pageDefaults } = defaultSettings;

const builds = {
  list: { builds: [], last: null } as BuildsList,
  listeners: new Set<() => void>(),
  requests: [] as unknown[],
  answers: [] as (() => void)[],
};

const fakeBuilds = {
  list: () => builds.list,
  subscribe(listener: () => void) {
    builds.listeners.add(listener);
    return () => builds.listeners.delete(listener);
  },
  request(message: unknown): Promise<void> {
    builds.requests.push(message);
    return new Promise((resolve) => builds.answers.push(resolve));
  },
};

type Snapshot = Extract<ServerMessage, { type: 'snapshot' }>;

async function engineState(client: { messages: ServerMessage[] }, sessionId: string, state: string): Promise<void> {
  await expect.poll(() => client.messages.some((m) => m.type === 'engine' && m.sessionId === sessionId && m.engine?.state === state), { timeout: 15000 }).toBe(true);
}

function fakeAdmin() {
  const on = new Set<string>();
  const calls: Array<[id: string, on: boolean, by: string | null]> = [];
  const mode: NonNullable<EngineServerOptions['adminMode']> = {
    set: (id, wanted, by = null) => {
      calls.push([id, wanted, by]);
      if (wanted) on.add(id);
      else on.delete(id);
    },
    move: (from, to) => void (on.delete(from) && on.add(to)),
    offAll: () => on.clear(),
    again: () => {},
    views: () => ({}),
    recent: () => [],
    subscribe: () => () => {},
    logFile: () => null,
  };
  return { on, calls, mode };
}

async function snapshotOf(port: number): Promise<Snapshot> {
  const client = openSocket(port, good(port));
  const snapshot = (await client.next('snapshot')) as Snapshot;
  client.socket.close();
  return snapshot;
}

async function draftOf(port: number, owner: string): Promise<unknown> {
  const client = openSocket(port, good(port));
  await client.next('snapshot');
  client.socket.send(JSON.stringify({ type: 'draft-load', owner }));
  const message = (await client.next('draft')) as Extract<ServerMessage, { type: 'draft' }>;
  client.socket.close();
  return message.draft;
}

function realHistory(): History {
  let real: History | undefined;
  const history = (): History => (real ??= createHistory({ db: (store as SideStore).db, claudeFolder: path.join(tmp, 'claude'), sessions: { list: () => [] } }));
  return {
    entries: (sessionId, project) => history().entries(sessionId, project),
    search: (sessionId, project) => history().search(sessionId, project),
    unsent: (project, sessionId, parts, owner) => history().unsent(project, sessionId, parts, owner),
    drop: (owner) => history().drop(owner),
    release: (owner) => history().release(owner),
  };
}

type Unsent = { project: string; sessionId: string | null; text: string; owner: string | null };

function unsentCalls(): { calls: Unsent[]; history: History } {
  const calls: Unsent[] = [];
  return { calls, history: { entries: async () => [], search: async () => [], unsent: (project, sessionId, parts, owner) => void calls.push({ project, sessionId, text: parts.map((part) => part.text).join(''), owner: owner ?? null }), drop: () => {}, release: () => {} } };
}

describe('engine server', () => {
  test('a page that is still open after an update gets the files of its own build, and nothing else of an older build', async () => {
    const older = path.join(tmp, 'older');
    fs.mkdirSync(path.join(older, 'assets'), { recursive: true });
    fs.mkdirSync(path.join(tmp, 'ui', 'assets'), { recursive: true });
    fs.writeFileSync(path.join(older, 'assets', 'worker-old.js'), 'old');
    fs.writeFileSync(path.join(older, 'secret.txt'), 'secret');
    fs.writeFileSync(path.join(tmp, 'ui', 'assets', 'worker-new.js'), 'new');
    extra = { olderUi: () => [older] };
    const { port } = await start();
    const read = async (name: string): Promise<string | number> => {
      const response = await fetch(`http://127.0.0.1:${port}${name}`, { headers: good(port) });
      return response.ok ? response.text() : response.status;
    };
    expect(await Promise.all(['/assets/worker-new.js', '/assets/worker-old.js', '/assets/gone.js', '/secret.txt', '/assets/%2e%2e/secret.txt', '/assets/..%5csecret.txt'].map(read))).toEqual(['new', 'old', 404, 404, 404, 404]);
  });

  test('serves the UI with a strict Content Security Policy, which allows inline styles only for xterm', async () => {
    const { port } = await start();

    const reply = await request(port, good(port));

    expect(reply.status).toBe(200);
    expect(reply.body).toContain('<title>Harness</title>');
    const csp = String(reply.headers['content-security-policy']);
    expect(csp).toContain("script-src 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("style-src 'self' 'unsafe-inline'");
    expect(csp.split('; ').filter((part) => /unsafe-inline|unsafe-eval/.test(part))).toEqual(["style-src 'self' 'unsafe-inline'"]);
  });

  test('accepts the token in a header and the localhost Host', async () => {
    const { port } = await start();

    const reply = await request(port, { Host: `localhost:${port}`, 'X-Harness-Token': token });

    expect(reply.status).toBe(200);
  });

  test.each([
    ['a foreign Host', (port: number) => ({ ...good(port), Host: `evil.example:${port}` })],
    ['a Host with another port', (port: number) => ({ ...good(port), Host: `127.0.0.1:${port + 1}` })],
    ['a foreign Origin', (port: number) => ({ ...good(port), Origin: 'http://evil.example' })],
    ['a null Origin', (port: number) => ({ ...good(port), Origin: 'null' })],
    ['no token', (port: number) => ({ Host: `127.0.0.1:${port}`, Origin: `http://127.0.0.1:${port}` })],
    ['a wrong token', (port: number) => ({ ...good(port), Cookie: `harness_token=${'d'.repeat(64)}` })],
  ])('gives 403 to a request with %s', async (_name, headers) => {
    const { port } = await start();

    expect((await request(port, headers(port))).status).toBe(403);
  });

  test('the keep-going command line tool reaches the engine server with the token, and a call with no token gets 403', async () => {
    const calls: unknown[] = [];
    extra = { keepGoing: { set: () => {}, views: () => ({}), subscribe: () => () => {}, request: async (input) => (calls.push(input), { ok: true, text: 'Keep going is on.' }) } };
    const { port } = await start();
    const tokenFile = path.join(tmp, 'token');
    fs.writeFileSync(tokenFile, token);
    expect(await keepGoingCall({ port, tokenFile } as HarnessConfig, { action: 'on', pid: 60 })).toEqual({ ok: true, text: 'Keep going is on.' });
    expect(calls).toEqual([{ action: 'on', pid: 60 }]);
    fs.writeFileSync(tokenFile, 'd'.repeat(64));
    expect(await keepGoingCall({ port, tokenFile } as HarnessConfig, { action: 'off', pid: 60 })).toEqual({ ok: false, text: 'The engine server answered with status 403.' });
    expect(calls).toHaveLength(1);
  });

  test('gives 403 to a WebSocket upgrade with a foreign Origin', async () => {
    const { port } = await start();
    const { socket } = openSocket(port, { ...good(port), Origin: 'http://evil.example' });

    const status = await new Promise((resolve) => socket.on('unexpected-response', (_req, res) => resolve(res.statusCode)));

    expect(status).toBe(403);
  });

  test('a client that resets its connection after a refused upgrade does not stop the engine server', async () => {
    const { port } = await start();
    const uncaught: unknown[] = [];
    const keep = (error: unknown): void => void uncaught.push(error);
    process.on('uncaughtException', keep);
    try {
      const client = net.connect(port, '127.0.0.1');
      client.on('error', () => {});
      await new Promise<void>((resolve) => client.once('connect', resolve));
      client.write(`GET /no-such-path HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n`);
      const status = await new Promise<string>((resolve) => client.once('data', (data) => resolve(String(data).split('\r\n')[0] ?? '')));
      client.resetAndDestroy();
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect(status).toMatch(/^HTTP\/1\.1 40[34] /);
    } finally {
      process.off('uncaughtException', keep);
    }
    expect(uncaught).toEqual([]);
  });

  test('has no route that changes state on GET, and refuses other methods', async () => {
    const { port } = await start();

    expect((await request(port, good(port), 'POST')).status).toBe(405);
    expect((await request(port, good(port), 'GET', '/../package.json')).status).toBe(404);
  });

  test('the snapshot holds the newest Limit readings, each new reading goes out live, and the window counts as shown while one of its pages is visible', async () => {
    const { port } = await start();
    shownCalls = [];
    const client = openSocket(port, good(port));
    expect(((await client.next('snapshot')) as Snapshot).limits).toEqual([limitView]);

    const newer = { ...limitView, percent: 35, asOf: limitView.asOf + 300000 };
    for (const listener of limitListeners) listener(newer);
    expect(await client.next('limit')).toEqual({ type: 'limit', limit: newer });
    const hit: LimitHitEvent = { type: 'limit-hit', hit: { sessionId: 's1', limit: 'five_hour', resetsAt: 1793505600000, time: 1793500000000 } };
    for (const listener of hitListeners) listener(hit);
    expect(await client.next('limit-hit')).toEqual(hit);
    for (const listener of hitListeners) listener({ type: 'limit-reset', sessionId: 's1' });
    expect(await client.next('limit-reset')).toEqual({ type: 'limit-reset', sessionId: 's1' });

    client.socket.send(JSON.stringify({ type: 'window-shown', shown: true }));
    client.socket.send(JSON.stringify({ type: 'window-shown', shown: false }));
    client.socket.send(JSON.stringify({ type: 'window-shown', shown: true }));
    await vi.waitFor(() => expect(shownCalls).toEqual([true, false, true]));
    client.socket.close();
    await vi.waitFor(() => expect(shownCalls).toEqual([true, false, true, false]));
  });

  test('Try again on the banner of an imported Session clears its cannot-resume flag, so the guard lets an Engine start again', async () => {
    const failed = new Map<string, string | null>([['imported', 'It cannot resume here.']]);
    extra = { imports: { record: (sessionId) => (failed.has(sessionId) ? { at: 1, file: 'talk.zip', engineVersion: null, resumeFailed: failed.get(sessionId) ?? null } : null), resumeFailed: (sessionId, reason) => void failed.set(sessionId, reason), engineVersion: '2.1.316' } };
    const { port } = await start();
    const client = openSocket(port, good(port));
    await client.next('snapshot');
    expect(sessionGuard(null, false, failed.get('imported') ?? null)('engine')).toEqual({ on: false, reason: 'This imported Session cannot resume here' });
    client.socket.send(JSON.stringify({ type: 'import-retry', sessionId: 'imported' }));
    await vi.waitFor(() => expect(failed.get('imported')).toBeNull());
    expect(sessionGuard(null, false, failed.get('imported') ?? null)('engine')).toEqual({ on: true });
    client.socket.close();
  });

  test('a Delete plan or run that throws still answers the window, with the error as the reason of each Session', async () => {
    extra = { deletes: { plan: async () => Promise.reject(new Error('made-up plan error')), run: async () => Promise.reject(new Error('made-up disk full')) } };
    const { port } = await start();
    const client = openSocket(port, good(port));
    await client.next('snapshot');
    client.socket.send(JSON.stringify({ type: 'delete-plan', id: 7, sessionIds: ['s1'] }));
    expect(await client.next('delete-plan')).toMatchObject({ id: 7, plan: { count: 0, sessions: [{ sessionId: 's1', refused: 'The plan failed: made-up plan error' }] } });
    client.socket.send(JSON.stringify({ type: 'delete-run', id: 8, sessionIds: ['s1'] }));
    expect(await client.next('delete-result')).toEqual({ type: 'delete-result', id: 8, result: { moved: [], kept: [{ sessionId: 's1', reason: 'The Delete stopped: made-up disk full' }], size: 0 } });
    client.socket.close();
  });

  test('a Session in the Terminal fallback or open in another program starts no Engine: rewind, Up to edit, the end of a ! command, and continue refuse with a notice', async () => {
    let done: ((sessionId: string, messages: Array<{ text: string; query: boolean }>) => void) | undefined;
    const fallbackIds = ['in-terminal'];
    extra = {
      fallbacks: { all: () => fallbackIds, states: () => [], offReason: () => null, move: async () => null, back: () => null, busy: () => null, moved: () => {}, subscribe: () => () => {} },
      rewinds: { targets: async () => [{ uuid: 'p2', text: 'Again.', time: null, point: 'r1', files: [] }], set: () => {} },
      shells: { start: () => {}, stop: () => {}, running: () => false, all: () => ({}), reattach: async () => {}, subscribe: () => () => {}, onDone: (listener: typeof done & {}) => ((done = listener), () => {}), keep: () => {}, takeKept: () => [] } as unknown as EngineServerOptions['shells'],
    };
    const { port } = await start();
    spawnedArgs.length = 0;
    const client = openSocket(port, good(port));
    await client.next('snapshot');
    const nth = (type: string, n: number) =>
      vi.waitFor(() => {
        const all = client.messages.filter((message) => message.type === type);
        expect(all.length).toBeGreaterThanOrEqual(n);
        return all[n - 1];
      });
    client.socket.send(JSON.stringify({ type: 'rewind', sessionId: 'in-terminal', prompt: 'p2', restore: 'conversation' }));
    expect(await nth('rewind-result', 1)).toEqual({ type: 'rewind-result', sessionId: 'in-terminal', error: 'The Session runs in the terminal pane.' });
    client.socket.send(JSON.stringify({ type: 'up-to-edit', sessionId: 'in-terminal' }));
    expect(await nth('rewind-result', 2)).toMatchObject({ error: 'The Session runs in the terminal pane.', edit: true });
    done?.('in-terminal', [{ text: 'made-up output', query: false }]);
    expect(await nth('notice', 1)).toEqual({ type: 'notice', sessionId: 'in-terminal', text: 'The output of the command stays out of the Session: The Session runs in the terminal pane.' });
    client.socket.send(JSON.stringify({ type: 'continue', sessionId: 'in-terminal' }));
    expect(await nth('notice', 2)).toEqual({ type: 'notice', sessionId: 'in-terminal', text: 'The Session runs in the terminal pane.' });
    client.socket.send(JSON.stringify({ type: 'open-anyway', sessionId: 'in-terminal' }));
    expect(await nth('notice', 3)).toEqual({ type: 'notice', sessionId: 'in-terminal', text: 'The Session runs in the terminal pane.' });

    registry.change([{ pid: 777, procStart: '1', sessionId: 'elsewhere', kind: 'interactive', entrypoint: 'cli', status: 'idle', waitingFor: null, statusUpdatedAt: null }]);
    await vi.waitFor(() => expect(client.messages.some((message) => message.type === 'elsewhere' && message.sessionId === 'elsewhere')).toBe(true));
    done?.('elsewhere', [{ text: 'made-up output', query: false }]);
    expect(await nth('notice', 4)).toEqual({ type: 'notice', sessionId: 'elsewhere', text: 'The output of the command stays out of the Session: A CLI has this Session open.' });
    expect(spawnedArgs).toEqual([]);
  });

  test('the window sends its focus and Away state, a closed window leaves the seen rule, and the seen actions and the Marks go to the core', async () => {
    const { port } = await start();
    seenCalls = [];
    viewWindows.clear();
    const client = openSocket(port, good(port));
    await client.next('snapshot');
    client.socket.send(JSON.stringify({ type: 'window-view', focused: true, away: false }));
    client.socket.send(JSON.stringify({ type: 'session-seen', sessionId: 's1', action: 'unread' }));
    client.socket.send(JSON.stringify({ type: 'set-mark', target: { session: 's1' }, mark: 'pinned', on: true }));
    expect(await client.next('marks')).toEqual({ type: 'marks', marks: { sessions: { s1: { pinned: true, unimportant: false, archived: false } }, projects: {} } });
    client.socket.close();
    await vi.waitFor(() =>
      expect(seenCalls).toEqual([{ focused: true, away: false, window: 'main' }, { sessionId: 's1', action: 'unread' }, { target: { session: 's1' }, mark: 'pinned', on: true }, null]),
    );
  });

  test('the UI gets a full snapshot when it connects, the first Prompt of a new Tab starts a new Session that the Tab holds, and a new connection gets the same state', async () => {
    const { port } = await start();
    const first = openSocket(port, good(port));
    const snapshot = (await first.next('snapshot')) as Snapshot;
    const tab = snapshot.tabs.active;
    expect(snapshot).toEqual({
      type: 'snapshot',
      engines: {},
      cuts: {},
      queues: {},
      shells: {},
      commands: [],
      folderCommands: {},
      engineDefaults: { model: null, effort: null, permissionMode: null },
      models: { top: [], more: [], resolve: {} },
      asks: {},
      elsewhere: {},
      shutdown: null,
      tabs: { tabs: [{ id: tab, sessionId: null, page: null, locked: false }], active: tab, closed: [], layout: { kind: 'group', id: expect.any(String), tabs: [tab], active: tab } },
      spellCheck: true,
      projectViews: {},
      projectGroups: [],
      projectJoins: [],
      marks: { sessions: {}, projects: {} },
      settingsNotice: null,
      extensionsOff: [],
      zoom: 110,
      sessions: [],
      registry: [],
      states: {},
      limits: [limitView],
      statusLine: defaultStatusLine,
      settings: pageDefaults,
      settingsPicked: [],
      builds: { builds: [], last: null, running: null },
      terminals: { terminals: [], open: [], height: null, fill: false },
      engineFacts: null,
      fallbacks: [],
      riderFound: null,
      rail: { hidden: false, collapsed: [], width: null, sidebarWidth: null, sidebarHidden: false, statusHidden: false, pageHidden: true, parts: ['info'], partsInLayout: true, columns: [], overlayWidth: null, heights: {} },
      panes: {},
      keepGoing: {},
      adminMode: {},
      keepWarm: {},
      remoteControl: {},
      windows: [],
      presets: [],
    });

    first.socket.send(JSON.stringify({ type: 'send-prompt', tab, draft: { parts: [{ kind: 'text', text: 'Hello' }], cursor: 0 } }));
    const held = (await first.next('tabs')) as Extract<ServerMessage, { type: 'tabs' }>;
    const sessionId = held.tabs.tabs[0]?.sessionId ?? '';
    expect(sessionId).toMatch(/^[0-9a-f-]{36}$/);
    await engineState(first, sessionId, 'idle');
    expect(first.messages.flatMap((m) => (m.type === 'engine' && m.engine !== null ? [m.engine.state] : []))).toEqual(['running', 'idle']);

    const second = openSocket(port, good(port));
    expect(await second.next('snapshot')).toMatchObject({
      engines: { [sessionId]: { state: 'idle', stopReason: null } },
      tabs: { tabs: [{ id: tab, sessionId, page: null }], active: tab, closed: [] },
    });
  });

  test('a new Tab gets the New Session page with the default folder, and the first send starts the Session with the launch options of the page and stores them', async () => {
    const { port } = await start();
    const client = openSocket(port, good(port));
    await client.next('snapshot');
    const folder = path.join(tmp, 'picked folder');
    const extra = path.join(tmp, 'shared');
    fs.mkdirSync(folder);
    fs.mkdirSync(extra);
    client.socket.send(JSON.stringify({ type: 'tab-new-session', newTab: true, folder, text: 'Hello' }));
    await expect.poll(async () => (await snapshotOf(port)).tabs.tabs.length).toBe(2);
    const tab = (await snapshotOf(port)).tabs.tabs[1];
    expect(tab?.page).toEqual({ id: 'new-session', state: { folder, name: '', extraFolders: [], model: null, effort: null, permissionMode: null, worktree: false, worktreeFolder: null, runStart: true, mode: 'claude', command: '' } });
    expect(await client.next('draft')).toEqual({ type: 'draft', owner: `tab:${tab?.id}`, draft: { parts: [{ kind: 'text', text: 'Hello' }], cursor: 5 } });
    const state = { folder, name: 'Fix the motor', extraFolders: [extra], model: 'sonnet', effort: 'high', permissionMode: 'acceptEdits' };
    client.socket.send(JSON.stringify({ type: 'tab-page-state', tab: tab?.id, state }));
    client.socket.send(JSON.stringify({ type: 'send-prompt', tab: tab?.id, draft: { parts: [{ kind: 'text', text: 'Hello' }], cursor: 5 } }));
    await expect.poll(async () => (await snapshotOf(port)).tabs.tabs[1]?.sessionId ?? null).not.toBeNull();
    const sessionId = (await snapshotOf(port)).tabs.tabs[1]?.sessionId ?? '';
    expect((await snapshotOf(port)).tabs.tabs[1]?.page).toBeNull();
    expect(openLaunchStore(store?.db as never).get(sessionId)).toEqual({ cwd: folder, model: 'sonnet', effort: 'high', permissionMode: 'acceptEdits', additionalDirectories: [extra], title: 'Fix the motor' });
    await engineState(client, sessionId, 'idle');
    expect(fs.readdirSync(path.join(tmp, 'claude', 'projects')).some((name) => name.includes('picked-folder'))).toBe(true);
  });

  test('a New Session form with a folder on a drive of another PC becomes a form of that PC, at its start and when this PC learns the drive later', async () => {
    const device = '22222222-2222-4222-8222-222222222222';
    let known: Networks = noNetworks;
    const told = new Set<() => void>();
    extra = { networks: { all: () => known, refresh: async () => {}, subscribe: (listener) => (told.add(listener), () => told.delete(listener)) } };
    const { port } = await start();
    const client = openSocket(port, good(port));
    await client.next('snapshot');
    const formAt = async (index: number) => {
      const { folder, name, away } = newSessionStateOf((await snapshotOf(port)).tabs.tabs[index]?.page?.state);
      return { folder, name, away };
    };
    const open = async (folder: string, count: number): Promise<void> => {
      client.socket.send(JSON.stringify({ type: 'tab-new-session', newTab: true, folder }));
      await expect.poll(async () => (await snapshotOf(port)).tabs.tabs.length).toBe(count);
    };
    await open('Q:\\code\\fresh', 2);
    const tab = (await snapshotOf(port)).tabs.active;
    client.socket.send(JSON.stringify({ type: 'tab-page-state', tab, state: { folder: 'Q:\\code\\fresh', name: 'Fix the motor' } }));
    await expect.poll(() => formAt(1)).toEqual({ folder: 'Q:\\code\\fresh', name: 'Fix the motor', away: undefined });
    known = { own: null, drives: [{ letter: 'Q', target: '\\\\travel-laptop\\D' }], pcs: [{ device, network: { computer: 'travel-laptop', folders: [{ name: 'D', path: 'D:\\' }] } }] };
    for (const tell of told) tell();
    const away = { device, folder: 'D:\\code\\fresh', worktreeFolder: null, extraFolders: [] };
    await expect.poll(() => formAt(1)).toEqual({ folder: null, name: 'Fix the motor', away });
    expect(client.messages.filter((message) => message.type === 'networks').at(-1)).toEqual({ type: 'networks', ...known });
    await open('Q:\\code\\fresh', 3);
    expect(await formAt(2)).toEqual({ folder: null, name: '', away });
    const own = path.join(tmp, 'project');
    await open(own, 4);
    expect(await formAt(3)).toEqual({ folder: own, name: '', away: undefined });
  });

  test('Keep going, Keep warm, Remote Control, and the Auto-compact window of a New Session form are on in the Session that it starts, and the next form has them off', async () => {
    const calls: unknown[][] = [];
    extra = {
      keepGoing: { set: (...call) => void calls.push(['keep-going', ...call]), views: () => ({}), subscribe: () => () => {}, request: async () => ({ ok: true, text: '' }) },
      keepWarm: { set: (...call) => void calls.push(['keep-warm', ...call]), views: () => ({}), subscribe: () => () => {}, candidates: async () => [] },
      remoteControl: { on: (id, _session, name) => void calls.push(['remote-control', id, name]), off: () => {}, views: () => ({}), subscribe: () => () => {} },
      compactWindows: { set: (...call) => void calls.push(['compact-window', ...call]), of: () => 'auto', view: () => ({ own: null, point: null, window: null, engine: null, held: false }), subscribe: () => () => {} },
    };
    const { port } = await start();
    const client = openSocket(port, good(port));
    const tab = ((await client.next('snapshot')) as Snapshot).tabs.active;
    const post = (message: unknown) => client.socket.send(JSON.stringify(message));
    const folder = path.join(tmp, 'project');
    post({ type: 'tab-page-state', tab, state: { folder, name: 'Fix the motor', keepGoing: true, keepWarm: { hours: 5 }, remoteControl: {}, compactWindow: 400_000 } });
    post({ type: 'send-prompt', tab, draft: { parts: [{ kind: 'text', text: 'Hello' }], cursor: 5 } });
    await expect.poll(async () => (await snapshotOf(port)).tabs.tabs[0]?.sessionId ?? null).not.toBeNull();
    const id = (await snapshotOf(port)).tabs.tabs[0]?.sessionId ?? '';
    expect(calls).toEqual([['compact-window', id, 400_000], ['keep-going', id, true], ['keep-warm', id, true, 5, undefined], ['remote-control', id, 'Fix the motor']]);

    post({ type: 'tab-new-session', newTab: true, folder });
    await expect.poll(async () => (await snapshotOf(port)).tabs.tabs.length).toBe(2);
    expect(Object.keys((await snapshotOf(port)).tabs.tabs[1]?.page?.state as object)).not.toEqual(expect.arrayContaining([expect.stringMatching(/^(keepGoing|keepWarm|remoteControl|compactWindow)$/)]));
    await engineState(client, id, 'idle');
  });

  test('Admin mode of a New Session form goes only to the Session that this form starts, never comes from the page state, and ends when the Tab closes', async () => {
    const admin = fakeAdmin();
    extra = { adminMode: admin.mode };
    const { port } = await start();
    const client = openSocket(port, good(port));
    const first = ((await client.next('snapshot')) as Snapshot).tabs.active;
    const post = (message: unknown) => client.socket.send(JSON.stringify(message));
    const folder = path.join(tmp, 'project');
    const newForm = async (count: number): Promise<string> => {
      post({ type: 'tab-new-session', newTab: true, folder });
      await expect.poll(async () => (await snapshotOf(port)).tabs.tabs.length).toBe(count);
      return (await snapshotOf(port)).tabs.active;
    };
    const send = async (tab: string): Promise<string> => {
      const held = async () => (await snapshotOf(port)).tabs.tabs.find((item) => item.id === tab)?.sessionId ?? '';
      post({ type: 'send-prompt', tab, draft: { parts: [{ kind: 'text', text: 'Hello' }], cursor: 5 } });
      await expect.poll(held).not.toBe('');
      return held();
    };
    const second = await newForm(2);
    post({ type: 'tab-page-state', tab: first, state: { folder, admin: true, adminMode: { state: 'on', since: 1 } } });
    post({ type: 'admin-mode', sessionId: `tab:${first}`, on: true });
    post({ type: 'admin-mode', sessionId: null, tab: second, on: true });
    await expect.poll(() => [...admin.on]).toEqual([`tab:${second}`]);
    const other = await send(first);
    expect([...admin.on]).toEqual([`tab:${second}`]);
    const own = await send(second);
    expect([...admin.on]).toEqual([own]);

    const third = await newForm(3);
    post({ type: 'admin-mode', sessionId: null, tab: third, on: true });
    await expect.poll(() => [...admin.on]).toEqual([own, `tab:${third}`]);
    post({ type: 'tab-close', tab: third });
    await expect.poll(() => [...admin.on]).toEqual([own]);
    post({ type: 'tab-reopen', tab: third });
    await expect.poll(async () => (await snapshotOf(port)).tabs.tabs.length).toBe(3);
    expect([...admin.on]).toEqual([own]);
    await engineState(client, other, 'idle');
    await engineState(client, own, 'idle');
  });

  test('Admin mode of a New Session form lives through a restart while its Tab shows the form and goes to its Session, and a form that is gone loses it', async () => {
    const admin = fakeAdmin();
    extra = { adminMode: { ...admin.mode, views: () => Object.fromEntries([...admin.on].map((id) => [id, { state: 'on', since: 1 }])) } };
    const first = await start();
    const tab = (await snapshotOf(first.port)).tabs.active;
    await stop();
    for (const id of [tab, 'gone']) admin.on.add(`tab:${id}`);
    const { port } = await start();
    expect([...admin.on]).toEqual([`tab:${tab}`]);
    const client = openSocket(port, good(port));
    await client.next('snapshot');
    client.socket.send(JSON.stringify({ type: 'send-prompt', tab, draft: { parts: [{ kind: 'text', text: 'Hello' }], cursor: 5 } }));
    const held = async () => (await snapshotOf(port)).tabs.tabs.find((item) => item.id === tab)?.sessionId ?? '';
    await expect.poll(held).not.toBe('');
    const own = await held();
    expect([...admin.on]).toEqual([own]);
    await engineState(client, own, 'idle');
  });

  test('the folder facts and the first send take the Project default, else the global default, else the Claude Code setting; a hand pick on the page wins; "Last used" follows a send and a change in the Prompt row', async () => {
    const kept = new Map<string, ProjectSettings>();
    extra = {
      projectSettings: { get: (project) => kept.get(project) ?? noProjectSettings, set: (project, settings) => (kept.set(project, settings), settings) },
      lastUsed: { get: (project) => openLastUsed(store?.db as never).get(project), record: (project, used, at) => openLastUsed(store?.db as never).record(project, used, at) },
    };
    fs.writeFileSync(path.join(tmp, 'claude', 'settings.json'), JSON.stringify({ model: 'opus', effortLevel: 'xhigh' }));
    fs.writeFileSync(settingsFile(), JSON.stringify({ defaultModel: 'claude-haiku-5-5', defaultEffort: 'last-used', defaultPermissionMode: 'plan' }));
    const { port } = await start();
    const client = openSocket(port, good(port));
    await client.next('snapshot');
    const motor = path.join(tmp, 'motor');
    const demo = path.join(tmp, 'demo');
    fs.mkdirSync(motor);
    fs.mkdirSync(demo);
    kept.set(motor, { ...noProjectSettings, defaultModel: 'claude-sonnet-5-5' });
    const defaultsOf = async (folder: string) => {
      const from = client.messages.length;
      const answer = () => client.messages.slice(from).find((m) => m.type === 'folder-facts' && m.folder === folder);
      client.socket.send(JSON.stringify({ type: 'folder-facts', folder }));
      await expect.poll(() => answer() !== undefined).toBe(true);
      const facts = answer();
      return facts?.type === 'folder-facts' ? facts.defaults : null;
    };
    expect(await defaultsOf(motor)).toEqual({ model: 'claude-sonnet-5-5', effort: 'xhigh', permissionMode: 'plan' });
    expect(await defaultsOf(demo)).toEqual({ model: 'claude-haiku-5-5', effort: 'xhigh', permissionMode: 'plan' });

    client.socket.send(JSON.stringify({ type: 'tab-new-session', newTab: true, folder: motor }));
    await expect.poll(async () => (await snapshotOf(port)).tabs.tabs.length).toBe(2);
    const tab = (await snapshotOf(port)).tabs.active;
    client.socket.send(JSON.stringify({ type: 'tab-page-state', tab, state: { folder: motor, name: '', extraFolders: [], model: null, effort: 'max', permissionMode: null } }));
    client.socket.send(JSON.stringify({ type: 'send-prompt', tab, draft: { parts: [{ kind: 'text', text: 'Hello' }], cursor: 5 } }));
    await expect.poll(async () => (await snapshotOf(port)).tabs.tabs[1]?.sessionId ?? null).not.toBeNull();
    const sessionId = (await snapshotOf(port)).tabs.tabs[1]?.sessionId ?? '';
    expect(openLaunchStore(store?.db as never).get(sessionId)).toMatchObject({ cwd: motor, model: 'claude-sonnet-5-5', effort: 'max', permissionMode: 'plan' });
    await engineState(client, sessionId, 'idle');
    expect(await defaultsOf(demo)).toEqual({ model: 'claude-haiku-5-5', effort: 'max', permissionMode: 'plan' });

    client.socket.send(JSON.stringify({ type: 'launch-change', sessionId, change: { effort: 'low' } }));
    await expect.poll(async () => (await defaultsOf(demo))?.effort).toBe('low');
    kept.set(motor, { ...noProjectSettings, defaultModel: 'last-used', defaultPermissionMode: 'last-used' });
    client.socket.send(JSON.stringify({ type: 'launch-change', sessionId, change: { permissionMode: 'acceptEdits' } }));
    await expect.poll(async () => await defaultsOf(motor)).toEqual({ model: 'claude-sonnet-5-5', effort: 'low', permissionMode: 'acceptEdits' });
    expect(await defaultsOf(demo)).toEqual({ model: 'claude-haiku-5-5', effort: 'low', permissionMode: 'plan' });
  });

  test('a New Session Tab with a typed Draft keeps its folder, model, effort, and mode when the newest Session, the "Last used" values, and the Claude Code settings change', async () => {
    extra = { lastUsed: { get: (project) => openLastUsed(store?.db as never).get(project), record: (project, used, at) => openLastUsed(store?.db as never).record(project, used, at) } };
    const listed: ListedSession[] = [];
    sessions = memoryList(listed);
    const entry = (sessionId: string, folder: string, lastActivity: number): ListedSession => ({ sessionId, file: `${sessionId}.jsonl`, name: null, project: { path: folder, name: path.basename(folder), folderGone: false }, folder, worktree: null, origin: 'cli', device: null, created: null, lastActivity, length: 1, link: null });
    const demo = path.join(tmp, 'demo');
    const motor = path.join(tmp, 'motor');
    fs.mkdirSync(demo);
    fs.mkdirSync(motor);
    const claudeSettings = path.join(tmp, 'claude', 'settings.json');
    fs.writeFileSync(claudeSettings, JSON.stringify({ model: 'opus', effortLevel: 'xhigh', permissions: { defaultMode: 'plan' } }));
    const { port } = await start();
    const client = openSocket(port, good(port));
    await client.next('snapshot');
    client.socket.send(JSON.stringify({ type: 'tab-new' }));
    await expect.poll(async () => (await snapshotOf(port)).tabs.tabs.length).toBe(2);
    const tab = (await snapshotOf(port)).tabs.active;
    const pageOf = async () => (await snapshotOf(port)).tabs.tabs.find((item) => item.id === tab)?.page?.state as Record<string, unknown> | undefined;
    expect((await pageOf())?.folder).toBeNull();

    listed.push(entry('older', demo, 100));
    client.socket.send(JSON.stringify({ type: 'save-draft', owner: `tab:${tab}`, draft: { parts: [{ kind: 'text', text: 'Fix the build' }], cursor: 13 } }));
    await expect.poll(pageOf).toMatchObject({ folder: demo, model: null, held: { folder: demo, model: 'opus', effort: 'xhigh', permissionMode: 'plan' } });

    listed.push(entry('newer', motor, 200));
    fs.writeFileSync(claudeSettings, JSON.stringify({ model: 'sonnet', effortLevel: 'low', permissions: { defaultMode: 'acceptEdits' } }));
    openLastUsed(store?.db as never).record(motor, { model: 'claude-haiku-5-5', effort: 'medium', permissionMode: 'auto' }, Date.now());
    client.socket.send(JSON.stringify({ type: 'tab-page-state', tab, state: { folder: null, name: 'Demo', extraFolders: [], model: null, effort: null, permissionMode: null } }));
    await expect.poll(pageOf).toMatchObject({ name: 'Demo' });
    client.socket.send(JSON.stringify({ type: 'tab-page-state', tab, page: 'remote', state: { device: 'travel-laptop', view: 'page', page: 'new-session', folder: 'D:\\code\\demo' } }));
    client.socket.send(JSON.stringify({ type: 'tab-page-state', tab, page: 'new-session', state: { folder: null, name: 'Demo 2', extraFolders: [], model: null, effort: null, permissionMode: null } }));
    await expect.poll(pageOf).toMatchObject({ folder: demo, name: 'Demo 2' });
    client.socket.send(JSON.stringify({ type: 'send-prompt', tab, draft: { parts: [{ kind: 'text', text: 'Fix the build' }], cursor: 13 } }));
    await expect.poll(async () => (await snapshotOf(port)).tabs.tabs.find((item) => item.id === tab)?.sessionId ?? null).not.toBeNull();
    const sessionId = (await snapshotOf(port)).tabs.tabs.find((item) => item.id === tab)?.sessionId ?? '';
    expect(openLaunchStore(store?.db as never).get(sessionId)).toMatchObject({ cwd: demo, model: 'opus', effort: 'xhigh', permissionMode: 'plan', title: 'Demo 2' });
    await engineState(client, sessionId, 'idle');
  });

  test('a Prompt or an effort change in an older Session does not make its mode the "Last used" mode', async () => {
    extra = { lastUsed: { get: (project) => openLastUsed(store?.db as never).get(project), record: (project, used, at) => openLastUsed(store?.db as never).record(project, used, at) } };
    fs.writeFileSync(settingsFile(), JSON.stringify({ defaultPermissionMode: 'last-used' }));
    const { port } = await start();
    const client = openSocket(port, good(port));
    await client.next('snapshot');
    const demo = path.join(tmp, 'demo');
    fs.mkdirSync(demo);
    const modeOf = async (): Promise<string | null | undefined> => {
      const from = client.messages.length;
      client.socket.send(JSON.stringify({ type: 'folder-facts', folder: demo }));
      await expect.poll(() => client.messages.slice(from).some((m) => m.type === 'folder-facts' && m.folder === demo)).toBe(true);
      const facts = client.messages.slice(from).find((m) => m.type === 'folder-facts' && m.folder === demo);
      return facts?.type === 'folder-facts' ? facts.defaults.permissionMode : undefined;
    };
    client.socket.send(JSON.stringify({ type: 'tab-new-session', newTab: true, folder: demo }));
    await expect.poll(async () => (await snapshotOf(port)).tabs.tabs.length).toBe(2);
    const tab = (await snapshotOf(port)).tabs.active;
    client.socket.send(JSON.stringify({ type: 'tab-page-state', tab, state: { folder: demo, name: '', extraFolders: [], model: null, effort: null, permissionMode: 'auto' } }));
    client.socket.send(JSON.stringify({ type: 'send-prompt', tab, draft: { parts: [{ kind: 'text', text: 'Hello' }], cursor: 5 } }));
    await expect.poll(async () => (await snapshotOf(port)).tabs.tabs[1]?.sessionId ?? null).not.toBeNull();
    const sessionId = (await snapshotOf(port)).tabs.tabs[1]?.sessionId ?? '';
    await engineState(client, sessionId, 'idle');
    expect(await modeOf()).toBe('auto');

    const launches = openLaunchStore(store?.db as never);
    launches.save(sessionId, { cwd: demo, model: null, effort: null, additionalDirectories: [], title: null, ...launches.get(sessionId), permissionMode: 'default' });
    client.socket.send(JSON.stringify({ type: 'engine-stop', sessionId }));
    await expect.poll(() => client.messages.some((m) => m.type === 'engine' && m.sessionId === sessionId && m.engine === null)).toBe(true);
    client.socket.send(JSON.stringify({ type: 'send-prompt', tab, draft: { parts: [{ kind: 'text', text: 'Again' }], cursor: 5 } }));
    await expect.poll(() => client.messages.filter((m) => m.type === 'engine' && m.sessionId === sessionId && m.engine?.state === 'idle').length, { timeout: 15000 }).toBe(2);
    client.socket.send(JSON.stringify({ type: 'launch-change', sessionId, change: { effort: 'low' } }));
    await expect.poll(async () => (await modeOf()) === 'auto' && openLastUsed(store?.db as never).get(null)?.effort === 'low').toBe(true);
  });

  test('a Prompt that a window sends again after a restart of the engine server goes out one time, and the window hears each time that it is here', async () => {
    const before = '00000000-0000-4000-8000-000000000009';
    const folder = path.join(tmp, 'project');
    const sent: string[] = [];
    extra = { sentPrompts: { parts: () => null, last: () => null, all: () => new Set([before]) } };
    queues = { all: () => ({ s1: [{ uuid: 'q1' }] }), sendNow: (_session: string, _uuid: unknown, parts: DraftPart[]) => void sent.push(draftText(parts)), takeBack: () => [], ended: () => {}, subscribe: () => () => {} } as unknown as Queues;
    sessions = memoryList([{ sessionId: 's1', file: path.join(tmp, 'claude', 's1.jsonl'), name: 'Fix the build', project: { path: folder, name: 'demo', folderGone: false }, folder, worktree: null, origin: 'harness', device: null, created: null, lastActivity: null, length: 1, link: null }]);
    const { port } = await start();
    const client = openSocket(port, good(port));
    await client.next('snapshot');
    client.socket.send(JSON.stringify({ type: 'open-session', sessionId: 's1' }));
    await expect.poll(async () => (await snapshotOf(port)).tabs.tabs.some((tab) => tab.sessionId === 's1')).toBe(true);
    const tab = (await snapshotOf(port)).tabs.active;
    const one = '00000000-0000-4000-8000-000000000001';
    const prompt = (id: string, text: string) => ({ type: 'send-prompt', tab, id, draft: { parts: [{ kind: 'text', text }], cursor: 0 } });
    const got = (): ServerMessage[] => client.messages.filter((message) => message.type === 'got');
    client.socket.send(JSON.stringify(prompt(one, 'Fix the build')));
    await expect.poll(got).toEqual([{ type: 'got', held: one }]);
    client.socket.send(JSON.stringify({ ...prompt(one, 'Fix the build'), held: one, again: true }));
    client.socket.send(JSON.stringify({ ...prompt(before, 'Went out before the restart'), held: before, again: true }));
    await expect.poll(got).toEqual([{ type: 'got', held: one }, { type: 'got', held: one }, { type: 'got', held: before }]);
    expect(sent).toEqual(['Fix the build']);
  });

  test('a stash of the New Session page comes back as the Draft of the new Session after the send, and its slot empties', async () => {
    const { port } = await start();
    const client = openSocket(port, good(port));
    await client.next('snapshot');
    const folder = path.join(tmp, 'stash folder');
    fs.mkdirSync(folder);
    client.socket.send(JSON.stringify({ type: 'tab-new-session', newTab: true, folder, text: '' }));
    await expect.poll(async () => (await snapshotOf(port)).tabs.tabs.length).toBe(2);
    const tab = (await snapshotOf(port)).tabs.tabs[1];
    const owner = `tab:${tab?.id}`;
    client.socket.send(JSON.stringify({ type: 'stash', owner, sessionId: null, project: folder, parts: [{ kind: 'text', text: 'Later' }] }));
    expect(await client.next('stash')).toEqual({ type: 'stash', owner, parts: [{ kind: 'text', text: 'Later' }] });
    client.socket.send(JSON.stringify({ type: 'send-prompt', tab: tab?.id, draft: { parts: [{ kind: 'text', text: 'Hello' }], cursor: 5 } }));
    await expect.poll(async () => (await snapshotOf(port)).tabs.tabs[1]?.sessionId ?? null).not.toBeNull();
    const sessionId = (await snapshotOf(port)).tabs.tabs[1]?.sessionId ?? '';
    client.socket.send(JSON.stringify({ type: 'draft-load', owner: sessionId }));
    await expect.poll(() => client.messages.filter((message) => message.type === 'draft' && message.owner === sessionId).at(-1)).toEqual({ type: 'draft', owner: sessionId, draft: { parts: [{ kind: 'text', text: 'Later' }], cursor: 5 }, load: true });
    client.socket.send(JSON.stringify({ type: 'stash-load', owner }));
    await expect.poll(() => client.messages.filter((message) => message.type === 'stash' && message.owner === owner).at(-1)).toEqual({ type: 'stash', owner, parts: null });
    await engineState(client, sessionId, 'idle');
  });

  test('a stash of the New Session page keeps its attachments when the first send moves the copies to the new Session', async () => {
    const { port } = await start();
    const client = openSocket(port, good(port));
    await client.next('snapshot');
    const folder = path.join(tmp, 'stash folder');
    fs.mkdirSync(folder);
    client.socket.send(JSON.stringify({ type: 'tab-new-session', newTab: true, folder, text: '' }));
    await expect.poll(async () => (await snapshotOf(port)).tabs.tabs.length).toBe(2);
    const tab = (await snapshotOf(port)).tabs.tabs[1];
    const owner = `tab:${tab?.id}`;
    const image = createAttachments(path.join(tmp, 'data')).save(owner, 'shot.png', 'image/png', Buffer.from('png'));
    client.socket.send(JSON.stringify({ type: 'stash', owner, sessionId: null, project: folder, parts: [{ kind: 'text', text: 'Later' }, image] }));
    await client.next('stash');
    client.socket.send(JSON.stringify({ type: 'send-prompt', tab: tab?.id, draft: { parts: [{ kind: 'text', text: 'Hello' }], cursor: 5 } }));
    await expect.poll(async () => (await snapshotOf(port)).tabs.tabs[1]?.sessionId ?? null).not.toBeNull();
    const sessionId = (await snapshotOf(port)).tabs.tabs[1]?.sessionId ?? '';
    client.socket.send(JSON.stringify({ type: 'draft-load', owner: sessionId }));

    const draft = await vi.waitFor(() => {
      const found = client.messages.filter((message) => message.type === 'draft' && message.owner === sessionId).at(-1);
      if (found === undefined) throw new Error('no Draft yet');
      return found as { draft: { parts: Array<{ kind: string; path?: string }> } };
    });
    const file = draft.draft.parts.find((part) => part.kind === 'file');
    expect(path.dirname(file?.path ?? '')).toBe(path.join(tmp, 'data', 'attachments', sessionId));
    expect(fs.existsSync(file?.path ?? '')).toBe(true);
    await engineState(client, sessionId, 'idle');
  });

  test('a Session of this PC and one of another PC open as a new Tab in the place that the drop gives', async () => {
    const { port } = await start();
    const client = openSocket(port, good(port));
    await client.next('snapshot');
    client.socket.send(JSON.stringify({ type: 'open-session', sessionId: 'first' }));
    await expect.poll(async () => (await snapshotOf(port)).tabs.tabs[0]?.sessionId).toBe('first');
    const before = (await snapshotOf(port)).tabs;
    const group = before.layout?.kind === 'group' ? before.layout.id : '';

    client.socket.send(JSON.stringify({ type: 'open-session', sessionId: 'second', newTab: true, target: { group, side: 'right' } }));

    await expect.poll(async () => (await snapshotOf(port)).tabs.layout?.kind).toBe('split');
    const after = (await snapshotOf(port)).tabs;
    const second = after.tabs.find((tab) => tab.sessionId === 'second')?.id;
    expect(after.active).toBe(second);
    expect(after.layout).toMatchObject({ dir: 'row', first: { id: group, tabs: [before.active] }, second: { tabs: [second] } });

    client.socket.send(JSON.stringify({ type: 'open-remote', device: '6f1c2a90-3b4d-4e5f-8a7b-1c2d3e4f5a6b', view: 'session', session: 'far', newTab: true, target: { group, index: 0 } }));

    await expect.poll(async () => (await snapshotOf(port)).tabs.tabs.length).toBe(3);
    const last = (await snapshotOf(port)).tabs;
    expect(last.layout).toMatchObject({ first: { id: group, tabs: [last.active, before.active] }, second: { tabs: [second] } });
  });

  test('at a Limit, Enter puts the Prompt in the Queue, so it goes out at the reset', async () => {
    const id = '5e55a0f1-0000-4000-8000-0000000000e7';
    spawnedArgs.length = 0;
    const folder = path.join(tmp, 'project');
    sessions = memoryList([{ sessionId: id, file: path.join(tmp, 'claude', `${id}.jsonl`), name: 'Made up', project: { path: folder, name: 'project', folderGone: false }, folder, worktree: null, origin: 'harness', device: null, created: null, lastActivity: null, length: 1, link: null }]);
    const { port } = await start();
    const client = openSocket(port, good(port));
    await client.next('snapshot');
    client.socket.send(JSON.stringify({ type: 'open-session', sessionId: id }));
    await expect.poll(async () => (await snapshotOf(port)).tabs.tabs[0]?.sessionId).toBe(id);
    sessionStates?.harness(id).limitWait(Date.now() + 60_000, '5-hour limit');
    const tab = (await snapshotOf(port)).tabs.tabs[0]?.id;

    client.socket.send(JSON.stringify({ type: 'send-prompt', tab, draft: { parts: [{ kind: 'text', text: 'Later, please.' }], cursor: 0 } }));

    expect(await client.next('queue')).toMatchObject({ type: 'queue', sessionId: id, rows: [{ text: 'Later, please.' }] });
    expect(spawnedArgs).toEqual([]);
  });

  test('a Prompt to a Session with no Engine resumes it with its stored launch options and grants; a launch change and an extra folder update the stored options; stop ends the Engine', async () => {
    const id = '5e55a0f1-0000-4000-8000-0000000000e1';
    const folder = path.join(tmp, 'project');
    sessions = memoryList([{ sessionId: id, file: path.join(tmp, 'claude', `${id}.jsonl`), name: 'Made up', project: { path: folder, name: 'project', folderGone: false }, folder, worktree: null, origin: 'cli', device: null, created: null, lastActivity: null, length: 1, link: null }]);
    const { port } = await start();
    openLaunchStore(store?.db as never).save(id, { cwd: folder, model: null, effort: null, permissionMode: 'acceptEdits', additionalDirectories: [], title: null });
    createGrants(store?.db as never).add(id, [{ type: 'addRules', rules: [{ toolName: 'Bash', ruleContent: 'git push:*' }], behavior: 'allow', destination: 'session' }]);
    const client = openSocket(port, good(port));
    await client.next('snapshot');
    client.socket.send(JSON.stringify({ type: 'open-session', sessionId: id }));
    await expect.poll(async () => (await snapshotOf(port)).tabs.tabs[0]?.sessionId).toBe(id);
    const tab = (await snapshotOf(port)).tabs.active;
    spawnedArgs.length = 0;
    client.socket.send(JSON.stringify({ type: 'send-prompt', tab, draft: { parts: [{ kind: 'text', text: 'Go on.' }], cursor: 6 } }));
    await engineState(client, id, 'idle');
    const args = spawnedArgs[0] ?? [];
    expect(args).toEqual(expect.arrayContaining([`--resume=${id}`, '--permission-mode=acceptEdits']));
    expect(args.join(' ')).toContain('Bash(git push:*)');

    client.socket.send(JSON.stringify({ type: 'launch-change', sessionId: id, change: { model: 'sonnet' } }));
    fs.mkdirSync(path.join(tmp, 'shared'));
    for (const name of ['nothing', 'shared']) client.socket.send(JSON.stringify({ type: 'add-dir', sessionId: id, folder: path.join(tmp, 'project', '..', name) }));
    await expect.poll(() => openLaunchStore(store?.db as never).get(id)).toEqual({ cwd: folder, model: 'sonnet', effort: null, permissionMode: 'acceptEdits', additionalDirectories: [path.join(tmp, 'shared')], title: null });
    await expect.poll(() => client.messages.flatMap((m) => (m.type === 'notice' ? [m.text] : [])).sort()).toEqual([`Claude can work in ${path.join(tmp, 'shared')} too, in this Session.`, `There is no folder ${path.join(tmp, 'nothing')}.`]);

    client.socket.send(JSON.stringify({ type: 'engine-stop', sessionId: id }));
    await expect.poll(() => client.messages.some((m) => m.type === 'engine' && m.sessionId === id && m.engine === null)).toBe(true);
    expect((await snapshotOf(port)).engines[id]).toBeUndefined();
  });

  test('each window hears the launch options, the stash, and the Project settings that another window changes', async () => {
    const id = '5e55a0f1-0000-4000-8000-0000000000ec';
    const folder = path.join(tmp, 'project');
    const { port } = await start();
    openLaunchStore(store?.db as never).save(id, { cwd: folder, model: 'claude-fable-5-2', effort: 'max', permissionMode: 'plan', additionalDirectories: [], title: null });
    const client = openSocket(port, good(port));
    const other = openSocket(port, good(port));
    await Promise.all([client.next('snapshot'), other.next('snapshot')]);

    client.socket.send(JSON.stringify({ type: 'launch-change', sessionId: id, change: { model: 'claude-opus-5-6' } }));
    expect(await other.next('session-launch')).toEqual({ type: 'session-launch', sessionId: id, launch: { model: 'claude-opus-5-6', effort: 'max', permissionMode: 'plan', fastMode: false } });

    client.socket.send(JSON.stringify({ type: 'stash', owner: id, sessionId: id, project: folder, parts: [{ kind: 'text', text: 'Later' }] }));
    expect(await other.next('stash')).toEqual({ type: 'stash', owner: id, parts: [{ kind: 'text', text: 'Later' }] });

    client.socket.send(JSON.stringify({ type: 'project-settings-save', project: folder, settings: { startCommand: 'start-demo', startOnResume: false } }));
    expect(await other.next('project-settings')).toMatchObject({ type: 'project-settings', project: folder });
  });

  test('a model that Claude Code refuses goes back to the model before it, with a notice', async () => {
    const { port } = await start();
    fs.writeFileSync(path.join(tmp, 'claude', 'fake-no-model-opuss'), '');
    const client = openSocket(port, good(port));
    const tab = ((await client.next('snapshot')) as Snapshot).tabs.active;
    client.socket.send(JSON.stringify({ type: 'send-prompt', tab, draft: { parts: [{ kind: 'text', text: 'Hello' }], cursor: 0 } }));
    await expect.poll(async () => (await snapshotOf(port)).tabs.tabs[0]?.sessionId ?? null).not.toBeNull();
    const id = (await snapshotOf(port)).tabs.tabs[0]?.sessionId ?? '';
    await engineState(client, id, 'idle');
    const model = (): string | null | undefined => openLaunchStore(store?.db as never).get(id)?.model;
    client.socket.send(JSON.stringify({ type: 'launch-change', sessionId: id, change: { model: 'sonnet' } }));
    await expect.poll(model).toBe('sonnet');

    client.socket.send(JSON.stringify({ type: 'launch-change', sessionId: id, change: { model: 'opuss' } }));

    await expect.poll(() => client.messages.flatMap((message) => (message.type === 'notice' ? [message.text] : []))).toEqual(["Claude Code did not take the model opuss: Model 'opuss' not found. The Session stays on sonnet."]);
    expect(model()).toBe('sonnet');
    expect(client.messages.filter((message) => message.type === 'session-launch').at(-1)).toMatchObject({ launch: { model: 'sonnet' } });
  });

  test('a Session takes the mode bypass permissions also after its start, and a mode that Claude Code refuses goes back at once with a notice', async () => {
    const { port } = await start();
    const client = openSocket(port, good(port));
    const tab = ((await client.next('snapshot')) as Snapshot).tabs.active;
    client.socket.send(JSON.stringify({ type: 'send-prompt', tab, draft: { parts: [{ kind: 'text', text: 'Hello' }], cursor: 0 } }));
    await expect.poll(async () => (await snapshotOf(port)).tabs.tabs[0]?.sessionId ?? null).not.toBeNull();
    const id = (await snapshotOf(port)).tabs.tabs[0]?.sessionId ?? '';
    await engineState(client, id, 'idle');
    const notices = (): string[] => client.messages.flatMap((message) => (message.type === 'notice' ? [message.text] : []));
    const mode = async (): Promise<string | undefined> => (await snapshotOf(port)).engines[id]?.mode;
    client.socket.send(JSON.stringify({ type: 'launch-change', sessionId: id, change: { permissionMode: 'default' } }));
    await expect.poll(mode).toBe('default');
    client.socket.send(JSON.stringify({ type: 'launch-change', sessionId: id, change: { permissionMode: 'bypassPermissions' } }));
    await expect.poll(mode).toBe('bypassPermissions');
    client.socket.send(JSON.stringify({ type: 'launch-change', sessionId: id, change: { permissionMode: 'default' } }));
    await expect.poll(mode).toBe('default');
    expect(notices()).toEqual([]);

    fs.writeFileSync(path.join(tmp, 'claude', 'fake-no-mode-bypassPermissions'), '');
    client.socket.send(JSON.stringify({ type: 'launch-change', sessionId: id, change: { permissionMode: 'bypassPermissions' } }));

    await expect.poll(notices).toEqual(['Claude Code changed the permission mode from bypass permissions to manual. At your next Prompt, the Harness asks for bypass permissions again.']);
    expect(await mode()).toBe('default');
  });

  test('an Engine that ends by itself while its Session is idle goes as after an idle stop, and the next Prompt starts an Engine with resume', async () => {
    const { port } = await start();
    const client = openSocket(port, good(port));
    const tab = ((await client.next('snapshot')) as Snapshot).tabs.active;
    client.socket.send(JSON.stringify({ type: 'send-prompt', tab, draft: { parts: [{ kind: 'text', text: 'Hello' }], cursor: 0 } }));
    await expect.poll(async () => (await snapshotOf(port)).tabs.tabs[0]?.sessionId ?? null).not.toBeNull();
    const id = (await snapshotOf(port)).tabs.tabs[0]?.sessionId ?? '';
    await engineState(client, id, 'idle');

    spawnedChildren.at(-1)?.stdin?.end();

    await expect.poll(() => client.messages.some((m) => m.type === 'engine' && m.sessionId === id && m.engine === null), { timeout: 10000 }).toBe(true);
    expect(client.messages.some((m) => m.type === 'engine' && m.sessionId === id && m.engine?.state === 'stopped')).toBe(false);
    client.socket.send(JSON.stringify({ type: 'send-prompt', tab, draft: { parts: [{ kind: 'text', text: 'Again' }], cursor: 0 } }));
    await expect.poll(() => client.messages.filter((m) => m.type === 'engine' && m.sessionId === id && m.engine?.state === 'idle').length, { timeout: 15000 }).toBe(2);
    expect(spawnedArgs.at(-1)).toEqual(expect.arrayContaining([`--resume=${id}`]));
  });

  test('a Prompt whose Engine fails at its start gives the error once, puts the Prompt back in the Draft, and starts no Engine by itself; the next Prompt tries again', async () => {
    const id = '5e55a0f1-0000-4000-8000-0000000000e3';
    const folder = path.join(tmp, 'project');
    sessions = memoryList([{ sessionId: id, file: path.join(tmp, 'claude', `${id}.jsonl`), name: 'Made up', project: { path: folder, name: 'project', folderGone: false }, folder, worktree: null, origin: 'cli', device: null, created: null, lastActivity: null, length: 1, link: null }]);
    fs.writeFileSync(path.join(tmp, 'claude', 'fake-resume-fails'), '');
    const { port } = await start();
    openLaunchStore(store?.db as never).save(id, { cwd: folder, model: null, effort: null, permissionMode: null, additionalDirectories: [], title: null });
    const client = openSocket(port, good(port));
    await client.next('snapshot');
    client.socket.send(JSON.stringify({ type: 'open-session', sessionId: id }));
    await expect.poll(async () => (await snapshotOf(port)).tabs.tabs[0]?.sessionId).toBe(id);
    const tab = (await snapshotOf(port)).tabs.active;
    spawnedArgs.length = 0;

    client.socket.send(JSON.stringify({ type: 'send-prompt', tab, draft: { parts: [{ kind: 'text', text: 'Go on.' }], cursor: 6 } }));

    await expect.poll(() => client.messages.findLast((m) => m.type === 'draft' && m.owner === id), { timeout: 15000 }).toMatchObject({ draft: { parts: [{ kind: 'text', text: 'Go on.' }] } });
    expect((await snapshotOf(port)).engines[id]).toMatchObject({ state: 'stopped', stopReason: 'Claude Code stopped: its process exited with code 1' });
    await new Promise((resolve) => setTimeout(resolve, 1000));
    expect(spawnedArgs).toHaveLength(1);

    fs.rmSync(path.join(tmp, 'claude', 'fake-resume-fails'));
    client.socket.send(JSON.stringify({ type: 'send-prompt', tab, draft: { parts: [{ kind: 'text', text: 'Go on.' }], cursor: 6 } }));
    await engineState(client, id, 'idle');
    expect(spawnedArgs).toHaveLength(2);
  });

  test('a double Enter on the New Session page starts one Session, and a second Prompt with another text goes to that Session', async () => {
    const { port } = await start();
    const client = openSocket(port, good(port));
    const tab = ((await client.next('snapshot')) as Snapshot).tabs.active;
    const send = (text: string) => client.socket.send(JSON.stringify({ type: 'send-prompt', tab, draft: { parts: [{ kind: 'text', text }], cursor: 0 } }));
    spawnedArgs.length = 0;

    send('Hello');
    send('Hello');
    send('Then run the tests.');

    await expect.poll(async () => (await snapshotOf(port)).tabs.tabs[0]?.sessionId ?? null).not.toBeNull();
    const id = (await snapshotOf(port)).tabs.tabs[0]?.sessionId ?? '';
    await expect.poll(() => client.messages.some((m) => m.type === 'queue' && m.sessionId === id && m.rows.map((row) => row.text).join() === 'Then run the tests.')).toBe(true);
    expect(spawnedArgs).toHaveLength(1);
    expect(Object.keys((await snapshotOf(port)).engines)).toEqual([id]);
  });

  test('a queued Prompt whose Engine fails at its start goes into the Draft of its Session, and is not lost', async () => {
    const id = '5e55a0f1-0000-4000-8000-0000000000e4';
    const folder = path.join(tmp, 'project');
    sessions = memoryList([{ sessionId: id, file: path.join(tmp, 'claude', `${id}.jsonl`), name: 'Made up', project: { path: folder, name: 'project', folderGone: false }, folder, worktree: null, origin: 'cli', device: null, created: null, lastActivity: null, length: 1, link: null }]);
    fs.writeFileSync(path.join(tmp, 'claude', 'fake-resume-fails'), '');
    const { port } = await start();
    openLaunchStore(store?.db as never).save(id, { cwd: folder, model: null, effort: null, permissionMode: null, additionalDirectories: [], title: null });
    createQueueStore(store?.db as never).add(id, [{ kind: 'text', text: 'Fix the build.' }], false);
    const client = openSocket(port, good(port));
    await client.next('snapshot');

    client.socket.send(JSON.stringify({ type: 'session-send', id: 1, sessionId: id, text: 'Then run the tests.' }));

    await expect.poll(() => client.messages.findLast((m) => m.type === 'draft' && m.owner === id), { timeout: 15000 }).toMatchObject({ draft: { parts: [{ kind: 'text', text: 'Fix the build.' }, { kind: 'text', text: '\n\n' }, { kind: 'text', text: 'Then run the tests.' }] } });
    expect((await snapshotOf(port)).cuts).toEqual({});
    expect((await snapshotOf(port)).queues[id] ?? []).toEqual([]);
  });

  test('the @ list holds the files of the folder of the Session and of its extra folders, and Attach adds an @path to the Draft of the Session for each open window', async () => {
    const id = '5e55a0f1-0000-4000-8000-0000000000e2';
    const folder = path.join(tmp, 'mention-project');
    const shared = path.join(tmp, 'mention-shared');
    fs.mkdirSync(path.join(folder, 'src'), { recursive: true });
    fs.mkdirSync(shared);
    fs.writeFileSync(path.join(folder, 'src', 'main.ts'), '');
    fs.writeFileSync(path.join(shared, 'util.ts'), '');
    const { port } = await start();
    openLaunchStore(store?.db as never).save(id, { cwd: folder, model: null, effort: null, permissionMode: null, additionalDirectories: [shared], title: null });
    createDrafts(store?.db as never).save(id, { parts: [{ kind: 'text', text: 'Read' }], cursor: 4 });
    const client = openSocket(port, good(port));
    const other = openSocket(port, good(port));
    await client.next('snapshot');
    await other.next('snapshot');

    client.socket.send(JSON.stringify({ type: 'mentions', sessionId: id, folder: null }));
    const listed = await client.next('mentions');
    expect(listed.type === 'mentions' && listed.items.map((item) => item.label).sort()).toEqual(['src/', 'src/main.ts', path.join(shared, 'util.ts').replaceAll(path.sep, '/')].sort());
    client.socket.send(JSON.stringify({ type: 'mentions', sessionId: null, folder: shared }));
    await expect.poll(() => client.messages.filter((message) => message.type === 'mentions').at(-1)).toEqual({ type: 'mentions', sessionId: null, folder: shared, items: [{ kind: 'file', label: 'util.ts', insert: '@util.ts' }] });

    client.socket.send(JSON.stringify({ type: 'attach-mention', sessionId: id, path: path.join(folder, 'src', 'main.ts') }));
    const draft = { type: 'draft', owner: id, draft: { parts: [{ kind: 'text', text: 'Read @src/main.ts ' }], cursor: 18 } };
    await expect.poll(() => other.messages.filter((message) => message.type === 'draft').at(-1)).toEqual(draft);
    expect(await draftOf(port, id)).toEqual(draft.draft);
  });

  test('the Path menu asks whether a path is a folder, and its actions run Rider at the line and Explorer on the path', async () => {
    const { port } = await start();
    const client = openSocket(port, good(port));
    await client.next('snapshot');
    const file = path.join(tmp, 'path-menu', 'main.ts');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, '');
    asked.length = 0;

    client.socket.send(JSON.stringify({ type: 'path-kind', id: 1, path: path.dirname(file) }));
    client.socket.send(JSON.stringify({ type: 'path-kind', id: 2, path: file }));
    client.socket.send(JSON.stringify({ type: 'path-action', id: 3, action: 'open-in-editor', path: file, line: 7 }));
    client.socket.send(JSON.stringify({ type: 'path-action', id: 4, action: 'show-in-explorer', path: file, line: null }));

    await expect.poll(() => client.messages.filter((message) => message.type === 'path-kind' || message.type === 'session-action-result').length).toBe(4);
    expect(client.messages.filter((message) => message.type === 'path-kind').sort((a, b) => (a.type === 'path-kind' && b.type === 'path-kind' ? a.id - b.id : 0))).toEqual([{ type: 'path-kind', id: 1, folder: true, there: true }, { type: 'path-kind', id: 2, folder: false, there: true }]);
    expect(asked).toEqual([`rider 7 ${file}`, `explorer path ${file}`]);
  });

  test('a network path shows its picture and opens when it is in a shared folder of a paired PC, a network path of this PC is its local path, and Windows is never asked about a stranger', async () => {
    const shot = path.join(tmp, 'pictures', 'shot 1.png');
    fs.mkdirSync(path.dirname(shot), { recursive: true });
    fs.writeFileSync(shot, 'made-up image');
    const reads: string[] = [];
    const there = '\\\\travel-laptop\\C\\work\\shot.png';
    const network = createNetworkFiles({
      own: () => ({ computer: 'desk-pc', folders: [{ name: 'pictures', path: path.dirname(shot) }] }),
      peers: () => [{ device: 'laptop-id', name: 'travel-laptop', network: { computer: 'travel-laptop', folders: [{ name: 'C', path: 'C:\\' }] }, origin: 'https://travel-laptop.demo-net.ts.net', online: true }],
      reads: {
        stat: async (file) => (reads.push(file), { size: 12, mtimeMs: 1, file: file === there, folder: file !== there }),
        open: async (file) => (reads.push(file), { size: 12, mtimeMs: 1, file: true, folder: false }),
        read: async (file) => (reads.push(file), Buffer.from('from afar')),
        real: async (file) => file,
      },
    });
    extra = { networkFiles: network };
    const { port } = await start();
    const get = (file: string) => request(port, good(port), 'GET', `/path-preview?path=${encodeURIComponent(file)}`);
    const own = await get('\\\\DESK-PC\\pictures\\shot 1.png');
    expect([own.status, own.body, decodeURIComponent(String(own.headers['x-harness-path']))]).toEqual([200, 'made-up image', shot]);
    expect(reads).toEqual([]);
    const far = await get(there);
    expect([far.status, far.headers['content-type'], far.body, decodeURIComponent(String(far.headers['x-harness-path']))]).toEqual([200, 'image/png', 'from afar', there]);
    reads.length = 0;
    asked.length = 0;
    for (const file of ['\\\\nas\\C\\shot.png', '\\\\desk-pc\\private\\shot.png', '\\\\travel-laptop\\C$\\shot.png']) expect((await get(file)).status).toBe(404);
    const client = openSocket(port, good(port));
    await client.next('snapshot');
    const run = (id: number, file: string, action = 'open'): void => client.socket.send(JSON.stringify({ type: 'path-action', id, action, path: file, line: null }));
    run(1, '\\\\nas\\C\\shot.png');
    await expect.poll(() => client.messages.filter((message) => message.type === 'session-action-result').length).toBe(1);
    expect(reads).toEqual([]);
    run(2, there, 'show-in-explorer');
    await expect.poll(() => asked.length).toBe(1);
    run(3, '\\\\desk-pc\\pictures\\shot 1.png');
    await expect.poll(() => asked.length).toBe(2);
    expect(asked).toEqual([`shared show-in-explorer file ${there}`, `open path ${shot}`]);
    expect(client.messages.filter((message) => message.type === 'session-action-result')).toMatchObject([{ id: 1, error: expect.stringContaining('paired PC') }, { id: 2, error: null }, { id: 3, error: null }]);
  });

  test('new_session starts a Session with a mode no wider than the caller, with a Tab that does not take the active place; a tool Session cannot start one; an untrusted folder gets a refusal', async () => {
    const engine = await start();
    const { port } = engine;
    const client = openSocket(port, good(port));
    await client.next('snapshot');
    const launches = openLaunchStore(store?.db as NonNullable<typeof store>['db']);
    launches.save('caller', { cwd: path.join(tmp, 'project'), model: null, effort: null, permissionMode: 'acceptEdits', additionalDirectories: [], title: null });
    const active = (await snapshotOf(port)).tabs.active;

    const started = await engine.startSession({ prompt: 'Fix the build', name: 'Fix the build', permissionMode: 'bypassPermissions' }, 'caller');
    if ('refused' in started) throw new Error(started.refused);
    expect(started.folder).toBe(path.join(tmp, 'project'));
    expect(launches.get(started.sessionId)?.permissionMode).toBe('acceptEdits');
    await engineState(client, started.sessionId, 'idle');
    const tabs = (await snapshotOf(port)).tabs;
    expect(tabs.active).toBe(active);
    expect(tabs.tabs.some((tab) => tab.sessionId === started.sessionId)).toBe(true);

    const chained = await engine.startSession({ prompt: 'Start one more' }, started.sessionId);
    expect('refused' in chained && chained.refused).toContain('cannot start a Session');

    const folder = path.join(tmp, 'mcp-project');
    fs.mkdirSync(folder);
    fs.writeFileSync(path.join(folder, '.mcp.json'), '{}');
    const engines = spawnedArgs.length;
    const untrusted = await engine.startSession({ prompt: 'Fix the build', folder }, 'caller');
    expect('refused' in untrusted && untrusted.refused).toContain('is not trusted yet');
    expect(spawnedArgs.length).toBe(engines);
  });

  test('an agent on another PC starts a Session with a mode no wider than its own, in a folder that this PC trusts, and with no Tab; a Session that a tool started there starts none', async () => {
    const engine = await start();
    const launches = openLaunchStore(store?.db as NonNullable<typeof store>['db']);
    const caller = { sessionId: 'far', mode: 'acceptEdits', fromTool: false };
    const started = await engine.startSession({ prompt: 'Fix the build', folder: path.join(tmp, 'project'), permissionMode: 'bypassPermissions' }, caller);
    if ('refused' in started) throw new Error(started.refused);
    expect(launches.get(started.sessionId)?.permissionMode).toBe('acceptEdits');
    expect((await snapshotOf(engine.port)).tabs.tabs.some((tab) => tab.sessionId === started.sessionId)).toBe(false);
    const folder = path.join(tmp, 'mcp-project');
    fs.mkdirSync(folder);
    fs.writeFileSync(path.join(folder, '.mcp.json'), '{}');
    expect(await engine.startSession({ prompt: 'Fix the build', folder }, caller)).toEqual({ refused: expect.stringContaining('is not trusted yet') });
    expect(await engine.startSession({ prompt: 'Fix the build', folder: path.join(tmp, 'project') }, { ...caller, fromTool: true })).toEqual({ refused: expect.stringContaining('cannot start a Session') });
  });

  test('a Prompt of an agent starts a Turn of an idle Session, waits in the queue of a busy one, never counts as a Prompt of the user, and does not start a Session in a folder that is not trusted', async () => {
    const engine = await start();
    const client = openSocket(engine.port, good(engine.port));
    await client.next('snapshot');
    const db = store?.db as NonNullable<typeof store>['db'];
    const launches = openLaunchStore(db);
    const launch = { cwd: path.join(tmp, 'project'), model: null, effort: null, permissionMode: null, additionalDirectories: [], title: null };
    const folder = path.join(tmp, 'mcp-project');
    fs.mkdirSync(folder);
    fs.writeFileSync(path.join(folder, '.mcp.json'), '{}');
    launches.save('closed', { ...launch, cwd: folder });
    const id = '33333333-3333-4333-8333-333333333333';
    const text = agentPrompt({ sessionId: 'far', name: 'Plan the week', device: '11111111-1111-4111-8111-111111111111', deviceName: 'desk-pc', mode: 'default' }, id, 'Test the shader.', true);
    expect(await engine.promptSession('closed', text, id, () => null)).toEqual({ refused: expect.stringContaining('is not trusted yet') });

    const started = await engine.startSession({ prompt: 'Fix the build', folder: launch.cwd }, { sessionId: 'far', mode: 'default', fromTool: false });
    if ('refused' in started) throw new Error(started.refused);
    expect(await engine.promptSession(started.sessionId, text, id, () => null)).toEqual({ state: 'queued' });
    expect((await snapshotOf(engine.port)).queues[started.sessionId]?.map((row) => row.text)).toEqual(['Message from Plan the week: Test the shader.']);
    await engineState(client, started.sessionId, 'idle');
    client.socket.send(JSON.stringify({ type: 'queue-remove', uuid: id }));
    await expect.poll(async () => (await snapshotOf(engine.port)).queues[started.sessionId] ?? []).toEqual([]);
    expect(await engine.promptSession(started.sessionId, text.replace(id, '44444444-4444-4444-8444-444444444444'), '44444444-4444-4444-8444-444444444444', () => null)).toEqual({ state: 'working' });
    expect(JSON.stringify(db.prepare('SELECT data FROM sent_prompts').all())).not.toContain('Test the shader.');
  });

  test('two new_session calls at 9 working tool Sessions: one starts, the other gets the limit refusal', async () => {
    const engine = await start();
    const db = store?.db as NonNullable<typeof store>['db'];
    const launches = openLaunchStore(db);
    for (const caller of ['caller-a', 'caller-b']) launches.save(caller, { cwd: path.join(tmp, 'project'), model: null, effort: null, permissionMode: 'default', additionalDirectories: [], title: null });
    const marks = openToolSessions(db);
    const working = new Set(Array.from({ length: 9 }, (_, index) => `w${index}`));
    for (const id of working) marks.mark(id, 'caller-a');
    const live = liveEngines as NonNullable<typeof liveEngines>;
    const get = live.get.bind(live);
    live.get = ((id: string) => (working.has(id) ? { busy: () => true } : get(id))) as typeof live.get;

    const results = await Promise.all([engine.startSession({ prompt: 'Fix the build' }, 'caller-a'), engine.startSession({ prompt: 'Fix the tests' }, 'caller-b')]);
    expect(results.filter((result) => !('refused' in result))).toHaveLength(1);
    expect(results.flatMap((result) => ('refused' in result ? [result.refused] : []))).toEqual([expect.stringContaining('the limit is 10')]);
  });

  test('the first send in a folder with project MCP servers asks for trust; Cancel keeps the Draft with the cursor at its end and starts nothing; Trust starts the Session and the side store keeps the answer', async () => {
    const { port } = await start();
    const client = openSocket(port, good(port));
    await client.next('snapshot');
    const folder = path.join(tmp, 'mcp-project');
    fs.mkdirSync(folder);
    fs.writeFileSync(path.join(folder, '.mcp.json'), '{}');
    const hello = { parts: [{ kind: 'text', text: 'Hello' }], cursor: 5 };
    client.socket.send(JSON.stringify({ type: 'tab-new-session', newTab: true, folder }));
    await expect.poll(async () => (await snapshotOf(port)).tabs.tabs.length).toBe(2);
    const tab = (await snapshotOf(port)).tabs.active;
    client.socket.send(JSON.stringify({ type: 'send-prompt', tab, draft: { ...hello, cursor: 0 } }));
    expect(await client.next('ask')).toEqual({ type: 'ask', tab, ask: { kind: 'trust', project: folder } });
    expect(await draftOf(port, `tab:${tab}`)).toEqual(hello);
    client.socket.send(JSON.stringify({ type: 'ask-answer', tab, yes: false }));
    await expect.poll(async () => (await snapshotOf(port)).asks).toEqual({});
    expect((await snapshotOf(port)).tabs.tabs[1]?.sessionId).toBeNull();

    client.socket.send(JSON.stringify({ type: 'send-prompt', tab, draft: hello }));
    await expect.poll(async () => (await snapshotOf(port)).asks[tab]).toEqual({ kind: 'trust', project: folder });
    client.socket.send(JSON.stringify({ type: 'ask-answer', tab, yes: true }));
    await expect.poll(async () => (await snapshotOf(port)).tabs.tabs[1]?.sessionId ?? null).not.toBeNull();
    await engineState(client, (await snapshotOf(port)).tabs.tabs[1]?.sessionId ?? '', 'idle');

    client.socket.send(JSON.stringify({ type: 'tab-new-session', newTab: true, folder }));
    await expect.poll(async () => (await snapshotOf(port)).tabs.tabs.length).toBe(3);
    const next = (await snapshotOf(port)).tabs.active;
    client.socket.send(JSON.stringify({ type: 'send-prompt', tab: next, draft: hello }));
    await expect.poll(async () => (await snapshotOf(port)).tabs.tabs[2]?.sessionId ?? null).not.toBeNull();
    expect(client.messages.filter((m) => m.type === 'ask' && m.ask !== null)).toHaveLength(2);
    await engineState(client, (await snapshotOf(port)).tabs.tabs[2]?.sessionId ?? '', 'idle');
  });

  test('the Project settings keep a Start command; the folder facts show it, and at the first send it runs in the Session folder before the Engine: a failure asks, Cancel keeps the Draft, and exit code 0 starts the Session', async () => {
    const kept = new Map<string, ProjectSettings>();
    const runs: Array<{ command: string; folder: string; events: StartEvents; killed: boolean }> = [];
    extra = {
      projectSettings: { get: (project) => kept.get(project) ?? noProjectSettings, set: (project, settings) => (kept.set(project, settings), settings) },
      startCommands: (command, folder, events) => {
        const run = { command, folder, events, killed: false };
        runs.push(run);
        return { kill: () => void (run.killed = true) };
      },
    };
    const { port } = await start();
    const client = openSocket(port, good(port));
    await client.next('snapshot');
    const folder = path.join(tmp, 'start-project');
    fs.mkdirSync(folder);
    client.socket.send(JSON.stringify({ type: 'project-settings-save', project: folder, settings: { startCommand: 'start-demo', startOnResume: false } }));
    expect(await client.next('project-settings')).toEqual({ type: 'project-settings', project: folder, settings: { ...noProjectSettings, startCommand: 'start-demo' } });
    client.socket.send(JSON.stringify({ type: 'folder-facts', folder }));
    expect(await client.next('folder-facts')).toEqual({ type: 'folder-facts', folder, git: false, unity: false, worktrees: null, project: folder, start: { ...noProjectSettings, startCommand: 'start-demo' }, defaults: { model: null, effort: null, permissionMode: null } });

    const hello = { parts: [{ kind: 'text', text: 'Hello' }], cursor: 5 };
    client.socket.send(JSON.stringify({ type: 'tab-new-session', newTab: true, folder }));
    await expect.poll(async () => (await snapshotOf(port)).tabs.tabs.length).toBe(2);
    const tab = (await snapshotOf(port)).tabs.active;
    client.socket.send(JSON.stringify({ type: 'send-prompt', tab, draft: hello }));
    await expect.poll(async () => (await snapshotOf(port)).asks[tab]).toEqual({ kind: 'start', command: 'start-demo', folder, phase: 'running', output: '', code: null });
    expect(runs.map((run) => [run.command, run.folder])).toEqual([['start-demo', folder]]);
    runs[0]?.events.output('Not inside a worktree.\n');
    runs[0]?.events.exit(1);
    await expect.poll(async () => (await snapshotOf(port)).asks[tab]).toMatchObject({ phase: 'failed', code: 1, output: 'Not inside a worktree.\n' });
    client.socket.send(JSON.stringify({ type: 'ask-answer', tab, yes: false }));
    await expect.poll(async () => (await snapshotOf(port)).asks).toEqual({});
    expect((await snapshotOf(port)).tabs.tabs[1]?.sessionId).toBeNull();
    expect(await draftOf(port, `tab:${tab}`)).toEqual(hello);

    client.socket.send(JSON.stringify({ type: 'send-prompt', tab, draft: hello }));
    await expect.poll(() => runs.length).toBe(2);
    runs[1]?.events.exit(0);
    await expect.poll(async () => (await snapshotOf(port)).tabs.tabs[1]?.sessionId ?? null).not.toBeNull();
    expect((await snapshotOf(port)).asks).toEqual({});
    await engineState(client, (await snapshotOf(port)).tabs.tabs[1]?.sessionId ?? '', 'idle');

    client.socket.send(JSON.stringify({ type: 'tab-new-session', newTab: true, folder }));
    await expect.poll(async () => (await snapshotOf(port)).tabs.tabs.length).toBe(3);
    const next = (await snapshotOf(port)).tabs.active;
    client.socket.send(JSON.stringify({ type: 'tab-page-state', tab: next, state: { folder, runStart: false } }));
    await expect.poll(async () => (await snapshotOf(port)).tabs.tabs[2]?.page?.state).toMatchObject({ runStart: false });
    client.socket.send(JSON.stringify({ type: 'send-prompt', tab: next, draft: hello }));
    await expect.poll(async () => (await snapshotOf(port)).tabs.tabs[2]?.sessionId ?? null).not.toBeNull();
    expect(runs).toHaveLength(2);
    await engineState(client, (await snapshotOf(port)).tabs.tabs[2]?.sessionId ?? '', 'idle');
  });

  test('Send at a failed Start command runs it again, and with the switch of the form off it starts the Session; a Session that you open meanwhile gets a Tab of its own', async () => {
    const read = '5e55a0f1-0000-4000-8000-0000000000eb';
    sessions = memoryList([{ sessionId: read, file: path.join(tmp, 'claude', `${read}.jsonl`), name: 'Made up', project: null, folder: null, worktree: null, origin: 'cli', device: null, created: null, lastActivity: null, length: 1, link: null }]);
    const kept = new Map<string, ProjectSettings>();
    const runs: StartEvents[] = [];
    extra = {
      projectSettings: { get: (project) => kept.get(project) ?? noProjectSettings, set: (project, settings) => (kept.set(project, settings), settings) },
      startCommands: (_command, _folder, events) => (runs.push(events), { kill: () => {} }),
    };
    const { port } = await start();
    const client = openSocket(port, good(port));
    await client.next('snapshot');
    const folder = path.join(tmp, 'broken-start-project');
    fs.mkdirSync(folder);
    client.socket.send(JSON.stringify({ type: 'project-settings-save', project: folder, settings: { startCommand: 'start-demo', startOnResume: false } }));
    await client.next('project-settings');
    const hello = { parts: [{ kind: 'text', text: 'Hello' }], cursor: 5 };
    client.socket.send(JSON.stringify({ type: 'tab-new-session', newTab: true, folder }));
    await expect.poll(async () => (await snapshotOf(port)).tabs.tabs.length).toBe(2);
    const tab = (await snapshotOf(port)).tabs.active;
    const phase = async () => ((await snapshotOf(port)).asks[tab] as { phase?: string } | undefined)?.phase ?? null;

    client.socket.send(JSON.stringify({ type: 'send-prompt', tab, draft: hello }));
    await expect.poll(phase).toBe('running');
    client.socket.send(JSON.stringify({ type: 'send-prompt', tab, draft: hello }));
    await expect.poll(() => client.messages.filter((message) => message.type === 'draft')).toHaveLength(2);
    expect(runs).toHaveLength(1);
    runs[0]?.exit(1);
    await expect.poll(phase).toBe('failed');

    client.socket.send(JSON.stringify({ type: 'send-prompt', tab, draft: hello }));
    await expect.poll(phase).toBe('running');
    expect(runs).toHaveLength(2);
    runs[1]?.exit(1);
    await expect.poll(phase).toBe('failed');

    client.socket.send(JSON.stringify({ type: 'open-session', sessionId: read }));
    await expect.poll(async () => (await snapshotOf(port)).tabs.tabs.map((item) => item.sessionId)).toEqual([null, null, read]);
    expect((await snapshotOf(port)).tabs.tabs[1]?.page?.id).toBe('new-session');

    client.socket.send(JSON.stringify({ type: 'tab-page-state', tab, state: { folder, runStart: false } }));
    await expect.poll(async () => (await snapshotOf(port)).tabs.tabs[1]?.page?.state).toMatchObject({ runStart: false });
    client.socket.send(JSON.stringify({ type: 'send-prompt', tab, draft: hello }));
    await expect.poll(async () => (await snapshotOf(port)).tabs.tabs[1]?.sessionId ?? null).not.toBeNull();
    expect((await snapshotOf(port)).tabs.active).toBe((await snapshotOf(port)).tabs.tabs[2]?.id);
    expect(runs).toHaveLength(2);
    expect((await snapshotOf(port)).asks).toEqual({});
    await engineState(client, (await snapshotOf(port)).tabs.tabs[1]?.sessionId ?? '', 'idle');
  });

  test('a text that you type while a new Session starts is not lost: an edit of the Prompt during the Start command goes out with it, and a text after the send is the Draft of the new Session', async () => {
    const runs: StartEvents[] = [];
    extra = {
      projectSettings: { get: (project) => (path.basename(project) === 'with-command' ? { ...noProjectSettings, startCommand: 'start-demo' } : noProjectSettings), set: (_project, settings) => settings },
      startCommands: (_command, _folder, events) => (runs.push(events), { kill: () => {} }),
    };
    const { port } = await start();
    const client = openSocket(port, good(port));
    await client.next('snapshot');
    const text = (words: string) => ({ parts: [{ kind: 'text', text: words }], cursor: words.length });
    const tabIn = async (tab: string) => (await snapshotOf(port)).tabs.tabs.find((item) => item.id === tab);
    const formIn = async (name: string): Promise<string> => {
      const folder = path.join(tmp, name);
      fs.mkdirSync(folder);
      const { length } = (await snapshotOf(port)).tabs.tabs;
      client.socket.send(JSON.stringify({ type: 'tab-new-session', newTab: true, folder }));
      await expect.poll(async () => (await snapshotOf(port)).tabs.tabs.length).toBe(length + 1);
      return (await snapshotOf(port)).tabs.active;
    };
    const startedIn = async (tab: string): Promise<string> => {
      await expect.poll(async () => (await tabIn(tab))?.sessionId ?? null).not.toBeNull();
      return (await tabIn(tab))?.sessionId ?? '';
    };
    const sentTo = (sessionId: string) => createSentPrompts(store?.db as never).last(sessionId)?.parts;

    const edited = await formIn('with-command');
    client.socket.send(JSON.stringify({ type: 'send-prompt', tab: edited, draft: text('Fix the build') }));
    await expect.poll(async () => (await snapshotOf(port)).asks[edited]).toMatchObject({ phase: 'running' });
    client.socket.send(JSON.stringify({ type: 'save-draft', owner: `tab:${edited}`, draft: text('Fix the build and the test') }));
    await expect.poll(() => draftOf(port, `tab:${edited}`)).toEqual(text('Fix the build and the test'));
    runs[0]?.exit(0);
    const first = await startedIn(edited);
    expect(sentTo(first)).toEqual(text('Fix the build and the test').parts);
    expect(await draftOf(port, first)).toEqual({ parts: [], cursor: 0 });

    const quick = await formIn('no-command');
    client.socket.send(JSON.stringify({ type: 'send-prompt', tab: quick, draft: text('Fix the build') }));
    client.socket.send(JSON.stringify({ type: 'save-draft', owner: `tab:${quick}`, draft: text('Then run the test') }));
    const second = await startedIn(quick);
    expect(sentTo(second)).toEqual(text('Fix the build').parts);
    expect(await draftOf(port, second)).toEqual(text('Then run the test'));
    for (const sessionId of [first, second]) await engineState(client, sessionId, 'idle');
  });

  test.each([false, true])('a Session host that does not report kept commands gets no spawn-command: the page asks to start anyway, and the menu run gives the reason (kept commands %s)', async (keeps) => {
    const pipeName = `\\\\.\\pipe\\harness-test-${randomUUID()}`;
    const lines: string[] = [];
    const host = net.createServer((socket) => {
      socket.on('error', () => {});
      socket.on(
        'data',
        createLineSplitter((line) => {
          lines.push(line);
          const message = parseHostLine(line);
          if (message?.__host === 'status') socket.write(hostLine({ __host: 'status-result', current: 1, lastGood: 1, ...(keeps ? { keptCommands: true } : {}) }));
          if (message?.__host === 'spawn-command') socket.end(hostLine({ __host: 'command-exit', code: 0, signal: null }));
        }),
      );
    });
    await new Promise<void>((resolve) => host.listen(pipeName, resolve));
    try {
      const kept = new Map<string, ProjectSettings>();
      extra = {
        projectSettings: { get: (project) => kept.get(project) ?? noProjectSettings, set: (project, settings) => (kept.set(project, settings), settings) },
        startCommands: hostStartRunner(hostCommands(pipeName, token), (command) => ({ command: 'made-up-shell.exe', args: [command] })),
        startCheck: startCheck(() => hostKeepsCommands(pipeName, token)),
      };
      const { port } = await start();
      const client = openSocket(port, good(port));
      await client.next('snapshot');
      const folder = path.join(tmp, 'old-host-project');
      fs.mkdirSync(folder);
      client.socket.send(JSON.stringify({ type: 'project-settings-save', project: folder, settings: { startCommand: 'start-demo', startOnResume: false } }));
      await client.next('project-settings');
      const hello = { parts: [{ kind: 'text', text: 'Hello' }], cursor: 5 };
      client.socket.send(JSON.stringify({ type: 'tab-new-session', newTab: true, folder }));
      await expect.poll(async () => (await snapshotOf(port)).tabs.tabs.length).toBe(2);
      const tab = (await snapshotOf(port)).tabs.active;
      client.socket.send(JSON.stringify({ type: 'send-prompt', tab, draft: hello }));
      if (keeps) {
        await expect.poll(async () => (await snapshotOf(port)).tabs.tabs[1]?.sessionId ?? null).not.toBeNull();
        expect(lines.some((line) => parseHostLine(line)?.__host === 'spawn-command')).toBe(true);
      } else {
        await expect.poll(async () => (await snapshotOf(port)).asks[tab]).toEqual({ kind: 'start', command: 'start-demo', folder, phase: 'blocked', output: '', code: null, reason: 'The Start command needs a Full restart of the Harness first.' });
        client.socket.send(JSON.stringify({ type: 'start-command-run', id: 7, project: folder }));
        expect(await client.next('start-command-result')).toEqual({ type: 'start-command-result', id: 7, ok: false, text: 'The Start command needs a Full restart of the Harness first.' });
        client.socket.send(JSON.stringify({ type: 'ask-answer', tab, yes: true }));
        await expect.poll(async () => (await snapshotOf(port)).tabs.tabs[1]?.sessionId ?? null).not.toBeNull();
        expect(lines.some((line) => parseHostLine(line)?.__host === 'status')).toBe(true);
        expect(lines.some((line) => parseHostLine(line)?.__host === 'spawn-command')).toBe(false);
      }
      await engineState(client, (await snapshotOf(port)).tabs.tabs[1]?.sessionId ?? '', 'idle');
    } finally {
      await new Promise<void>((resolve) => host.close(() => resolve()));
    }
  });

  test('a Session whose Engine stopped gets its Prompt back into the Draft, and the next Prompt starts a new Engine', async () => {
    const id = '5e55a0f1-0000-4000-8000-0000000000ea';
    const folder = path.join(tmp, 'project');
    sessions = memoryList([{ sessionId: id, file: path.join(tmp, 'claude', `${id}.jsonl`), name: 'Made up', project: { path: folder, name: 'project', folderGone: false }, folder, worktree: null, origin: 'cli', device: null, created: null, lastActivity: null, length: 1, link: null }]);
    const run = path.join(tmp, 'claude', 'fake-engine-run.jsonl');
    const healthy = fs.readFileSync(run, 'utf8');
    fs.writeFileSync(
      run,
      healthy
        .split('\n')
        .filter((line) => line.trim() !== '')
        .map((line) => {
          const record = JSON.parse(line) as { line: { response?: { response?: { account?: unknown } } } };
          if (record.line.response?.response?.account !== undefined) record.line.response.response.account = { apiKeySource: 'ANTHROPIC_API_KEY' };
          return JSON.stringify(record);
        })
        .join('\n') + '\n',
    );
    const { port } = await start();
    const client = openSocket(port, good(port));
    await client.next('snapshot');
    client.socket.send(JSON.stringify({ type: 'open-session', sessionId: id }));
    await expect.poll(async () => (await snapshotOf(port)).tabs.tabs[0]?.sessionId).toBe(id);
    const tab = (await snapshotOf(port)).tabs.active;
    const hello = { parts: [{ kind: 'text', text: 'Hello' }], cursor: 5 };

    client.socket.send(JSON.stringify({ type: 'send-prompt', tab, draft: hello }));
    await engineState(client, id, 'stopped');
    await expect.poll(async () => ((await draftOf(port, id)) as { parts?: unknown }).parts).toEqual(hello.parts);

    fs.writeFileSync(run, healthy);
    spawnedArgs.length = 0;
    client.socket.send(JSON.stringify({ type: 'send-prompt', tab, draft: hello }));
    await engineState(client, id, 'idle');
    expect(spawnedArgs).toHaveLength(1);
  });

  test('the first Prompt of a new Tab whose Engine is logged off goes back into the Draft of the new Session that the Tab now shows', async () => {
    const run = path.join(tmp, 'claude', 'fake-engine-run.jsonl');
    fs.writeFileSync(
      run,
      fs
        .readFileSync(run, 'utf8')
        .split('\n')
        .filter((line) => line.trim() !== '')
        .map((line) => {
          const record = JSON.parse(line) as { line: { response?: { response?: { account?: unknown } } } };
          if (record.line.response?.response?.account !== undefined) record.line.response.response.account = { tokenSource: 'none', apiKeySource: 'none' };
          return JSON.stringify(record);
        })
        .join('\n') + '\n',
    );
    const { port } = await start();
    const client = openSocket(port, good(port));
    const tab = ((await client.next('snapshot')) as Snapshot).tabs.active;
    const hello = { parts: [{ kind: 'text', text: 'Fix the build' }], cursor: 13 };

    client.socket.send(JSON.stringify({ type: 'send-prompt', tab, draft: hello }));
    const sessionId = (((await client.next('tabs')) as Extract<ServerMessage, { type: 'tabs' }>).tabs.tabs[0]?.sessionId ?? '');
    await engineState(client, sessionId, 'stopped');

    await expect.poll(async () => ((await draftOf(port, sessionId)) as { parts?: unknown }).parts).toEqual(hello.parts);
    expect((await snapshotOf(port)).tabs.tabs[0]?.sessionId).toBe(sessionId);
  });

  test('Ctrl+Enter in an untrusted Project with project settings asks for trust and starts no Engine before Trust', async () => {
    const id = '5e55a0f1-0000-4000-8000-0000000000e9';
    const folder = path.join(tmp, 'settings-project');
    fs.mkdirSync(path.join(folder, '.claude'), { recursive: true });
    fs.writeFileSync(path.join(folder, '.claude', 'settings.json'), '{}');
    sessions = memoryList([{ sessionId: id, file: path.join(tmp, 'claude', `${id}.jsonl`), name: 'Made up', project: { path: folder, name: 'settings-project', folderGone: false }, folder, worktree: null, origin: 'cli', device: null, created: null, lastActivity: null, length: 1, link: null }]);
    const { port } = await start();
    openLaunchStore(store?.db as never).save(id, { cwd: folder, model: null, effort: null, permissionMode: 'acceptEdits', additionalDirectories: [], title: null });
    const client = openSocket(port, good(port));
    await client.next('snapshot');
    client.socket.send(JSON.stringify({ type: 'open-session', sessionId: id }));
    await expect.poll(async () => (await snapshotOf(port)).tabs.tabs[0]?.sessionId).toBe(id);
    const tab = (await snapshotOf(port)).tabs.active;
    spawnedArgs.length = 0;

    client.socket.send(JSON.stringify({ type: 'send-now', tab, draft: { parts: [{ kind: 'text', text: 'Now.' }], cursor: 4 } }));

    expect(await client.next('ask')).toEqual({ type: 'ask', tab, ask: { kind: 'trust', project: folder } });
    expect(spawnedArgs).toEqual([]);
    expect((await snapshotOf(port)).engines[id]).toBeUndefined();
    client.socket.send(JSON.stringify({ type: 'ask-answer', tab, yes: true }));
    await engineState(client, id, 'idle');
    expect(spawnedArgs[0]).toEqual(expect.arrayContaining([`--resume=${id}`]));
  });

  test('session-send to a Session with no Engine in an untrusted folder asks for trust, starts no Engine before Trust, and answers when the Prompt is sent', async () => {
    const id = '5e55a0f1-0000-4000-8000-0000000000f1';
    const folder = path.join(tmp, 'mcp-send-project');
    fs.mkdirSync(folder);
    fs.writeFileSync(path.join(folder, '.mcp.json'), '{}');
    sessions = memoryList([{ sessionId: id, file: path.join(tmp, 'claude', `${id}.jsonl`), name: 'Made up', project: { path: folder, name: 'mcp-send-project', folderGone: false }, folder, worktree: null, origin: 'cli', device: null, created: null, lastActivity: null, length: 1, link: null }]);
    const { port } = await start();
    openLaunchStore(store?.db as never).save(id, { cwd: folder, model: null, effort: null, permissionMode: 'acceptEdits', additionalDirectories: [], title: null });
    const client = openSocket(port, good(port));
    await client.next('snapshot');
    client.socket.send(JSON.stringify({ type: 'open-session', sessionId: id }));
    await expect.poll(async () => (await snapshotOf(port)).tabs.tabs[0]?.sessionId).toBe(id);
    const tab = (await snapshotOf(port)).tabs.active;
    spawnedArgs.length = 0;

    client.socket.send(JSON.stringify({ type: 'session-send', id: 7, sessionId: id, text: 'Two comments.' }));

    expect(await client.next('ask')).toEqual({ type: 'ask', tab, ask: { kind: 'trust', project: folder } });
    expect(spawnedArgs).toEqual([]);
    expect((await snapshotOf(port)).engines[id]).toBeUndefined();
    expect(client.messages.filter((m) => m.type === 'session-action-result')).toEqual([]);
    client.socket.send(JSON.stringify({ type: 'ask-answer', tab, yes: true }));
    await expect.poll(() => client.messages.filter((m) => m.type === 'session-action-result')).toEqual([{ type: 'session-action-result', id: 7, error: null }]);
    expect(spawnedArgs[0]).toEqual(expect.arrayContaining([`--resume=${id}`]));
    await engineState(client, id, 'idle');
  });

  test('side-ask to a Session with no Engine in an untrusted folder asks for trust and starts no Engine before Trust', async () => {
    const id = '5e55a0f1-0000-4000-8000-0000000000f3';
    const folder = path.join(tmp, 'mcp-side-project');
    fs.mkdirSync(folder);
    fs.writeFileSync(path.join(folder, '.mcp.json'), '{}');
    sessions = memoryList([{ sessionId: id, file: path.join(tmp, 'claude', `${id}.jsonl`), name: 'Made up', project: { path: folder, name: 'mcp-side-project', folderGone: false }, folder, worktree: null, origin: 'cli', device: null, created: null, lastActivity: null, length: 1, link: null }]);
    const asked: string[] = [];
    extra = { sideChat: { view: () => emptySideChat, ask: async (_sessionId, question, run) => {
          asked.push(question);
          await run([], new AbortController().signal).catch(() => null);
        }, stop: () => {}, clear: () => {}, subscribe: () => () => {}, pick: () => ({ model: null, effort: null }), setPick: () => {}, record: () => ({ entries: [], running: null }) } };
    const { port } = await start();
    openLaunchStore(store?.db as never).save(id, { cwd: folder, model: null, effort: null, permissionMode: 'acceptEdits', additionalDirectories: [], title: null });
    const client = openSocket(port, good(port));
    await client.next('snapshot');
    client.socket.send(JSON.stringify({ type: 'open-session', sessionId: id }));
    await expect.poll(async () => (await snapshotOf(port)).tabs.tabs[0]?.sessionId).toBe(id);
    const tab = (await snapshotOf(port)).tabs.active;
    spawnedArgs.length = 0;

    client.socket.send(JSON.stringify({ type: 'side-ask', sessionId: id, question: 'Which file?' }));

    expect(await client.next('ask')).toEqual({ type: 'ask', tab, ask: { kind: 'trust', project: folder } });
    expect(spawnedArgs).toEqual([]);
    expect(asked).toEqual([]);
    client.socket.send(JSON.stringify({ type: 'ask-answer', tab, yes: true }));
    await expect.poll(() => spawnedArgs[0]).toEqual(expect.arrayContaining([`--resume=${id}`]));
    await expect.poll(() => asked[0]).toBe('Which file?');
  });

  test('session-send during a Quit starts no Engine and sends nothing: the Prompt goes to the Queue', async () => {
    const id = '5e55a0f1-0000-4000-8000-0000000000f2';
    const folder = path.join(tmp, 'project');
    sessions = memoryList([{ sessionId: id, file: path.join(tmp, 'claude', `${id}.jsonl`), name: 'Made up', project: { path: folder, name: 'project', folderGone: false }, folder, worktree: null, origin: 'cli', device: null, created: null, lastActivity: null, length: 1, link: null }]);
    const { port } = await start();
    const client = openSocket(port, good(port));
    await client.next('snapshot');
    spawnedArgs.length = 0;
    shutdown?.start('quit', false);
    await expect.poll(() => toHost).toEqual([{ __host: 'quit', cut: [] }]);

    client.socket.send(JSON.stringify({ type: 'session-send', id: 8, sessionId: id, text: 'One comment.' }));

    await expect.poll(() => client.messages.filter((m) => m.type === 'session-action-result')).toEqual([{ type: 'session-action-result', id: 8, error: null }]);
    expect((await snapshotOf(port)).queues[id]?.map((row) => row.text)).toEqual(['One comment.']);
    expect(spawnedArgs).toEqual([]);
    expect((await snapshotOf(port)).engines[id]).toBeUndefined();
    shutdown?.cancel();
  });

  test('session-resend sends the last Prompt of the Session again, with its parts, and says so when the Session has no Prompt', async () => {
    const id = '5e55a0f1-0000-4000-8000-0000000000f8';
    const folder = path.join(tmp, 'project');
    sessions = memoryList([{ sessionId: id, file: path.join(tmp, 'claude', `${id}.jsonl`), name: 'Made up', project: { path: folder, name: 'project', folderGone: false }, folder, worktree: null, origin: 'harness', device: null, created: null, lastActivity: null, length: 1, link: null }]);
    let last: { uuid: string; parts: Array<{ kind: 'text'; text: string }>; at: number } | null = null;
    extra = { sentPrompts: { parts: () => null, last: () => last } };
    const { port } = await start();
    const client = openSocket(port, good(port));
    await client.next('snapshot');

    client.socket.send(JSON.stringify({ type: 'session-resend', id: 10, sessionId: id }));
    await expect.poll(() => client.messages.filter((m) => m.type === 'session-action-result')).toEqual([{ type: 'session-action-result', id: 10, error: 'The Harness has no Prompt of this Session to send again.' }]);

    last = { uuid: 'p-1', parts: [{ kind: 'text', text: 'The Prompt that failed.' }], at: 0 };
    shutdown?.start('quit', false);
    client.socket.send(JSON.stringify({ type: 'session-resend', id: 11, sessionId: id }));

    await expect.poll(() => client.messages.filter((m) => m.type === 'session-action-result').at(-1)).toEqual({ type: 'session-action-result', id: 11, error: null });
    expect((await snapshotOf(port)).queues[id]?.map((row) => row.text)).toEqual(['The Prompt that failed.']);
    shutdown?.cancel();
  });

  test('a Prompt that you remove from the Queue goes to the unsent drafts of its Session, so Up brings it back', async () => {
    const id = '5e55a0f1-0000-4000-8000-0000000000f8';
    const folder = path.join(tmp, 'project');
    sessions = memoryList([{ sessionId: id, file: path.join(tmp, 'claude', `${id}.jsonl`), name: 'Made up', project: { path: folder, name: 'project', folderGone: false }, folder, worktree: null, origin: 'harness', device: null, created: null, lastActivity: null, length: 1, link: null }]);
    const { calls, history } = unsentCalls();
    extra = { history };
    const { port } = await start();
    const client = openSocket(port, good(port));
    await client.next('snapshot');
    shutdown?.start('quit', false);
    client.socket.send(JSON.stringify({ type: 'session-send', id: 9, sessionId: id, text: 'Also, check the dates.' }));
    await expect.poll(async () => (await snapshotOf(port)).queues[id]?.length).toBe(1);

    client.socket.send(JSON.stringify({ type: 'queue-remove', uuid: (await snapshotOf(port)).queues[id]?.[0]?.uuid }));

    await expect.poll(() => calls).toEqual([{ project: folder, sessionId: id, text: 'Also, check the dates.', owner: null }]);
    expect((await snapshotOf(port)).queues[id] ?? []).toEqual([]);
    shutdown?.cancel();
  });

  test('Cancel of a Quit sends the Prompts that the wait kept in the Queue', async () => {
    const id = '5e55a0f1-0000-4000-8000-0000000000f7';
    const folder = path.join(tmp, 'project');
    sessions = memoryList([{ sessionId: id, file: path.join(tmp, 'claude', `${id}.jsonl`), name: 'Made up', project: { path: folder, name: 'project', folderGone: false }, folder, worktree: null, origin: 'harness', device: null, created: null, lastActivity: null, length: 1, link: null }]);
    const { port } = await start();
    const client = openSocket(port, good(port));
    await client.next('snapshot');
    shutdown?.start('quit', false);
    client.socket.send(JSON.stringify({ type: 'session-send', id: 9, sessionId: id, text: 'Kept for later.' }));
    await expect.poll(async () => (await snapshotOf(port)).queues[id]?.length).toBe(1);

    client.socket.send(JSON.stringify({ type: 'shutdown-cancel' }));

    await engineState(client, id, 'idle');
    expect(fs.readFileSync(path.join(tmp, 'claude', 'fake-engine-input.jsonl'), 'utf8')).toContain('Kept for later.');
    expect((await snapshotOf(port)).queues[id] ?? []).toEqual([]);
  });

  test('at the start, the Queue of an idle Session goes out, and a cut-off turn waits for the first registry read, so a CLI that has the Session open gets the banner, not a second Engine', async () => {
    const queued = '5e55a0f1-0000-4000-8000-0000000000f8';
    const cut = '5e55a0f1-0000-4000-8000-0000000000f9';
    const folder = path.join(tmp, 'project');
    const listed = (sessionId: string): ListedSession => ({ sessionId, file: path.join(tmp, 'claude', `${sessionId}.jsonl`), name: 'Made up', project: { path: folder, name: 'project', folderGone: false }, folder, worktree: null, origin: 'harness', device: null, created: null, lastActivity: null, length: 1, link: null });
    sessions = memoryList([listed(queued), listed(cut)]);
    const gone = '5e55a0f1-0000-4000-8000-0000000000fa';
    extra = { deleted: (sessionId) => sessionId === gone };
    let ready: () => void = () => {};
    Object.assign(registry, { ready: new Promise<void>((resolve) => (ready = resolve)) });
    const current = await start();
    createQueueStore(store?.db as never).add(queued, [{ kind: 'text', text: 'Sent after the start.' }], false);
    createQueueStore(store?.db as never).add(gone, [{ kind: 'text', text: 'Of a deleted Session.' }], false);
    createTurnRecords(store?.db as never).start(cut);
    const client = openSocket(current.port, good(current.port));
    await client.next('snapshot');
    spawnedArgs.length = 0;

    current.continueCuts(new Set());
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(spawnedArgs).toEqual([]);
    registry.change([{ pid: 782, procStart: '5', sessionId: cut, kind: 'interactive', entrypoint: 'cli', status: 'idle', waitingFor: null, statusUpdatedAt: null }]);
    ready();

    await engineState(client, queued, 'idle');
    expect(fs.readFileSync(path.join(tmp, 'claude', 'fake-engine-input.jsonl'), 'utf8')).toContain('Sent after the start.');
    expect(spawnedArgs.flat().join(' ')).not.toContain(gone);
    expect((await snapshotOf(current.port)).cuts[cut]).toBeDefined();
    expect(spawnedArgs.map((args) => args.find((arg) => arg.startsWith('--resume=')))).toEqual([`--resume=${queued}`]);
  });

  test('session-send to a Session that another program has open answers with the reason of the guard and starts no Engine', async () => {
    const id = '5e55a0f1-0000-4000-8000-0000000000f3';
    const folder = path.join(tmp, 'project');
    sessions = memoryList([{ sessionId: id, file: path.join(tmp, 'claude', `${id}.jsonl`), name: 'Made up', project: { path: folder, name: 'project', folderGone: false }, folder, worktree: null, origin: 'cli', device: null, created: null, lastActivity: null, length: 1, link: null }]);
    const { port } = await start();
    const client = openSocket(port, good(port));
    await client.next('snapshot');
    registry.change([{ pid: 779, procStart: '5', sessionId: id, kind: 'interactive', entrypoint: 'cli', status: 'idle', waitingFor: null, statusUpdatedAt: null }]);
    await expect.poll(async () => (await snapshotOf(port)).elsewhere[id]).toBeDefined();
    spawnedArgs.length = 0;

    client.socket.send(JSON.stringify({ type: 'session-send', id: 9, sessionId: id, text: 'One comment.' }));

    const answer = await client.next('session-action-result');
    expect(answer).toMatchObject({ type: 'session-action-result', id: 9 });
    expect((answer as { error: string | null }).error).toEqual(expect.any(String));
    expect(spawnedArgs).toEqual([]);
  });

  test('a first send in a Folder that is gone starts no Session: the Draft stays, and a notice says why', async () => {
    const { port } = await start();
    const client = openSocket(port, good(port));
    await client.next('snapshot');
    const folder = path.join(tmp, 'gone');
    client.socket.send(JSON.stringify({ type: 'tab-new-session', newTab: true, folder }));
    await expect.poll(async () => (await snapshotOf(port)).tabs.tabs.length).toBe(2);
    const tab = (await snapshotOf(port)).tabs.active;
    client.socket.send(JSON.stringify({ type: 'tab-page-state', tab, state: { folder, name: '', extraFolders: [], model: null, effort: null, permissionMode: null, worktree: false } }));
    client.socket.send(JSON.stringify({ type: 'send-prompt', tab, draft: { parts: [{ kind: 'text', text: 'Fix the build' }], cursor: 13 } }));
    expect(await client.next('notice')).toMatchObject({ sessionId: `tab:${tab}`, text: expect.stringContaining('does not exist') });
    expect((await snapshotOf(port)).tabs.tabs[1]?.sessionId ?? null).toBeNull();
    expect(spawnedArgs).toEqual([]);
  });

  test('with Worktree on in a Unity Project, the first send warns first, then makes the worktree and its branch, starts the Engine there, and records it', async () => {
    const repoFolder = path.join(tmp, 'git-project');
    fs.mkdirSync(repoFolder);
    const run = (...args: string[]): void => void execFileSync('git', args, { cwd: repoFolder, env: gitEnv(), windowsHide: true });
    run('init', '-q', '-b', 'main');
    run('config', 'user.email', 'made-up@example.invalid');
    run('config', 'user.name', 'Made Up');
    fs.writeFileSync(path.join(repoFolder, 'a.txt'), 'made up');
    fs.mkdirSync(path.join(repoFolder, 'ProjectSettings'));
    fs.writeFileSync(path.join(repoFolder, 'ProjectSettings', 'ProjectVersion.txt'), 'm_EditorVersion: 6000.0.0f1');
    run('add', '-A');
    run('commit', '-q', '-m', 'Add a.txt');
    const { port } = await start();
    const client = openSocket(port, good(port));
    await client.next('snapshot');
    client.socket.send(JSON.stringify({ type: 'tab-new-session', newTab: true, folder: repoFolder }));
    await expect.poll(async () => (await snapshotOf(port)).tabs.tabs.length).toBe(2);
    const tab = (await snapshotOf(port)).tabs.active;
    client.socket.send(JSON.stringify({ type: 'tab-page-state', tab, state: { folder: repoFolder, name: '', extraFolders: [], model: null, effort: null, permissionMode: null, worktree: true } }));
    client.socket.send(JSON.stringify({ type: 'send-prompt', tab, draft: { parts: [{ kind: 'text', text: 'Fix the made-up bug' }], cursor: 19 } }));
    expect(await client.next('ask')).toEqual({ type: 'ask', tab, ask: { kind: 'unity', project: repoFolder } });
    expect(fs.existsSync(path.join(repoFolder, '.claude', 'worktrees'))).toBe(false);
    client.socket.send(JSON.stringify({ type: 'ask-answer', tab, yes: true }));
    await expect.poll(async () => (await snapshotOf(port)).tabs.tabs[1]?.sessionId ?? null, { timeout: 10000 }).not.toBeNull();
    const sessionId = (await snapshotOf(port)).tabs.tabs[1]?.sessionId ?? '';
    const launch = openLaunchStore(store?.db as never).get(sessionId);
    expect(path.dirname(launch?.cwd ?? '')).toBe(path.join(repoFolder, '.claude', 'worktrees'));
    expect(path.basename(launch?.cwd ?? '')).toMatch(/^fix-the-made-up-[0-9a-f]{6}$/);
    expect(store?.db.prepare('SELECT path, branch, session_id FROM worktrees').all()).toEqual([{ path: launch?.cwd, branch: `claude/${path.basename(launch?.cwd ?? '')}`, session_id: sessionId }]);
    await engineState(client, sessionId, 'idle');
  });

  test('Fork in the active Tab copies the source with no Engine and with its own Draft, and Back returns to the source; /fork with a Prompt starts the Fork at once with no Tab; a Fork from the first Prompt opens the New Session page', async () => {
    const id = '5e55a0f1-0000-4000-8000-0000000000c9';
    const folder = path.join(tmp, 'project');
    const project = path.join(tmp, 'claude', 'projects', folder.replace(/[^a-zA-Z0-9]/g, '-'));
    fs.mkdirSync(project, { recursive: true });
    const file = path.join(project, `${id}.jsonl`);
    const base = { isSidechain: false, entrypoint: 'cli', cwd: folder, sessionId: id, timestamp: '2026-10-05T10:00:00.000Z' };
    fs.writeFileSync(file, [
      { ...base, type: 'user', uuid: 'f1', parentUuid: null, message: { role: 'user', content: 'The made-up start.' }, origin: { kind: 'human' } },
      { ...base, type: 'assistant', uuid: 'f2', parentUuid: 'f1', message: { id: 'msg_f2', role: 'assistant', content: [{ type: 'text', text: 'Started.' }], stop_reason: 'end_turn' } },
    ].map((item) => `${JSON.stringify(item)}\n`).join(''));
    sessions = memoryList([{ sessionId: id, file, name: 'Made-up source', project: { path: folder, name: 'project', folderGone: false }, folder, worktree: null, origin: 'cli', device: null, created: null, lastActivity: null, length: 2, link: null }]);
    const { port } = await start();
    const client = openSocket(port, good(port));
    await client.next('snapshot');
    client.socket.send(JSON.stringify({ type: 'open-session', sessionId: id }));
    await expect.poll(async () => (await snapshotOf(port)).tabs.tabs[0]?.sessionId).toBe(id);

    const sourceDraft = { parts: [{ kind: 'text', text: 'Kept in the source' }], cursor: 0 };
    client.socket.send(JSON.stringify({ type: 'save-draft', owner: id, draft: sourceDraft }));
    client.socket.send(JSON.stringify({ type: 'fork', source: id, start: { kind: 'end' }, tab: 'here' }));
    await expect.poll(async () => (await snapshotOf(port)).tabs.tabs[0]?.sessionId, { timeout: 10000 }).not.toBe(id);
    const forkId = (await snapshotOf(port)).tabs.tabs[0]?.sessionId ?? '';
    expect(fs.existsSync(path.join(project, `${forkId}.jsonl`))).toBe(true);
    expect([await draftOf(port, id), await draftOf(port, forkId)]).toEqual([sourceDraft, { parts: [], cursor: 0 }]);
    const forkDraft = { parts: [{ kind: 'text', text: 'Only in the Fork' }], cursor: 0 };
    client.socket.send(JSON.stringify({ type: 'save-draft', owner: forkId, draft: forkDraft }));
    await expect.poll(async () => draftOf(port, forkId)).toEqual(forkDraft);
    expect(await draftOf(port, id)).toEqual(sourceDraft);
    expect((await snapshotOf(port)).engines[forkId]).toBeUndefined();
    client.socket.send(JSON.stringify({ type: 'history', to: 'back' }));
    await expect.poll(async () => (await snapshotOf(port)).tabs.tabs[0]?.sessionId).toBe(id);

    spawnedArgs.length = 0;
    client.socket.send(JSON.stringify({ type: 'fork', source: id, start: { kind: 'end' }, tab: 'none', prompt: 'Go on in the Fork.' }));
    await expect.poll(() => spawnedArgs.length, { timeout: 10000 }).toBe(1);
    const started = spawnedArgs[0]?.find((arg) => arg.startsWith('--resume='))?.slice('--resume='.length) ?? '';
    expect([started === id, fs.existsSync(path.join(project, `${started}.jsonl`))]).toEqual([false, true]);
    expect((await snapshotOf(port)).tabs.tabs.map((tab) => tab.sessionId)).toEqual([id]);
    await engineState(client, started, 'idle');

    client.socket.send(JSON.stringify({ type: 'fork', source: id, start: { kind: 'prompt', uuid: 'f1' }, tab: 'here' }));
    await expect.poll(async () => (await snapshotOf(port)).tabs.tabs[0]?.page).toMatchObject({ id: 'new-session', state: { folder } });
    expect(await draftOf(port, `tab:${(await snapshotOf(port)).tabs.active}`)).toEqual({ parts: [{ kind: 'text', text: 'The made-up start.' }], cursor: 18 });
  });

  test('a Fork opens in its Tab after the Session list has it, so the Tab shows its name from the first moment', async () => {
    const id = '5e55a0f1-0000-4000-8000-0000000000ca';
    const folder = path.join(tmp, 'project');
    const project = path.join(tmp, 'claude', 'projects', folder.replace(/[^a-zA-Z0-9]/g, '-'));
    fs.mkdirSync(project, { recursive: true });
    const file = path.join(project, `${id}.jsonl`);
    const base = { isSidechain: false, entrypoint: 'cli', cwd: folder, sessionId: id, timestamp: '2026-10-05T10:00:00.000Z' };
    fs.writeFileSync(file, [
      { ...base, type: 'user', uuid: 'g1', parentUuid: null, message: { role: 'user', content: 'The made-up start.' }, origin: { kind: 'human' } },
      { ...base, type: 'assistant', uuid: 'g2', parentUuid: 'g1', message: { id: 'msg_g2', role: 'assistant', content: [{ type: 'text', text: 'Started.' }], stop_reason: 'end_turn' } },
    ].map((item) => `${JSON.stringify(item)}\n`).join(''));
    const source: ListedSession = { sessionId: id, file, name: 'Made-up source', project: { path: folder, name: 'project', folderGone: false }, folder, worktree: null, origin: 'cli', device: null, created: null, lastActivity: null, length: 2, link: null };
    const listed = [source];
    const list = memoryList(listed);
    sessions = list;
    const { port } = await start();
    const client = openSocket(port, good(port));
    await client.next('snapshot');
    client.socket.send(JSON.stringify({ type: 'fork', source: id, start: { kind: 'end' }, tab: 'here' }));
    const made = (): string | undefined => fs.readdirSync(project).map((name) => name.slice(0, -'.jsonl'.length)).find((name) => name !== id);
    await expect.poll(made, { timeout: 10000 }).toBeDefined();
    await new Promise((resolve) => setTimeout(resolve, 150));
    const half = { ...source, sessionId: made() ?? '', name: 'The made-up start.' };
    listed.push(half);
    list.emit({ type: 'session-added', session: half });
    await new Promise((resolve) => setTimeout(resolve, 50));
    const session = { ...half, name: 'Made-up source (fork)' };
    listed.splice(1, 1, session);
    list.emit({ type: 'session-changed', session });
    await expect.poll(() => client.messages.some((message) => message.type === 'tabs' && message.tabs.tabs.some((tab) => tab.sessionId === session.sessionId))).toBe(true);
    const order = client.messages.flatMap((message) => (message.type === 'session-added' || message.type === 'session-changed' ? [message.session.name] : message.type === 'tabs' && message.tabs.tabs.some((tab) => tab.sessionId === session.sessionId) ? ['Tab'] : []));
    expect(order.slice(0, 3)).toEqual(['The made-up start.', 'Made-up source (fork)', 'Tab']);
  });

  test('Fork into a new worktree that fails to make its worktree leaves no Fork behind', async () => {
    const id = '5e55a0f1-0000-4000-8000-0000000000da';
    const repoFolder = path.join(tmp, 'empty-repo');
    fs.mkdirSync(repoFolder);
    execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: repoFolder, env: gitEnv(), windowsHide: true });
    const project = path.join(tmp, 'claude', 'projects', repoFolder.replace(/[^a-zA-Z0-9]/g, '-'));
    fs.mkdirSync(project, { recursive: true });
    const file = path.join(project, `${id}.jsonl`);
    const base = { isSidechain: false, entrypoint: 'cli', cwd: repoFolder, sessionId: id, timestamp: '2026-10-07T10:00:00.000Z' };
    fs.writeFileSync(file, [
      { ...base, type: 'user', uuid: 'h1', parentUuid: null, message: { role: 'user', content: 'The made-up start.' }, origin: { kind: 'human' } },
      { ...base, type: 'assistant', uuid: 'h2', parentUuid: 'h1', message: { id: 'msg_h2', role: 'assistant', content: [{ type: 'text', text: 'Started.' }], stop_reason: 'end_turn' } },
    ].map((item) => `${JSON.stringify(item)}\n`).join(''));
    sessions = memoryList([{ sessionId: id, file, name: 'Made-up work', project: { path: repoFolder, name: 'empty-repo', folderGone: false }, folder: repoFolder, worktree: null, origin: 'cli', device: null, created: null, lastActivity: null, length: 2, link: null }]);
    const { port } = await start();
    const client = openSocket(port, good(port));
    await client.next('snapshot');
    client.socket.send(JSON.stringify({ type: 'fork', source: id, start: { kind: 'end' }, tab: 'here', worktree: true }));
    const asks = (): unknown[] => client.messages.flatMap((message) => (message.type === 'ask' ? [message.ask] : []));
    await expect.poll(() => asks().at(-1)).toEqual({ kind: 'error', text: 'The Fork failed: The repo has no commit yet.' });
    expect(asks()[0]).toEqual({ kind: 'wait', text: 'Making the worktree for the Fork…' });
    expect(fs.readdirSync(project)).toEqual([`${id}.jsonl`]);
    expect(store?.db.prepare('SELECT count(*) AS n FROM fork_links').get()).toEqual({ n: 0 });
  });

  test('Fork into a new worktree warns first in a Unity Project, copies the uncommitted changes and new files, records the worktree and the Session folder, and the Engine of the Fork starts in the worktree', async () => {
    const id = '5e55a0f1-0000-4000-8000-0000000000d9';
    const repoFolder = path.join(tmp, 'fork-repo');
    fs.mkdirSync(repoFolder);
    const run = (...args: string[]): void => void execFileSync('git', args, { cwd: repoFolder, env: gitEnv(), windowsHide: true });
    run('init', '-q', '-b', 'main');
    run('config', 'user.email', 'made-up@example.invalid');
    run('config', 'user.name', 'Made Up');
    fs.writeFileSync(path.join(repoFolder, 'a.txt'), 'committed');
    run('add', '-A');
    run('commit', '-q', '-m', 'Add a.txt');
    fs.writeFileSync(path.join(repoFolder, 'a.txt'), 'changed, not committed');
    fs.mkdirSync(path.join(repoFolder, 'ProjectSettings'));
    fs.writeFileSync(path.join(repoFolder, 'ProjectSettings', 'ProjectVersion.txt'), 'm_EditorVersion: 6000.0.0f1');
    const project = path.join(tmp, 'claude', 'projects', repoFolder.replace(/[^a-zA-Z0-9]/g, '-'));
    fs.mkdirSync(project, { recursive: true });
    const file = path.join(project, `${id}.jsonl`);
    const base = { isSidechain: false, entrypoint: 'cli', cwd: repoFolder, sessionId: id, timestamp: '2026-10-07T10:00:00.000Z' };
    fs.writeFileSync(file, [
      { ...base, type: 'user', uuid: 'g1', parentUuid: null, message: { role: 'user', content: 'The made-up start.' }, origin: { kind: 'human' } },
      { ...base, type: 'assistant', uuid: 'g2', parentUuid: 'g1', message: { id: 'msg_g2', role: 'assistant', content: [{ type: 'text', text: 'Started.' }], stop_reason: 'end_turn' } },
    ].map((item) => `${JSON.stringify(item)}
`).join(''));
    sessions = memoryList([{ sessionId: id, file, name: 'Made-up work', project: { path: repoFolder, name: 'fork-repo', folderGone: false }, folder: repoFolder, worktree: null, origin: 'cli', device: null, created: null, lastActivity: null, length: 2, link: null }]);
    const { port } = await start();
    const client = openSocket(port, good(port));
    await client.next('snapshot');
    client.socket.send(JSON.stringify({ type: 'fork', source: id, start: { kind: 'end' }, tab: 'here', worktree: true }));
    const asked = (await client.next('ask')) as Extract<ServerMessage, { type: 'ask' }>;
    expect(asked.ask).toEqual({ kind: 'unity', project: repoFolder });
    expect(fs.existsSync(path.join(repoFolder, '.claude', 'worktrees'))).toBe(false);
    client.socket.send(JSON.stringify({ type: 'ask-answer', tab: asked.tab, yes: true }));
    await expect.poll(async () => (await snapshotOf(port)).tabs.tabs[0]?.sessionId ?? null, { timeout: 10000 }).not.toBeNull();
    const forkId = (await snapshotOf(port)).tabs.tabs[0]?.sessionId ?? '';
    const worktree = openLaunchStore(store?.db as never).get(forkId)?.cwd ?? '';
    expect(path.dirname(worktree)).toBe(path.join(repoFolder, '.claude', 'worktrees'));
    expect(path.basename(worktree)).toMatch(/^made-up-work-fork-[0-9a-f]{6}$/);
    expect(fs.readFileSync(path.join(worktree, 'a.txt'), 'utf8')).toBe('changed, not committed');
    expect(store?.db.prepare('SELECT session_id FROM worktrees WHERE path = ?').get(worktree)).toEqual({ session_id: forkId });
    expect(store?.db.prepare('SELECT folder FROM session_folders WHERE session_id = ?').get(forkId)).toEqual({ folder: worktree });

    spawnedCwds.length = 0;
    client.socket.send(JSON.stringify({ type: 'send-prompt', tab: (await snapshotOf(port)).tabs.active, draft: { parts: [{ kind: 'text', text: 'Go on.' }], cursor: 6 } }));
    await expect.poll(() => spawnedCwds.length, { timeout: 10000 }).toBe(1);
    expect(spawnedCwds[0]).toBe(worktree);
    await engineState(client, forkId, 'idle');
  });

  test('a Session that another program has open locks: the window gets the state, a Prompt starts no Engine and stays in the Draft, a process that the Session host owns does not count, and the banner Fork moves the Draft to a Fork at the latest message', async () => {
    const id = '5e55a0f1-0000-4000-8000-0000000000aa';
    const folder = path.join(tmp, 'project');
    const project = path.join(tmp, 'claude', 'projects', folder.replace(/[^a-zA-Z0-9]/g, '-'));
    fs.mkdirSync(project, { recursive: true });
    const file = path.join(project, `${id}.jsonl`);
    const base = { isSidechain: false, entrypoint: 'claude-desktop', cwd: folder, sessionId: id, timestamp: '2026-10-08T10:00:00.000Z' };
    fs.writeFileSync(file, [
      { ...base, type: 'user', uuid: 'h1', parentUuid: null, message: { role: 'user', content: 'The made-up start.' }, origin: { kind: 'human' } },
      { ...base, type: 'assistant', uuid: 'h2', parentUuid: 'h1', message: { id: 'msg_h2', role: 'assistant', content: [{ type: 'text', text: 'Started.' }], stop_reason: 'end_turn' } },
    ].map((item) => `${JSON.stringify(item)}
`).join(''));
    sessions = memoryList([{ sessionId: id, file, name: 'Made-up app work', project: { path: folder, name: 'project', folderGone: false }, folder, worktree: null, origin: 'app', device: null, created: null, lastActivity: null, length: 2, link: null }]);
    const { port } = await start();
    const client = openSocket(port, good(port));
    await client.next('snapshot');
    const app = { pid: 777, procStart: '1', sessionId: id, kind: 'interactive', entrypoint: 'claude-desktop', status: 'busy' as const, waitingFor: null, statusUpdatedAt: null };
    registry.change([app, { ...app, pid: 4242, sessionId: 'owned-session', entrypoint: 'sdk-ts' }]);
    expect(await client.next('elsewhere')).toEqual({ type: 'elsewhere', sessionId: id, info: { program: 'app', status: 'busy', waitingFor: null } });
    expect((await snapshotOf(port)).elsewhere).toEqual({ [id]: { program: 'app', status: 'busy', waitingFor: null } });

    client.socket.send(JSON.stringify({ type: 'open-session', sessionId: id }));
    await expect.poll(async () => (await snapshotOf(port)).tabs.tabs[0]?.sessionId).toBe(id);
    const tab = (await snapshotOf(port)).tabs.active;
    const draft = { parts: [{ kind: 'text', text: 'Half a thought' }], cursor: 14 };
    client.socket.send(JSON.stringify({ type: 'send-prompt', tab, draft }));
    await expect.poll(async () => draftOf(port, id)).toEqual(draft);
    expect((await snapshotOf(port)).engines[id]).toBeUndefined();

    client.socket.send(JSON.stringify({ type: 'fork', source: id, start: { kind: 'latest' }, tab: 'here' }));
    await expect.poll(async () => (await snapshotOf(port)).tabs.tabs[0]?.sessionId, { timeout: 10000 }).not.toBe(id);
    const forkId = (await snapshotOf(port)).tabs.tabs[0]?.sessionId ?? '';
    expect([await draftOf(port, forkId), await draftOf(port, id)]).toEqual([draft, { parts: [], cursor: 0 }]);

    registry.change([]);
    await expect.poll(() => client.messages.some((m) => m.type === 'elsewhere' && m.sessionId === id && m.info === null)).toBe(true);
  });

  test('Open here anyway is off while the other program runs a turn; for an idle process it records the process, unlocks the Session, and starts a Harness Engine with resume', async () => {
    const id = '5e55a0f1-0000-4000-8000-0000000000ab';
    const folder = path.join(tmp, 'project');
    const project = path.join(tmp, 'claude', 'projects', folder.replace(/[^a-zA-Z0-9]/g, '-'));
    fs.mkdirSync(project, { recursive: true });
    const file = path.join(project, `${id}.jsonl`);
    const base = { isSidechain: false, entrypoint: 'cli', cwd: folder, sessionId: id, timestamp: '2026-10-08T10:00:00.000Z' };
    fs.writeFileSync(file, `${JSON.stringify({ ...base, type: 'user', uuid: 'k1', parentUuid: null, message: { role: 'user', content: 'The made-up start.' }, origin: { kind: 'human' } })}\n`);
    sessions = memoryList([{ sessionId: id, file, name: 'Made-up CLI work', project: { path: folder, name: 'project', folderGone: false }, folder, worktree: null, origin: 'cli', device: null, created: null, lastActivity: null, length: 1, link: null }]);
    const cli = { pid: 778, procStart: '9', sessionId: id, kind: 'interactive', entrypoint: 'cli', status: 'busy' as const, waitingFor: null, statusUpdatedAt: null };
    registry.change([cli]);
    const { port } = await start();
    const client = openSocket(port, good(port));
    await client.next('snapshot');

    client.socket.send(JSON.stringify({ type: 'open-anyway', sessionId: id }));
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect((await snapshotOf(port)).elsewhere[id]).toEqual({ program: 'cli', status: 'busy', waitingFor: null });
    expect((await snapshotOf(port)).engines[id]).toBeUndefined();

    registry.change([{ ...cli, status: 'idle' }]);
    client.socket.send(JSON.stringify({ type: 'open-anyway', sessionId: id }));
    await expect.poll(() => client.messages.some((m) => m.type === 'elsewhere' && m.sessionId === id && m.info === null)).toBe(true);
    expect(store?.db.prepare('SELECT pid, proc_start FROM accepted_processes WHERE session_id = ?').all(id)).toEqual([{ pid: 778, proc_start: '9' }]);
    await expect.poll(async () => (await snapshotOf(port)).engines[id]).toBeDefined();
    expect((await snapshotOf(port)).elsewhere[id]).toBeUndefined();
  });

  test('when another process opens a Session that a Harness Engine runs a turn in, the queued Prompts go back into the Draft, the Engine stops at the end of the turn, and only then the window gets the lock', async () => {
    const run = path.join(tmp, 'claude', 'fake-engine-run.jsonl');
    const records = fs.readFileSync(run, 'utf8').split('\n').filter((line) => line.trim() !== '').map((line) => JSON.parse(line) as { dir: string; line: Record<string, unknown> });
    const at = records.findIndex((record) => record.dir === 'out' && record.line.type === 'stream_event');
    const wait = [
      { dir: 'out', line: { type: 'control_request', request_id: 'perm-1', request: { subtype: 'can_use_tool', tool_name: 'Bash', input: { command: 'git push' }, tool_use_id: 'toolu_push' } } },
      { dir: 'in', line: { type: 'control_response' } },
    ];
    fs.writeFileSync(run, [...records.slice(0, at), ...wait, ...records.slice(at)].map((record) => JSON.stringify(record)).join('\n') + '\n');
    const taken: string[] = [];
    queues = { takeBack: (sessionId: string) => (taken.push(sessionId), [{ kind: 'text' as const, text: 'Queued follow-up' }]), all: () => ({}), ended: () => {}, subscribe: () => () => {} } as unknown as Queues;
    const { port } = await start();
    const client = openSocket(port, good(port));
    const tab = ((await client.next('snapshot')) as Snapshot).tabs.active;
    client.socket.send(JSON.stringify({ type: 'send-prompt', tab, draft: { parts: [{ kind: 'text', text: 'Push it.' }], cursor: 0 } }));
    const id = ((await client.next('tabs')) as Extract<ServerMessage, { type: 'tabs' }>).tabs.tabs[0]?.sessionId ?? '';
    await expect.poll(async () => (await snapshotOf(port)).engines[id]?.waits.length).toBe(1);

    registry.change([{ pid: 779, procStart: '5', sessionId: id, kind: 'interactive', entrypoint: 'cli', status: 'idle', waitingFor: null, statusUpdatedAt: null }]);
    await expect.poll(async () => draftOf(port, id)).toEqual({ parts: [{ kind: 'text', text: 'Queued follow-up' }], cursor: 16 });
    expect(taken).toEqual([id]);
    expect((await snapshotOf(port)).engines[id]).toBeDefined();
    expect((await snapshotOf(port)).elsewhere[id]).toBeUndefined();
    expect(client.messages.filter((m) => m.type === 'elsewhere')).toEqual([{ type: 'elsewhere', sessionId: id, info: null }]);

    client.socket.send(JSON.stringify({ type: 'answer', sessionId: id, id: 'toolu_push', answer: 'once' }));
    await expect.poll(async () => (await snapshotOf(port)).engines[id], { timeout: 15000 }).toBeUndefined();
    await expect.poll(() => client.messages.findLast((m) => m.type === 'elsewhere')).toEqual({ type: 'elsewhere', sessionId: id, info: { program: 'cli', status: 'idle', waitingFor: null } });
    expect((await snapshotOf(port)).elsewhere[id]).toEqual({ program: 'cli', status: 'idle', waitingFor: null });
  });

  test('when another process opens a Session whose Harness Engine is idle, the Engine stops at once', async () => {
    const { port } = await start();
    const client = openSocket(port, good(port));
    const tab = ((await client.next('snapshot')) as Snapshot).tabs.active;
    client.socket.send(JSON.stringify({ type: 'send-prompt', tab, draft: { parts: [{ kind: 'text', text: 'Hello' }], cursor: 0 } }));
    const id = ((await client.next('tabs')) as Extract<ServerMessage, { type: 'tabs' }>).tabs.tabs[0]?.sessionId ?? '';
    await engineState(client, id, 'idle');
    registry.change([{ pid: 780, procStart: '5', sessionId: id, kind: 'interactive', entrypoint: 'claude-desktop', status: 'idle', waitingFor: null, statusUpdatedAt: null }]);
    await expect.poll(async () => (await snapshotOf(port)).engines[id]).toBeUndefined();
    expect((await snapshotOf(port)).elsewhere[id]).toEqual({ program: 'app', status: 'idle', waitingFor: null });
  });

  test('the first Prompt of a new Session asks its Engine for the AI title; session-rename appends the name through renameSession while the Engine runs, and the rename is off with the reason of the guard while another program has the Session open', async () => {
    const listed: ListedSession[] = [];
    sessions = memoryList(listed);
    const { port } = await start();
    const client = openSocket(port, good(port));
    const tab = ((await client.next('snapshot')) as Snapshot).tabs.active;
    client.socket.send(JSON.stringify({ type: 'send-prompt', tab, draft: { parts: [{ kind: 'text', text: 'Hello' }], cursor: 0 } }));
    const id = ((await client.next('tabs')) as Extract<ServerMessage, { type: 'tabs' }>).tabs.tabs[0]?.sessionId ?? '';
    await engineState(client, id, 'idle');
    const input = (): Array<{ type?: string; request?: { subtype?: string; description?: string; persist?: boolean } }> =>
      fs.readFileSync(path.join(tmp, 'claude', 'fake-engine-input.jsonl'), 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line) as { type?: string });
    await expect.poll(() => input().find((line) => line.request?.subtype === 'generate_session_title')?.request).toEqual({ subtype: 'generate_session_title', description: 'Hello', persist: true });

    const project = fs.readdirSync(path.join(tmp, 'claude', 'projects'))[0] ?? '';
    const file = path.join(tmp, 'claude', 'projects', project, `${id}.jsonl`);
    listed.push({ sessionId: id, file, name: 'Hello', project: { path: path.join(tmp, 'project'), name: 'project', folderGone: false }, folder: path.join(tmp, 'project'), worktree: null, origin: 'harness', device: null, created: null, lastActivity: null, length: 2, link: null });
    client.socket.send(JSON.stringify({ type: 'session-rename', sessionId: id, name: 'Made-up new name' }));
    expect(await client.next('session-rename-result')).toEqual({ type: 'session-rename-result', sessionId: id, error: null });
    const titles = (): unknown[] => fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).flatMap((line) => {
      const item = JSON.parse(line) as { type?: string; customTitle?: string };
      return item.type === 'custom-title' ? [item.customTitle] : [];
    });
    expect(titles()).toEqual(['Made-up new name']);

    registry.change([{ pid: 781, procStart: '5', sessionId: id, kind: 'interactive', entrypoint: 'claude-desktop', status: 'idle', waitingFor: null, statusUpdatedAt: null }]);
    client.socket.send(JSON.stringify({ type: 'session-rename', sessionId: id, name: 'Another name' }));
    await expect.poll(() => client.messages.findLast((m) => m.type === 'session-rename-result')).toEqual({ type: 'session-rename-result', sessionId: id, error: 'The Claude app has this Session open' });
    expect(titles()).toEqual(['Made-up new name']);
  });

  test('a first Prompt that starts with a slash command asks for the AI title from the text after the command, because the Engine makes no title from a command', async () => {
    const { port } = await start();
    const client = openSocket(port, good(port));
    const tab = ((await client.next('snapshot')) as Snapshot).tabs.active;
    client.socket.send(JSON.stringify({ type: 'send-prompt', tab, draft: { parts: [{ kind: 'text', text: '/mattpocock-skills:grill-with-docs\nMake the lighthouse beam brighter.' }], cursor: 0 } }));
    const id = ((await client.next('tabs')) as Extract<ServerMessage, { type: 'tabs' }>).tabs.tabs[0]?.sessionId ?? '';
    await engineState(client, id, 'idle');
    const input = (): Array<{ type?: string; request?: { subtype?: string; description?: string; persist?: boolean } }> =>
      fs.readFileSync(path.join(tmp, 'claude', 'fake-engine-input.jsonl'), 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line) as { type?: string });
    await expect.poll(() => input().find((line) => line.request?.subtype === 'generate_session_title')?.request).toEqual({ subtype: 'generate_session_title', description: 'Make the lighthouse beam brighter.', persist: true });
  });

  test('a first Prompt that is only a slash command asks for no AI title', async () => {
    const { port } = await start();
    const client = openSocket(port, good(port));
    const tab = ((await client.next('snapshot')) as Snapshot).tabs.active;
    client.socket.send(JSON.stringify({ type: 'send-prompt', tab, draft: { parts: [{ kind: 'text', text: '/grill-with-docs' }], cursor: 0 } }));
    const id = ((await client.next('tabs')) as Extract<ServerMessage, { type: 'tabs' }>).tabs.tabs[0]?.sessionId ?? '';
    await engineState(client, id, 'idle');
    const input = (): Array<{ type?: string; request?: { subtype?: string } }> => fs.readFileSync(path.join(tmp, 'claude', 'fake-engine-input.jsonl'), 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line) as { type?: string });
    await expect.poll(() => input().some((line) => line.request?.subtype === 'initialize')).toBe(true);
    expect(input().some((line) => line.request?.subtype === 'generate_session_title')).toBe(false);
  });

  test('a Quit stops an idle Engine at once, waits for a busy turn and shows it, keeps a new Prompt in the Queue, and quits at the end of the turn; Restart now cuts at once', async () => {
    const run = path.join(tmp, 'claude', 'fake-engine-run.jsonl');
    const hello = fs.readFileSync(run, 'utf8');
    const { port } = await start();
    const client = openSocket(port, good(port));
    const first = ((await client.next('snapshot')) as Snapshot).tabs.active;
    client.socket.send(JSON.stringify({ type: 'send-prompt', tab: first, draft: { parts: [{ kind: 'text', text: 'Hello' }], cursor: 0 } }));
    const idle = ((await client.next('tabs')) as Extract<ServerMessage, { type: 'tabs' }>).tabs.tabs[0]?.sessionId ?? '';
    await engineState(client, idle, 'idle');

    const records = hello.split('\n').filter((line) => line.trim() !== '').map((line) => JSON.parse(line) as { dir: string; line: Record<string, unknown> });
    const at = records.findIndex((record) => record.dir === 'out' && record.line.type === 'stream_event');
    fs.writeFileSync(run, [...records.slice(0, at), { dir: 'pause', line: {}, ms: 2500 }, ...records.slice(at)].map((record) => JSON.stringify(record)).join('\n') + '\n');
    client.socket.send(JSON.stringify({ type: 'tab-new' }));
    await expect.poll(async () => (await snapshotOf(port)).tabs.tabs.length).toBe(2);
    const second = (await snapshotOf(port)).tabs.active;
    client.socket.send(JSON.stringify({ type: 'send-prompt', tab: second, draft: { parts: [{ kind: 'text', text: 'Run long.' }], cursor: 0 } }));
    await expect.poll(async () => (await snapshotOf(port)).tabs.tabs.find((tab) => tab.id === second)?.sessionId ?? null).not.toBeNull();
    const busy = (await snapshotOf(port)).tabs.tabs.find((tab) => tab.id === second)?.sessionId ?? '';
    await engineState(client, busy, 'running');

    shutdown?.start('quit', false);
    await expect.poll(async () => (await snapshotOf(port)).engines[idle]).toBeUndefined();
    expect(client.messages.findLast((m) => m.type === 'shutdown')).toEqual({ type: 'shutdown', state: { kind: 'quit', busy: [{ sessionId: busy, hold: 'turn' }] } });
    expect((await snapshotOf(port)).shutdown).toEqual({ kind: 'quit', busy: [{ sessionId: busy, hold: 'turn' }] });
    client.socket.send(JSON.stringify({ type: 'send-prompt', tab: second, draft: { parts: [{ kind: 'text', text: 'After the restart.' }], cursor: 0 } }));
    await expect.poll(async () => (await snapshotOf(port)).queues[busy]?.map((row) => row.text)).toEqual(['After the restart.']);
    expect(toHost).toEqual([]);
    await expect.poll(() => toHost, { timeout: 15000 }).toEqual([{ __host: 'quit', cut: [] }]);
    expect((await snapshotOf(port)).engines[busy]).toBeUndefined();
    expect((await snapshotOf(port)).queues[busy]?.map((row) => row.text)).toEqual(['After the restart.']);

    shutdown?.cancel();
    toHost.length = 0;
    client.socket.send(JSON.stringify({ type: 'send-prompt', tab: first, draft: { parts: [{ kind: 'text', text: 'Again' }], cursor: 0 } }));
    await engineState(client, idle, 'running');
    shutdown?.start('restart', false);
    client.socket.send(JSON.stringify({ type: 'shutdown-now' }));
    await expect.poll(() => toHost).toEqual([{ __host: 'full-restart', cut: expect.any(Array) }]);
  });

  test('each new Tab starts its own Session at its first Prompt', async () => {
    const { port } = await start();
    const client = openSocket(port, good(port));
    const first = ((await client.next('snapshot')) as Snapshot).tabs.active;
    client.socket.send(JSON.stringify({ type: 'send-prompt', tab: first, draft: { parts: [{ kind: 'text', text: 'Hello' }], cursor: 0 } }));
    client.socket.send(JSON.stringify({ type: 'tab-new' }));
    await expect.poll(async () => (await snapshotOf(port)).tabs.tabs.length).toBe(2);
    const state = (await snapshotOf(port)).tabs;
    client.socket.send(JSON.stringify({ type: 'send-prompt', tab: state.active, draft: { parts: [{ kind: 'text', text: 'Hello' }], cursor: 0 } }));
    await expect.poll(async () => (await snapshotOf(port)).tabs.tabs.filter((tab) => tab.sessionId !== null).length).toBe(2);
    const [a, b] = (await snapshotOf(port)).tabs.tabs.map((tab) => tab.sessionId ?? '');
    expect(a).not.toBe(b);
    await engineState(client, a ?? '', 'idle');
    await engineState(client, b ?? '', 'idle');
  });

  test('the Tab messages open, switch, move, close, and reopen Tabs, and open-session keeps the rule of one Session, one Tab', async () => {
    const { port } = await start();
    const client = openSocket(port, good(port));
    await client.next('snapshot');
    const tabsNow = async () => (await snapshotOf(port)).tabs;
    client.socket.send(JSON.stringify({ type: 'open-session', sessionId: 'session-a' }));
    client.socket.send(JSON.stringify({ type: 'open-session', sessionId: 'session-b', newTab: true }));
    await expect.poll(async () => (await tabsNow()).tabs.map((tab) => tab.sessionId)).toEqual(['session-a', 'session-b']);
    const [a, b] = (await tabsNow()).tabs.map((tab) => tab.id);
    client.socket.send(JSON.stringify({ type: 'open-session', sessionId: 'session-a', newTab: true }));
    await expect.poll(async () => (await tabsNow()).active).toBe(a);
    client.socket.send(JSON.stringify({ type: 'tab-activate', tab: b }));
    client.socket.send(JSON.stringify({ type: 'tab-move', tab: b, index: 0 }));
    await expect.poll(async () => (await tabsNow()).tabs.map((tab) => tab.id)).toEqual([b, a]);
    client.socket.send(JSON.stringify({ type: 'tab-close', tab: b }));
    await expect.poll(async () => (await tabsNow()).closed.map((tab) => tab.id)).toEqual([b]);
    client.socket.send(JSON.stringify({ type: 'tab-reopen', tab: b }));
    client.socket.send(JSON.stringify({ type: 'tab-new' }));
    await expect.poll(async () => (await tabsNow()).tabs.map((tab) => tab.sessionId)).toEqual(['session-b', 'session-a', null]);
  });

  test('tab-activate answers with tab-activated after the new Tab state, also when the Tab is active already, so the window knows that the engine server has the switch', async () => {
    const { port } = await start();
    const client = openSocket(port, good(port));
    await client.next('snapshot');
    client.socket.send(JSON.stringify({ type: 'tab-new' }));
    await client.next('tabs');
    const tabsOf = (message: ServerMessage): string => (message.type === 'tabs' ? `tabs ${message.tabs.tabs.findIndex((tab) => tab.id === message.tabs.active)}` : message.type);
    const after = client.messages.length;
    const first = (await snapshotOf(port)).tabs.tabs[0]?.id ?? '';
    client.socket.send(JSON.stringify({ type: 'tab-activate', tab: first }));
    client.socket.send(JSON.stringify({ type: 'tab-activate', tab: first }));
    await expect.poll(() => client.messages.slice(after).filter((message) => message.type === 'tabs' || message.type === 'tab-activated').map(tabsOf)).toEqual(['tabs 0', 'tab-activated', 'tab-activated']);
  });

  test('tab-lock locks a Tab, and then open-session, tab-page, /clear, and history leave the locked Tab as it is', async () => {
    const { port } = await start();
    const client = openSocket(port, good(port));
    await client.next('snapshot');
    const tabsNow = async () => (await snapshotOf(port)).tabs;
    client.socket.send(JSON.stringify({ type: 'open-session', sessionId: 'session-a' }));
    await expect.poll(async () => (await tabsNow()).tabs.map((tab) => tab.sessionId)).toEqual(['session-a']);
    const locked = (await tabsNow()).active;
    client.socket.send(JSON.stringify({ type: 'tab-lock', tab: locked, locked: true }));
    client.socket.send(JSON.stringify({ type: 'open-session', sessionId: 'session-b' }));
    client.socket.send(JSON.stringify({ type: 'tab-activate', tab: locked }));
    client.socket.send(JSON.stringify({ type: 'tab-page', page: { id: 'stats.main' } }));
    client.socket.send(JSON.stringify({ type: 'tab-activate', tab: locked }));
    client.socket.send(JSON.stringify({ type: 'tab-new-session' }));
    client.socket.send(JSON.stringify({ type: 'tab-activate', tab: locked }));
    client.socket.send(JSON.stringify({ type: 'history', to: 'back' }));
    await expect.poll(async () => (await tabsNow()).tabs.map((tab) => [tab.sessionId, tab.page?.id ?? null, tab.locked])).toEqual([
      ['session-a', null, true],
      ['session-b', null, false],
      [null, 'stats.main', false],
      [null, 'new-session', false],
    ]);
  });

  test('a shortcut of a deleted window preset says so in a Tab that shows notices, also when the active Tab of the main window is a page', async () => {
    const { port } = await start();
    const client = openSocket(port, good(port));
    await client.next('snapshot');
    const tabsNow = async () => (await snapshotOf(port)).tabs;
    client.socket.send(JSON.stringify({ type: 'tab-page', page: { id: 'stats.main' } }));
    await expect.poll(async () => (await tabsNow()).tabs.map((tab) => tab.page?.id ?? null)).toEqual(['stats.main']);
    client.socket.send(JSON.stringify({ type: 'window-preset', preset: 'gone' }));
    const notice = (await client.next('notice')) as Extract<ServerMessage, { type: 'notice' }>;
    const tabs = await tabsNow();
    const active = tabs.tabs.find((tab) => tab.id === tabs.active);
    expect(active?.page?.id).toBe('new-session');
    expect(notice.sessionId).toBe(`tab:${tabs.active}`);
  });

  test('Run in Terminal mode turns the Tab into a Terminal Tab with a shell in the picked folder, keeps the command line as a recent command, and a close of the Tab or an exit of the shell ends it', async () => {
    const terminalStore = openSideStore(path.join(tmp, 'terminal-data'), migrations);
    const spawned: TerminalRequest[] = [];
    const ends = new Map<string, ChannelEvents>();
    const stopped: string[] = [];
    const channel = (terminal: string) => ({ input: () => {}, resize: () => {}, stop: () => void stopped.push(terminal), sleep: () => {}, owner: () => {}, pause: () => {}, resume: () => {} });
    const link: TerminalLink = {
      spawn: (request, events) => {
        spawned.push(request);
        ends.set(request.terminal, events);
        return channel(request.terminal);
      },
      attach: (terminal) => channel(terminal),
      list: async () => [],
    };
    try {
      extra = { terminals: await createTerminals({ db: terminalStore.db, link, folderOf: () => tmp, programFiles: 'C:\\Program Files' }), recentCommands: openRecentCommands(terminalStore.db) };
      const { port } = await start();
      const client = openSocket(port, good(port));
      await client.next('snapshot');
      const tabsNow = async () => (await snapshotOf(port)).tabs;
      const folder = path.join(tmp, 'project');
      fs.mkdirSync(folder, { recursive: true });
      client.socket.send(JSON.stringify({ type: 'tab-new-session', folder, mode: 'terminal' }));
      await expect.poll(async () => newSessionStateOf((await tabsNow()).tabs[0]?.page?.state).mode).toBe('terminal');
      const tab = (await tabsNow()).active;
      client.socket.send(JSON.stringify({ type: 'terminal-run', tab, command: ' echo made-up ' }));
      await expect.poll(async () => (await tabsNow()).tabs[0]?.page?.id).toBe('terminal');
      const page = terminalPageOf((await tabsNow()).tabs[0]?.page);
      expect(page).toMatchObject({ folder, project: folder, command: 'echo made-up', shell: 'powershell' });
      expect(spawned.map((request) => [request.session, request.cwd])).toEqual([[page?.owner, folder]]);
      const recent = await client.next('recent-commands');
      expect(recent).toEqual({ type: 'recent-commands', folder, commands: ['echo made-up'] });

      client.socket.send(JSON.stringify({ type: 'tab-close', tab }));
      await expect.poll(() => stopped).toEqual([spawned[0]?.terminal]);

      client.socket.send(JSON.stringify({ type: 'tab-new-session', folder, mode: 'terminal', newTab: true }));
      await expect.poll(async () => (await tabsNow()).tabs.length).toBe(2);
      const second = (await tabsNow()).active;
      client.socket.send(JSON.stringify({ type: 'terminal-run', tab: second, command: '' }));
      await expect.poll(() => spawned.length).toBe(2);
      ends.get(spawned[1]?.terminal ?? '')?.exit(0);
      await expect.poll(async () => (await tabsNow()).tabs.some((item) => item.id === second)).toBe(false);
    } finally {
      await stop();
      terminalStore.close();
    }
  });

  test('a closed New Session Tab keeps its Draft for Reopen closed Tab, and its text also goes to the unsent drafts of its folder; a Session Tab adds none', async () => {
    const unsent: unknown[] = [];
    extra = { history: { entries: async () => [], search: async () => [], unsent: (project, sessionId, parts) => void (parts.length > 0 && unsent.push({ project, sessionId, parts })), drop: () => {}, release: () => {} } };
    const { port } = await start();
    const client = openSocket(port, good(port));
    await client.next('snapshot');
    const tabsNow = async () => (await snapshotOf(port)).tabs;
    const folder = path.join(tmp, 'project');
    client.socket.send(JSON.stringify({ type: 'tab-new-session', folder, newTab: true }));
    client.socket.send(JSON.stringify({ type: 'tab-new-session', folder, newTab: true }));
    client.socket.send(JSON.stringify({ type: 'open-session', sessionId: 'session-a', newTab: true }));
    await expect.poll(async () => (await tabsNow()).tabs.length).toBe(4);
    const [, typed, empty, session] = (await tabsNow()).tabs.map((tab) => tab.id);
    const half = { parts: [{ kind: 'text', text: 'Half a thought' }], cursor: 4 };
    client.socket.send(JSON.stringify({ type: 'save-draft', owner: `tab:${typed}`, draft: half }));
    client.socket.send(JSON.stringify({ type: 'save-draft', owner: 'session-a', draft: { parts: [{ kind: 'text', text: 'Of the Session' }], cursor: 0 } }));
    for (const tab of [typed, empty, session]) client.socket.send(JSON.stringify({ type: 'tab-close', tab }));
    await expect.poll(async () => (await tabsNow()).closed.length).toBe(3);

    expect(unsent).toEqual([{ project: folder, sessionId: null, parts: half.parts }]);
    client.socket.send(JSON.stringify({ type: 'tab-reopen', tab: typed }));
    await expect.poll(async () => (await tabsNow()).active).toBe(typed);
    expect(await draftOf(port, `tab:${typed}`)).toEqual(half);

    const [first] = (await tabsNow()).tabs.map((tab) => tab.id);
    client.socket.send(JSON.stringify({ type: 'tab-close-others', tab: first }));
    await expect.poll(async () => (await tabsNow()).tabs.length).toBe(1);
    expect(unsent).toEqual([
      { project: folder, sessionId: null, parts: half.parts },
      { project: folder, sessionId: null, parts: half.parts },
    ]);
  });

  test('a window that was away sends its old Draft with its age: a newer text of another window stays, the old text goes to the unsent drafts, and only the late window gets the note', async () => {
    const unsent: unknown[] = [];
    const folder = path.join(tmp, 'project');
    sessions = memoryList([{ sessionId: 'session-a', file: path.join(tmp, 'claude', 'session-a.jsonl'), name: 'Made up', project: { path: folder, name: 'project', folderGone: false }, folder, worktree: null, origin: 'harness', device: null, created: null, lastActivity: null, length: 1, link: null }]);
    extra = { history: { entries: async () => [], search: async () => [], unsent: (project, sessionId, parts) => void unsent.push({ project, sessionId, parts }), drop: () => {}, release: () => {} } };
    const { port } = await start();
    const [phone, desk] = [openSocket(port, good(port)), openSocket(port, good(port))];
    await Promise.all([phone.next('snapshot'), desk.next('snapshot')]);
    const text = (value: string) => ({ parts: [{ kind: 'text' as const, text: value }], cursor: 0 });
    desk.socket.send(JSON.stringify({ type: 'save-draft', owner: 'session-a', draft: text('Typed on the PC'), mark: 'draft:1' }));
    expect(await desk.next('got')).toEqual({ type: 'got', held: 'draft:1' });

    phone.socket.send(JSON.stringify({ type: 'save-draft', owner: 'session-a', draft: text('Typed on the phone before'), mark: 'draft:7', age: 60_000 }));
    expect(await phone.next('notice')).toMatchObject({ sessionId: 'session-a' });
    phone.socket.send(JSON.stringify({ type: 'save-draft', owner: 'session-a', draft: { parts: [], cursor: 0 }, mark: 'draft:8', age: 50_000 }));
    await expect.poll(() => phone.messages.filter((message) => message.type === 'got')).toEqual(['draft:7', 'draft:8'].map((held) => ({ type: 'got', held })));

    expect(await draftOf(port, 'session-a')).toEqual(text('Typed on the PC'));
    expect(unsent).toEqual([{ project: folder, sessionId: 'session-a', parts: text('Typed on the phone before').parts }]);
    expect([phone, desk].map(({ messages }) => messages.filter((message) => message.type === 'notice').length)).toEqual([1, 0]);
  });

  test('the other windows get the text of a Session box when you stop typing, and an empty box at once, so no window keeps the text of a Prompt that you sent; the window that typed it gets nothing back', async () => {
    const { port } = await start();
    const [phone, desk] = [openSocket(port, good(port)), openSocket(port, good(port))];
    await Promise.all([phone.next('snapshot'), desk.next('snapshot')]);
    const text = (value: string) => ({ parts: [{ kind: 'text' as const, text: value }], cursor: 0 });
    const save = (owner: string, draft: object): void => phone.socket.send(JSON.stringify({ type: 'save-draft', owner, draft }));
    const got = ({ messages }: typeof desk): unknown[] => messages.flatMap((message) => (message.type === 'draft' ? [[message.owner, message.draft, message.typed]] : []));

    save('tab:form-1', text('The text of a form'));
    save('session-a', text('Fix the'));
    save('session-a', text('Fix the build'));
    await expect.poll(() => got(desk), { timeout: 5000 }).toEqual([['session-a', text('Fix the build'), true]]);

    save('session-a', text('Fix the build now'));
    save('session-a', { parts: [], cursor: 0 });
    await expect.poll(() => got(desk).slice(1)).toEqual([['session-a', { parts: [], cursor: 0 }, true]]);
    expect(got(phone)).toEqual([]);
  });

  test('an old Draft of an incognito form that lost against a newer text is dropped, because the unsent drafts are on the disk', async () => {
    const unsent: unknown[] = [];
    extra = {
      history: { entries: async () => [], search: async () => [], unsent: (...row) => void unsent.push(row), drop: () => {}, release: () => {} },
      incognito: { refused: () => null, setForm: () => false, isForm: (tab) => tab === 'form-1', holdsTab: () => false, isHome: () => false, begin: () => '', undo: () => {}, isSession: () => false, running: () => false, end: async () => {}, list: () => [] },
    };
    const { port } = await start();
    const client = openSocket(port, good(port));
    await client.next('snapshot');
    const text = (value: string) => ({ parts: [{ kind: 'text' as const, text: value }], cursor: 0 });
    for (const [owner, mark] of [['tab:form-1', 'draft:1'], ['tab:form-2', 'draft:3']] as const) {
      client.socket.send(JSON.stringify({ type: 'save-draft', owner, draft: text('Fix the build now') }));
      client.socket.send(JSON.stringify({ type: 'save-draft', owner, draft: text('Fix the'), mark, age: 60_000 }));
    }
    await expect.poll(() => client.messages.filter((message) => message.type === 'got').length).toBe(2);
    await expect.poll(() => unsent.length).toBe(1);
    expect(client.messages.flatMap((message) => (message.type === 'notice' ? [message.sessionId] : []))).toEqual(['tab:form-2']);
    expect(await draftOf(port, 'tab:form-1')).toEqual(text('Fix the build now'));
  });

  test('a Tab that leaves its New Session page for another page or a Session sends the Draft of that page to the unsent drafts of its folder at once, and again when it closes', async () => {
    const unsent: unknown[] = [];
    extra = { history: { entries: async () => [], search: async () => [], unsent: (project, sessionId, parts) => void (parts.length > 0 && unsent.push({ project, sessionId, parts })), drop: () => {}, release: () => {} } };
    const { port } = await start();
    const client = openSocket(port, good(port));
    await client.next('snapshot');
    const tabsNow = async () => (await snapshotOf(port)).tabs;
    const folder = path.join(tmp, 'project');
    const list = { parts: [{ kind: 'text', text: '1. Fix the build' }], cursor: 0 };
    const idea = { parts: [{ kind: 'text', text: 'An idea' }], cursor: 0 };
    client.socket.send(JSON.stringify({ type: 'tab-new-session', folder, newTab: true }));
    await expect.poll(async () => (await tabsNow()).tabs.length).toBe(2);
    const toPage = (await tabsNow()).active;
    client.socket.send(JSON.stringify({ type: 'save-draft', owner: `tab:${toPage}`, draft: list }));
    client.socket.send(JSON.stringify({ type: 'tab-page', page: { id: 'settings' } }));
    client.socket.send(JSON.stringify({ type: 'tab-new-session', folder, newTab: true }));
    await expect.poll(async () => (await tabsNow()).tabs.length).toBe(3);
    const toSession = (await tabsNow()).active;
    client.socket.send(JSON.stringify({ type: 'save-draft', owner: `tab:${toSession}`, draft: idea }));
    client.socket.send(JSON.stringify({ type: 'open-session', sessionId: 'session-a' }));
    await expect.poll(async () => (await tabsNow()).tabs.map((tab) => [tab.page?.id ?? null, tab.sessionId]).slice(1)).toEqual([['settings', null], [null, 'session-a']]);
    const left = [
      { project: folder, sessionId: null, parts: list.parts },
      { project: folder, sessionId: null, parts: idea.parts },
    ];
    expect(unsent).toEqual(left);
    for (const tab of [toPage, toSession]) client.socket.send(JSON.stringify({ type: 'tab-close', tab }));
    await expect.poll(async () => (await tabsNow()).closed.length).toBe(2);

    expect(unsent).toEqual([...left, ...left]);
  });

  test('a New Session Draft left for the Search page is at once in Up of a new Tab on another folder, and Back in its Tab shows the form with the Draft again', async () => {
    extra = { history: realHistory() };
    const { port } = await start();
    const client = openSocket(port, good(port));
    await client.next('snapshot');
    const tabsNow = async () => (await snapshotOf(port)).tabs;
    const folder = path.join(tmp, 'project');
    const other = path.join(tmp, 'other-project');
    fs.mkdirSync(other, { recursive: true });
    const draft = { parts: [{ kind: 'text', text: 'Fix the build in the demo\n/weekly @40/@50' }], cursor: 12 };
    client.socket.send(JSON.stringify({ type: 'tab-new-session', folder, newTab: true }));
    await expect.poll(async () => (await tabsNow()).tabs.length).toBe(2);
    const typed = (await tabsNow()).active;
    client.socket.send(JSON.stringify({ type: 'save-draft', owner: `tab:${typed}`, draft }));
    client.socket.send(JSON.stringify({ type: 'tab-page', page: { id: 'search.main' } }));
    client.socket.send(JSON.stringify({ type: 'tab-new-session', folder: other, newTab: true }));
    await expect.poll(async () => (await tabsNow()).tabs.length).toBe(3);

    client.socket.send(JSON.stringify({ type: 'prompt-history', sessionId: null, project: other }));
    const up = (await client.next('prompt-history')) as Extract<ServerMessage, { type: 'prompt-history' }>;
    expect(up.entries.map((entry) => [entry.parts, entry.unsent])).toEqual([[draft.parts, true]]);

    client.socket.send(JSON.stringify({ type: 'tab-activate', tab: typed }));
    client.socket.send(JSON.stringify({ type: 'history', to: 'back' }));
    await expect.poll(async () => (await tabsNow()).tabs.find((tab) => tab.id === typed)?.page?.id).toBe('new-session');
    expect(newSessionStateOf((await tabsNow()).tabs.find((tab) => tab.id === typed)?.page?.state).folder).toBe(folder);
    expect(await draftOf(port, `tab:${typed}`)).toEqual(draft);
  });

  test('a New Session Draft that its Tab leaves again and again has one unsent record, a Draft cleared by hand keeps its record, and the first Prompt of the page removes the record of its Draft', async () => {
    extra = { history: realHistory() };
    const { port } = await start();
    const client = openSocket(port, good(port));
    await client.next('snapshot');
    const tabsNow = async () => (await snapshotOf(port)).tabs;
    const texts = (): string[] => (store as SideStore).db.prepare('SELECT parts FROM unsent_drafts').all().map((row) => (JSON.parse(String(row.parts)) as Array<{ text: string }>).map((part) => part.text).join('')).sort();
    client.socket.send(JSON.stringify({ type: 'open-session', sessionId: 'session-a' }));
    client.socket.send(JSON.stringify({ type: 'tab-new-session' }));
    await expect.poll(async () => (await tabsNow()).tabs[0]).toMatchObject({ sessionId: 'session-a', page: { id: 'new-session' } });
    const tab = (await tabsNow()).active;
    const typeAndLeave = async (text: string): Promise<void> => {
      client.socket.send(JSON.stringify({ type: 'save-draft', owner: `tab:${tab}`, draft: { parts: [{ kind: 'text', text }], cursor: 0 } }));
      client.socket.send(JSON.stringify({ type: 'tab-page', page: { id: 'settings' } }));
      await expect.poll(async () => (await tabsNow()).tabs[0]?.page?.id).toBe('settings');
      client.socket.send(JSON.stringify({ type: 'history', to: 'back' }));
      await expect.poll(async () => (await tabsNow()).tabs[0]?.page?.id).toBe('new-session');
    };
    await typeAndLeave('Fix the');
    await typeAndLeave('Fix the build');
    expect(texts()).toEqual(['Fix the build']);

    client.socket.send(JSON.stringify({ type: 'save-draft', owner: `tab:${tab}`, draft: { parts: [], cursor: 0 } }));
    await typeAndLeave('Add a test');
    expect(texts()).toEqual(['Add a test', 'Fix the build']);

    client.socket.send(JSON.stringify({ type: 'send-prompt', tab, draft: { parts: [{ kind: 'text', text: 'Add a test now' }], cursor: 0 } }));
    await expect.poll(async () => (await tabsNow()).tabs[0]?.sessionId).not.toBe('session-a');
    expect(texts()).toEqual(['Fix the build']);
    await engineState(client, (await tabsNow()).tabs[0]?.sessionId ?? '', 'idle');
  });

  test('a New Session page that gets a text from another page keeps the old Draft of the Tab in the unsent drafts', async () => {
    extra = { history: realHistory() };
    const { port } = await start();
    const client = openSocket(port, good(port));
    await client.next('snapshot');
    const tabsNow = async () => (await snapshotOf(port)).tabs;
    const texts = (): string[] => (store as SideStore).db.prepare('SELECT parts FROM unsent_drafts').all().map((row) => (JSON.parse(String(row.parts)) as Array<{ text: string }>).map((part) => part.text).join('')).sort();
    const folder = path.join(tmp, 'project');
    client.socket.send(JSON.stringify({ type: 'tab-new-session', folder, newTab: true }));
    await expect.poll(async () => (await tabsNow()).tabs.length).toBe(2);
    const tab = (await tabsNow()).active;
    client.socket.send(JSON.stringify({ type: 'save-draft', owner: `tab:${tab}`, draft: { parts: [{ kind: 'text', text: 'My own idea' }], cursor: 0 } }));
    client.socket.send(JSON.stringify({ type: 'tab-page', page: { id: 'git.main' } }));
    client.socket.send(JSON.stringify({ type: 'tab-new-session', folder, text: 'Review the made-up commit' }));
    client.socket.send(JSON.stringify({ type: 'tab-page', page: { id: 'settings' } }));
    await expect.poll(async () => (await tabsNow()).tabs.find((item) => item.id === tab)?.page?.id).toBe('settings');

    expect(texts()).toEqual(['My own idea', 'Review the made-up commit']);
  });

  test('the stash of a New Session page goes to the unsent drafts with its own owner when its Tab leaves the page and when it closes', async () => {
    const { calls, history } = unsentCalls();
    extra = { history };
    const { port } = await start();
    const client = openSocket(port, good(port));
    await client.next('snapshot');
    const tabsNow = async () => (await snapshotOf(port)).tabs;
    const folder = path.join(tmp, 'project');
    client.socket.send(JSON.stringify({ type: 'tab-new-session', folder, newTab: true }));
    await expect.poll(async () => (await tabsNow()).tabs.length).toBe(2);
    const tab = (await tabsNow()).active;
    client.socket.send(JSON.stringify({ type: 'stash', owner: `tab:${tab}`, sessionId: null, project: folder, parts: [{ kind: 'text', text: 'A stashed idea' }] }));
    await client.next('stash');
    client.socket.send(JSON.stringify({ type: 'save-draft', owner: `tab:${tab}`, draft: { parts: [{ kind: 'text', text: 'The Draft' }], cursor: 0 } }));
    client.socket.send(JSON.stringify({ type: 'tab-page', page: { id: 'settings' } }));
    const left = [
      { project: folder, sessionId: null, text: 'The Draft', owner: `tab:${tab}` },
      { project: folder, sessionId: null, text: 'A stashed idea', owner: `stash:tab:${tab}` },
    ];
    await expect.poll(() => calls).toEqual(left);

    client.socket.send(JSON.stringify({ type: 'tab-close', tab }));
    await expect.poll(() => calls).toEqual([...left, ...left]);
  });

  test('a New Session Tab with no page state records its Draft and its unsent text in the same folder', async () => {
    const { calls, history } = unsentCalls();
    extra = { history };
    const { port } = await start();
    const client = openSocket(port, good(port));
    await client.next('snapshot');
    const tabsNow = async () => (await snapshotOf(port)).tabs;
    const [tab] = (await tabsNow()).tabs;
    expect(tab).toMatchObject({ sessionId: null, page: null });
    client.socket.send(JSON.stringify({ type: 'save-draft', owner: `tab:${tab?.id}`, draft: { parts: [{ kind: 'text', text: 'Typed on a plain Tab' }], cursor: 0 } }));
    client.socket.send(JSON.stringify({ type: 'tab-page', page: { id: 'settings' } }));
    await expect.poll(() => calls.length).toBe(1);
    client.socket.send(JSON.stringify({ type: 'unsent', sessionId: null, project: null, draft: { parts: [{ kind: 'text', text: 'Cleared with Ctrl+C' }], cursor: 0 } }));

    await expect.poll(() => calls.map((call) => call.text)).toEqual(['Typed on a plain Tab', 'Cleared with Ctrl+C']);
    expect(calls[0]?.project).toEqual(expect.any(String));
    expect(calls[1]).toEqual({ project: calls[0]?.project, sessionId: null, text: 'Cleared with Ctrl+C', owner: null });
  });

  test('New Session in the active Tab shows the page in front of its Session, and the first Prompt there starts a new Session that the Tab then holds', async () => {
    const { port } = await start();
    const client = openSocket(port, good(port));
    await client.next('snapshot');
    client.socket.send(JSON.stringify({ type: 'open-session', sessionId: 'session-a' }));
    client.socket.send(JSON.stringify({ type: 'tab-new-session' }));
    await expect.poll(async () => (await snapshotOf(port)).tabs.tabs[0]).toMatchObject({ sessionId: 'session-a', page: { id: 'new-session' } });
    const tab = (await snapshotOf(port)).tabs.active;
    client.socket.send(JSON.stringify({ type: 'send-prompt', tab, draft: { parts: [{ kind: 'text', text: 'Hello' }], cursor: 0 } }));
    await expect.poll(async () => (await snapshotOf(port)).tabs.tabs[0]?.sessionId).not.toBe('session-a');
    expect((await snapshotOf(port)).tabs.tabs[0]?.page).toBeNull();
    client.socket.send(JSON.stringify({ type: 'tab-new-session', newTab: true }));
    await expect.poll(async () => (await snapshotOf(port)).tabs.tabs.map((item) => item.sessionId === null)).toEqual([false, true]);
    await engineState(client, (await snapshotOf(port)).tabs.tabs[0]?.sessionId ?? '', 'idle');
  });

  test('a page opens in the active Tab or a new Tab, its state changes in place, and Back and Forward walk the history of the Tab', async () => {
    const { port } = await start();
    const client = openSocket(port, good(port));
    await client.next('snapshot');
    const tabsNow = async () => (await snapshotOf(port)).tabs;
    client.socket.send(JSON.stringify({ type: 'tab-page', page: { id: 'sample.main' } }));
    await expect.poll(async () => (await tabsNow()).tabs[0]?.page).toEqual({ id: 'sample.main' });
    client.socket.send(JSON.stringify({ type: 'tab-page-state', tab: (await tabsNow()).active, state: { filter: 'made up' } }));
    await expect.poll(async () => (await tabsNow()).tabs[0]?.page).toEqual({ id: 'sample.main', state: { filter: 'made up' } });
    client.socket.send(JSON.stringify({ type: 'history', to: 'back' }));
    await expect.poll(async () => (await tabsNow()).tabs[0]?.page).toBeNull();
    client.socket.send(JSON.stringify({ type: 'history', to: 'forward' }));
    await expect.poll(async () => (await tabsNow()).tabs[0]?.page).toEqual({ id: 'sample.main', state: { filter: 'made up' } });
    client.socket.send(JSON.stringify({ type: 'tab-page', page: { id: 'sample.main' }, newTab: true }));
    await expect.poll(async () => (await tabsNow()).tabs.length).toBe(2);
  });

  test('a session action runs on the engine server and its result, with the error, reaches the window; Close other Tabs keeps one Tab', async () => {
    const { port } = await start();
    const client = openSocket(port, good(port));
    await client.next('snapshot');
    client.socket.send(JSON.stringify({ type: 'session-action', id: 1, action: 'open-in-app', sessionId: 'broken' }));
    client.socket.send(JSON.stringify({ type: 'session-action', id: 2, action: 'show-in-explorer', sessionId: 's1' }));
    await expect.poll(() => client.messages.filter((m) => m.type === 'session-action-result')).toEqual([
      { type: 'session-action-result', id: 1, error: 'claude --desktop ended with code 1: made up' },
      { type: 'session-action-result', id: 2, error: null },
    ]);
    expect(asked.slice(-2)).toEqual(['app broken', 'explorer s1']);
    client.socket.send(JSON.stringify({ type: 'open-session', sessionId: 'session-a' }));
    client.socket.send(JSON.stringify({ type: 'open-session', sessionId: 'session-b', newTab: true }));
    client.socket.send(JSON.stringify({ type: 'open-session', sessionId: 'session-c', newTab: true }));
    await expect.poll(async () => (await snapshotOf(port)).tabs.tabs.length).toBe(3);
    const keep = (await snapshotOf(port)).tabs.tabs[1]?.id ?? '';
    client.socket.send(JSON.stringify({ type: 'tab-close-others', tab: keep }));
    await expect.poll(async () => (await snapshotOf(port)).tabs.tabs.map((tab) => tab.sessionId)).toEqual(['session-b']);
    expect((await snapshotOf(port)).tabs.closed.map((tab) => tab.sessionId)).toEqual(['session-c', 'session-a']);
  });

  test('the collapsed state and "Show more" of a Project reach every window and the next snapshot', async () => {
    const { port } = await start();
    const client = openSocket(port, good(port));
    await client.next('snapshot');
    client.socket.send(JSON.stringify({ type: 'project-view', project: 'C:/work/demo', collapsed: true }));
    expect(await client.next('project-views')).toEqual({ type: 'project-views', views: { 'C:/work/demo': { collapsed: true, more: false } } });
    expect((await snapshotOf(port)).projectViews).toEqual({ 'C:/work/demo': { collapsed: true, more: false } });
  });

  test('each owner gets its saved Draft back, also after an engine server restart, and a sent Prompt clears the Draft of its Tab', async () => {
    const half = { parts: [{ kind: 'text', text: 'Half a thought' }], cursor: 4 };
    const first = await start();
    const typing = openSocket(first.port, good(first.port));
    const tab = ((await typing.next('snapshot')) as Snapshot).tabs.active;

    typing.socket.send(JSON.stringify({ type: 'save-draft', owner: `tab:${tab}`, draft: half }));
    typing.socket.send(JSON.stringify({ type: 'save-draft', owner: 'session-b', draft: { parts: [{ kind: 'text', text: 'Other' }], cursor: 5 } }));
    await expect.poll(async () => (await draftOf(first.port, `tab:${tab}`))).toEqual(half);

    await stop();
    const second = await start();
    expect([await draftOf(second.port, `tab:${tab}`), await draftOf(second.port, 'session-b')]).toEqual([half, { parts: [{ kind: 'text', text: 'Other' }], cursor: 5 }]);

    const sending = openSocket(second.port, good(second.port));
    const now = ((await sending.next('snapshot')) as Snapshot).tabs.active;
    sending.socket.send(JSON.stringify({ type: 'save-draft', owner: `tab:${now}`, draft: half }));
    sending.socket.send(JSON.stringify({ type: 'send-prompt', tab: now, draft: { ...half, cursor: 0 } }));
    await sending.next('engine');
    expect(await draftOf(second.port, `tab:${now}`)).toEqual({ parts: [], cursor: 0 });
    await expect.poll(async () => Object.values((await snapshotOf(second.port)).engines).map((engine) => engine.state), { timeout: 15000 }).toEqual(['idle']);
  });

  test('Approve, clear context starts a new Session in the same Tab with the plan as its first Prompt, and the waiting plan text has one call', async () => {
    const run = path.join(tmp, 'claude', 'fake-engine-run.jsonl');
    const records = fs.readFileSync(run, 'utf8').split('\n').filter((line) => line.trim() !== '').map((line) => JSON.parse(line) as { dir: string; line: Record<string, unknown> });
    const at = records.findIndex((record) => record.dir === 'out' && record.line.type === 'stream_event');
    const plan = [
      { dir: 'out', line: { type: 'control_request', request_id: 'plan-1', request: { subtype: 'can_use_tool', tool_name: 'ExitPlanMode', input: { plan: 'Fix the parser.' }, tool_use_id: 'toolu_plan' } } },
      { dir: 'in', line: { type: 'control_response' } },
    ];
    fs.writeFileSync(run, [...records.slice(0, at), ...plan, ...records.slice(at)].map((record) => JSON.stringify(record)).join('\n') + '\n');
    const { port } = await start();
    const client = openSocket(port, good(port));
    const tab = ((await client.next('snapshot')) as Snapshot).tabs.active;
    client.socket.send(JSON.stringify({ type: 'send-prompt', tab, draft: { parts: [{ kind: 'text', text: 'Plan it.' }], cursor: 0 } }));
    const first = (((await client.next('tabs')) as Extract<ServerMessage, { type: 'tabs' }>).tabs.tabs[0]?.sessionId ?? '');
    await expect.poll(async () => (await snapshotOf(port)).engines[first]?.waits).toEqual([{ kind: 'plan', id: 'toolu_plan', plan: 'Fix the parser.', file: null }]);

    client.socket.send(JSON.stringify({ type: 'answer', sessionId: first, id: 'toolu_plan', answer: { approve: 'clear', plan: 'Fix the parser first.' } }));

    await expect.poll(async () => (await snapshotOf(port)).tabs.tabs[0]?.sessionId).not.toBe(first);
    const next = (await snapshotOf(port)).tabs.tabs[0]?.sessionId ?? '';
    const prompts = (): unknown[] =>
      fs
        .readFileSync(path.join(tmp, 'claude', 'fake-engine-input.jsonl'), 'utf8')
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line) as { type?: string; message?: { content?: unknown } })
        .flatMap((line) => (line.type === 'user' ? [line.message?.content] : []));
    await expect.poll(prompts).toEqual(['Plan it.', 'Implement this plan:\n\nFix the parser first.']);
    await engineState(client, first, 'idle');
    await engineState(client, next, 'running');
  });

  test('Approve, clear context of a CLI Session starts the new Session in its Project, in auto edits, as a new step of the Tab history', async () => {
    const id = '5e55a0f1-0000-4000-8000-0000000000eb';
    const folder = path.join(tmp, 'cli-project');
    fs.mkdirSync(folder);
    sessions = memoryList([{ sessionId: id, file: path.join(tmp, 'claude', `${id}.jsonl`), name: 'Made up', project: { path: folder, name: 'cli-project', folderGone: false }, folder, worktree: null, origin: 'cli', device: null, created: null, lastActivity: null, length: 1, link: null }]);
    const run = path.join(tmp, 'claude', 'fake-engine-run.jsonl');
    const records = fs.readFileSync(run, 'utf8').split('\n').filter((line) => line.trim() !== '').map((line) => JSON.parse(line) as { dir: string; line: Record<string, unknown> });
    const at = records.findIndex((record) => record.dir === 'out' && record.line.type === 'stream_event');
    const plan = [
      { dir: 'out', line: { type: 'control_request', request_id: 'plan-1', request: { subtype: 'can_use_tool', tool_name: 'ExitPlanMode', input: { plan: 'Fix the parser.' }, tool_use_id: 'toolu_plan' } } },
      { dir: 'in', line: { type: 'control_response' } },
    ];
    fs.writeFileSync(run, [...records.slice(0, at), ...plan, ...records.slice(at)].map((record) => JSON.stringify(record)).join('\n') + '\n');
    const { port } = await start();
    const client = openSocket(port, good(port));
    await client.next('snapshot');
    client.socket.send(JSON.stringify({ type: 'open-session', sessionId: id }));
    await expect.poll(async () => (await snapshotOf(port)).tabs.tabs[0]?.sessionId).toBe(id);
    const tab = (await snapshotOf(port)).tabs.active;
    client.socket.send(JSON.stringify({ type: 'send-prompt', tab, draft: { parts: [{ kind: 'text', text: 'Plan it.' }], cursor: 0 } }));
    await expect.poll(async () => (await snapshotOf(port)).engines[id]?.waits.length).toBe(1);

    client.socket.send(JSON.stringify({ type: 'answer', sessionId: id, id: 'toolu_plan', answer: { approve: 'clear' } }));

    await expect.poll(async () => (await snapshotOf(port)).tabs.tabs[0]?.sessionId).not.toBe(id);
    const next = (await snapshotOf(port)).tabs.tabs[0]?.sessionId ?? '';
    expect(openLaunchStore(store?.db as never).get(next)).toMatchObject({ cwd: folder, permissionMode: 'acceptEdits' });
    client.socket.send(JSON.stringify({ type: 'history', to: 'back' }));
    await expect.poll(async () => (await snapshotOf(port)).tabs.tabs[0]?.sessionId).toBe(id);
    for (const sessionId of [next, id]) client.socket.send(JSON.stringify({ type: 'engine-stop', sessionId }));
    await expect.poll(async () => [(await snapshotOf(port)).engines[next], (await snapshotOf(port)).engines[id]]).toEqual([undefined, undefined]);
    await expect
      .poll(
        () => {
          try {
            fs.rmSync(folder, { recursive: true, force: true });
            return true;
          } catch {
            return false;
          }
        },
        { timeout: 10_000 },
      )
      .toBe(true);
  });

  test('a Prompt that the stopped Session does not take stays in the Draft, and the UI gets it back', async () => {
    const run = path.join(tmp, 'claude', 'fake-engine-run.jsonl');
    fs.writeFileSync(run, fs.readFileSync(run, 'utf8').replace(/"account":\{[^}]*\}/, '"account":{"apiKeySource":"ANTHROPIC_API_KEY"}'));
    const { port } = await start();
    const client = openSocket(port, good(port));
    const tab = ((await client.next('snapshot')) as Snapshot).tabs.active;
    client.socket.send(JSON.stringify({ type: 'send-prompt', tab, draft: { parts: [{ kind: 'text', text: 'Hello' }], cursor: 0 } }));
    const sessionId = (((await client.next('tabs')) as Extract<ServerMessage, { type: 'tabs' }>).tabs.tabs[0]?.sessionId ?? '');
    await engineState(client, sessionId, 'stopped');
    expect((await snapshotOf(port)).engines[sessionId]?.stopReason).toMatch(/API key/);

    client.socket.send(JSON.stringify({ type: 'send-prompt', tab, draft: { parts: [{ kind: 'text', text: 'Half a thought' }], cursor: 0 } }));

    await expect.poll(() => client.messages.findLast((m) => m.type === 'draft')).toEqual({ type: 'draft', owner: sessionId, draft: { parts: [{ kind: 'text', text: 'Half a thought' }], cursor: 14 } });
    expect(await draftOf(port, sessionId)).toEqual({ parts: [{ kind: 'text', text: 'Half a thought' }], cursor: 14 });
  });

  test('a bad settings.json edit sends a notice to the UI, the snapshot keeps it, and a good edit clears it', async () => {
    const { port } = await start();
    const client = openSocket(port, good(port));
    await client.next('snapshot');
    const lastNotice = (): ServerMessage | undefined => client.messages.findLast((m) => m.type === 'settings-notice');

    fs.writeFileSync(settingsFile(), '{ "port": ');
    await expect.poll(lastNotice).toEqual({ type: 'settings-notice', notice: expect.stringMatching(/^settings\.json has an error.*not valid JSON/) });
    expect((await snapshotOf(port)).settingsNotice).toMatch(/not valid JSON/);

    fs.writeFileSync(settingsFile(), '{}');
    await expect.poll(lastNotice).toEqual({ type: 'settings-notice', notice: null });
    expect((await snapshotOf(port)).settingsNotice).toBeNull();
  });

  test('the snapshot holds the Session list, and the list events reach the UI as they come, with no full resend', async () => {
    const listed: ListedSession = {
      sessionId: '5e55a0f1-0000-4000-8000-000000000001',
      file: 'C:\\claude\\projects\\C--work\\5e55a0f1-0000-4000-8000-000000000001.jsonl',
      name: 'Fix the build',
      project: { path: 'C:\\work', name: 'work', folderGone: false },
      folder: 'C:\\work',
      worktree: null,
      origin: 'cli',
      device: 'PC-1',
      created: 1,
      lastActivity: 2,
      length: 3,
      link: { kind: 'fork', source: '5e55a0f1-0000-4000-8000-000000000002', forkPoint: 'u2' },
    };
    sessions = memoryList([listed]);
    const { port } = await start();
    const client = openSocket(port, good(port));
    expect(((await client.next('snapshot')) as Snapshot).sessions).toEqual([listed]);

    sessions.emit({ type: 'session-changed', session: { ...listed, name: 'Renamed' } });
    sessions.emit({ type: 'session-removed', sessionId: listed.sessionId });

    expect(await client.next('session-removed')).toEqual({ type: 'session-removed', sessionId: listed.sessionId });
    expect(client.messages.map((message) => message.type)).toEqual(['snapshot', 'session-changed', 'session-removed']);
    expect(client.messages[1]).toEqual({ type: 'session-changed', session: { ...listed, name: 'Renamed' } });
  });

  test('the snapshot holds the live registry facts of each Session, and each registry change reaches the UI', async () => {
    const busy: RegistryProcess = {
      pid: 4242,
      procStart: '134379624699089776',
      sessionId: '5e55a0f1-0000-4000-8000-000000000001',
      kind: 'interactive',
      entrypoint: 'claude-desktop',
      status: 'busy',
      waitingFor: null,
      statusUpdatedAt: 1793534564151,
    };
    registry = memoryRegistry([busy]);
    const { port } = await start();
    const client = openSocket(port, good(port));
    expect(((await client.next('snapshot')) as Snapshot).registry).toEqual([busy]);

    const waiting: RegistryProcess = { ...busy, status: 'waiting', waitingFor: 'permission prompt' };
    registry.change([waiting]);

    expect(await client.next('registry')).toEqual({ type: 'registry', processes: [waiting] });
  });

  test('the snapshot holds the Session states, and each state change reaches the UI as an event', async () => {
    const process: RegistryProcess = {
      pid: 4242,
      procStart: '1',
      sessionId: '5e55a0f1-0000-4000-8000-000000000001',
      kind: 'interactive',
      entrypoint: 'cli',
      status: 'busy',
      waitingFor: null,
      statusUpdatedAt: null,
    };
    registry = memoryRegistry([process]);
    const { port } = await start();
    const client = openSocket(port, good(port));
    expect(((await client.next('snapshot')) as Snapshot).states).toEqual({ [process.sessionId]: { state: 'running', needs: null, tasks: false, busy: true, turnEnd: null } });

    registry.change([{ ...process, status: 'waiting', waitingFor: 'permission prompt' }]);

    expect(await client.next('session-state')).toEqual({
      type: 'session-state',
      sessionId: process.sessionId,
      state: { state: 'needs-you', needs: { kind: 'permission', detail: null }, tasks: false, busy: false, turnEnd: null },
    });
  });

  test('the chat-file route serves only a file that the Session sent or linked, with the token, and never a UNC path', async () => {
    const sessionId = 'c4a7e000-0000-4000-8000-000000000002';
    const folder = path.join(tmp, 'work');
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, 'shot.png'), 'made-up image');
    fs.writeFileSync(path.join(folder, 'secret.txt'), 'made-up secret');
    const file = path.join(tmp, 'claude', 'projects', 'C--work', `${sessionId}.jsonl`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const lines = [
      { type: 'user', uuid: 'p1', parentUuid: null, cwd: folder, message: { role: 'user', content: 'Draw.' }, origin: { kind: 'human' } },
      { type: 'assistant', uuid: 'r1', parentUuid: 'p1', cwd: folder, message: { id: 'msg_1', role: 'assistant', content: [{ type: 'text', text: 'See [shot](shot.png) and [far](//server/share/x.png).' }], stop_reason: 'end_turn' } },
    ];
    fs.writeFileSync(file, lines.map((item) => `${JSON.stringify(item)}\n`).join(''));
    sessions = memoryList([{ sessionId, file, name: 'Made up', project: { path: folder, name: 'work', folderGone: false }, folder, worktree: null, origin: 'cli', device: null, created: null, lastActivity: null, length: 2, link: null }]);
    const { port } = await start();
    const url = (target: string): string => `/chat-file?session=${sessionId}&path=${encodeURIComponent(target)}`;

    const shot = await request(port, good(port), 'GET', url(path.join(folder, 'shot.png')));
    expect([shot.status, shot.headers['content-type'], shot.body, shot.headers['content-disposition']]).toEqual([200, 'image/png', 'made-up image', undefined]);
    expect((await request(port, good(port), 'GET', `${url(path.join(folder, 'shot.png'))}&save`)).headers['content-disposition']).toBe('attachment; filename="shot.png"');
    expect((await request(port, good(port), 'GET', url(path.join(folder, 'secret.txt')))).status).toBe(404);
    expect((await request(port, good(port), 'GET', url('//server/share/x.png'))).status).toBe(404);
    expect((await request(port, { Host: `127.0.0.1:${port}` }, 'GET', url(path.join(folder, 'shot.png')))).status).not.toBe(200);
  });

  test('the chat-file route serves a file that a reply names in a code span or as a bare path, and refuses an unnamed path, a traversal, a folder, a missing file, and a file over 50 MB', async () => {
    const sessionId = 'c4a7e000-0000-4000-8000-000000000004';
    const folder = path.join(tmp, 'work');
    fs.mkdirSync(path.join(folder, 'out'), { recursive: true });
    fs.writeFileSync(path.join(folder, 'shot.png'), 'made-up image');
    fs.writeFileSync(path.join(folder, 'out', 'bare.webp'), 'made-up bare');
    fs.writeFileSync(path.join(folder, 'secret.txt'), 'made-up secret');
    const big = path.join(folder, 'big.png');
    fs.closeSync(fs.openSync(big, 'w'));
    fs.truncateSync(big, 50 * 1024 * 1024 + 1);
    const file = path.join(tmp, 'claude', 'projects', 'C--work', `${sessionId}.jsonl`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const text = `Saved \`shot.png\`, ${path.join(folder, 'out', 'bare.webp')}, \`big.png\`, \`gone.png\`, and \`out/\`.`;
    const lines = [
      { type: 'user', uuid: 'p1', parentUuid: null, cwd: folder, message: { role: 'user', content: 'Draw.' }, origin: { kind: 'human' } },
      { type: 'assistant', uuid: 'r1', parentUuid: 'p1', cwd: folder, message: { id: 'msg_1', role: 'assistant', content: [{ type: 'text', text }], stop_reason: 'end_turn' } },
    ];
    fs.writeFileSync(file, lines.map((item) => `${JSON.stringify(item)}\n`).join(''));
    sessions = memoryList([{ sessionId, file, name: 'Made up', project: { path: folder, name: 'work', folderGone: false }, folder, worktree: null, origin: 'cli', device: null, created: null, lastActivity: null, length: 2, link: null }]);
    const { port } = await start();
    const get = (target: string) => request(port, good(port), 'GET', `/chat-file?session=${sessionId}&path=${encodeURIComponent(target)}&v=1`);

    const shot = await get(path.join(folder, 'shot.png'));
    expect([shot.status, shot.headers['content-type'], shot.body]).toEqual([200, 'image/png', 'made-up image']);
    const bare = await get(path.join(folder, 'out', 'bare.webp'));
    expect([bare.status, bare.headers['content-type'], bare.body]).toEqual([200, 'image/webp', 'made-up bare']);
    expect((await get(path.join(folder, 'secret.txt'))).status).toBe(404);
    expect((await get(`${path.join(folder, 'out')}\\..\\secret.txt`)).status).toBe(404);
    expect((await get(path.join(folder, 'out'))).status).toBe(404);
    expect((await get(path.join(folder, 'gone.png'))).status).toBe(404);
    expect((await get(big)).status).toBe(413);
  });

  test('a folder-facts question asks an Engine for its commands only in a folder that needs no Folder trust ask', async () => {
    const asked: string[] = [];
    extra = { wantCommands: (folder) => void asked.push(folder) };
    const { port } = await start();
    const client = openSocket(port, good(port));
    await client.next('snapshot');
    const hooked = path.join(tmp, 'hooked-project');
    const plain = path.join(tmp, 'plain-project');
    fs.mkdirSync(path.join(hooked, '.claude'), { recursive: true });
    fs.writeFileSync(path.join(hooked, '.claude', 'settings.json'), '{"hooks":{}}');
    fs.mkdirSync(plain);
    for (const folder of [hooked, plain]) {
      client.socket.send(JSON.stringify({ type: 'folder-facts', folder }));
      await expect.poll(() => client.messages.some((m) => m.type === 'folder-facts' && m.folder === folder)).toBe(true);
    }
    await expect.poll(() => asked.includes(plain)).toBe(true);
    expect(asked).toEqual([plain]);
  });

  test('the path-preview route gives a picture on a drive letter only with the token, and refuses a UNC path, a folder, a missing file, another file type, and a file over 50 MB', async () => {
    const folder = path.join(tmp, 'pictures with spaces');
    fs.mkdirSync(path.join(folder, 'dir.png'), { recursive: true });
    fs.writeFileSync(path.join(folder, 'Screen shot 1.png'), 'made-up image');
    fs.writeFileSync(path.join(folder, 'notes.txt'), 'made-up text');
    const big = path.join(folder, 'big.png');
    fs.closeSync(fs.openSync(big, 'w'));
    fs.truncateSync(big, 50 * 1024 * 1024 + 1);
    const { port } = await start();
    const url = (target: string): string => `/path-preview?path=${encodeURIComponent(target)}`;
    const get = (target: string) => request(port, good(port), 'GET', url(target));

    const shot = await get(path.join(folder, 'Screen shot 1.png'));
    expect([shot.status, shot.headers['content-type'], shot.body, decodeURIComponent(String(shot.headers['x-harness-path']))]).toEqual([200, 'image/png', 'made-up image', path.join(folder, 'Screen shot 1.png')]);
    expect((await request(port, { Host: `127.0.0.1:${port}` }, 'GET', url(path.join(folder, 'Screen shot 1.png')))).status).toBe(403);
    expect(shot.headers['cache-control']).toBe('no-cache');
    const tag = String(shot.headers.etag);
    const again = (): Promise<Reply> => request(port, { ...good(port), 'If-None-Match': tag }, 'GET', url(path.join(folder, 'Screen shot 1.png')));
    expect((await again()).status).toBe(304);
    fs.writeFileSync(path.join(folder, 'Screen shot 1.png'), 'a newer made-up image');
    expect([(await again()).status, (await again()).body]).toEqual([200, 'a newer made-up image']);
    for (const target of ['\\\\server\\share\\x.png', '//server/share/x.png', `\\\\?\\${path.join(folder, 'Screen shot 1.png')}`, path.join(folder, 'dir.png'), path.join(folder, 'gone.png'), path.join(folder, 'notes.txt')]) expect((await get(target)).status).toBe(404);
    expect((await get(big)).status).toBe(413);
  });

  test('the git-blob route refuses a request with no token, from another origin, or for another host, before it reads anything', async () => {
    const folder = path.join(tmp, 'work');
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, 'shot.png'), 'made-up image');
    const { port } = await start();
    const url = `/git-blob?folder=${encodeURIComponent(folder)}&file=shot.png`;
    expect((await request(port, { Host: `127.0.0.1:${port}` }, 'GET', url)).status).toBe(403);
    expect((await request(port, { ...good(port), Origin: 'http://evil.example' }, 'GET', url)).status).toBe(403);
    expect((await request(port, { ...good(port), Host: `evil.example:${port}` }, 'GET', url)).status).toBe(403);
    expect((await request(port, good(port), 'GET', url)).status).toBe(404);
  });

  test('the prompt-media route serves the images of a Prompt with the token, and the image routes send only a safe image type', async () => {
    const sessionId = 'c4a7e000-0000-4000-8000-000000000003';
    const file = path.join(tmp, 'claude', 'projects', 'C--work', `${sessionId}.jsonl`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const image = (mime: string): Record<string, unknown> => ({ type: 'image', source: { type: 'base64', media_type: mime, data: Buffer.from(`made-up ${mime}`).toString('base64') } });
    const lines = [
      { type: 'user', uuid: 'p1', parentUuid: null, cwd: 'C:\\work', origin: { kind: 'human' }, message: { role: 'user', content: [image('image/webp'), image('text/html\r\nX-Bad: 1'), { type: 'text', text: 'See these.' }] } },
      { type: 'assistant', uuid: 'a1', parentUuid: 'p1', cwd: 'C:\\work', message: { id: 'msg_1', role: 'assistant', content: [{ type: 'tool_use', id: 'shot-1', name: 'mcp__browser__shot', input: {} }] } },
      { type: 'user', uuid: 'r1', parentUuid: 'a1', cwd: 'C:\\work', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'shot-1', content: [image('text/html')] }] } },
    ];
    fs.writeFileSync(file, lines.map((item) => `${JSON.stringify(item)}\n`).join(''));
    sessions = memoryList([{ sessionId, file, name: 'Made up', project: { path: 'C:\\work', name: 'work', folderGone: false }, folder: 'C:\\work', worktree: null, origin: 'cli', device: null, created: null, lastActivity: null, length: 3, link: null }]);
    const { port } = await start();
    const prompt = (index: number): string => `/prompt-media?session=${sessionId}&line=p1&index=${index}`;

    const first = await request(port, good(port), 'GET', prompt(0));
    expect([first.status, first.headers['content-type'], first.body]).toEqual([200, 'image/webp', 'made-up image/webp']);
    expect((await request(port, good(port), 'GET', prompt(1))).headers['content-type']).toBe('application/octet-stream');
    expect((await request(port, good(port), 'GET', prompt(2))).status).toBe(404);
    expect((await request(port, good(port), 'GET', `/prompt-media?session=${sessionId}&line=r1&index=0`)).status).toBe(404);
    expect((await request(port, { Host: `127.0.0.1:${port}` }, 'GET', prompt(0))).status).not.toBe(200);
    const shot = await request(port, good(port), 'GET', `/tool-media?session=${sessionId}&tool=shot-1&index=0`);
    expect([shot.status, shot.headers['content-type']]).toEqual([200, 'application/octet-stream']);
  });

  test('a route that throws answers 500, goes to the server log, and the engine server keeps serving', async () => {
    const logged: Array<[string, unknown]> = [];
    const broken = (): Promise<never> => Promise.reject(new Error('made-up read failure'));
    extra = { log: (event, data) => void logged.push([event, data]), chats: { media: broken, file: broken, localFile: broken } as unknown as Chats };
    const { port } = await start();

    for (const route of ['/tool-media?session=s1&tool=t1&index=0', '/tool-file?session=s1&tool=t1&index=0', '/chat-file?session=s1&path=C%3A%5Cx.png']) expect((await request(port, good(port), 'GET', route)).status).toBe(500);
    expect(logged).toEqual([
      ['route-failed', { route: '/tool-media', error: 'Error: made-up read failure' }],
      ['route-failed', { route: '/tool-file', error: 'Error: made-up read failure' }],
      ['route-failed', { route: '/chat-file', error: 'Error: made-up read failure' }],
    ]);
    expect((await request(port, good(port))).status).toBe(200);
  });

  test('a request whose work throws goes to the server log and still gets its answer: an empty result, or the error', async () => {
    const logged: Array<[string, unknown]> = [];
    const broken = (): Promise<never> => Promise.reject(new Error('made-up read failure'));
    extra = { log: (event, data) => void logged.push([event, data]), chats: { output: broken, detail: broken } as unknown as Chats, sessionActions: { ...sessionActions, showPath: broken } };
    const { port } = await start();
    const client = openSocket(port, good(port));
    await client.next('snapshot');

    client.socket.send(JSON.stringify({ type: 'tool-output', id: 1, sessionId: 's1', toolUseId: 't1' }));
    expect(await client.next('tool-output')).toEqual({ type: 'tool-output', id: 1, text: null });
    client.socket.send(JSON.stringify({ type: 'tool-detail', id: 2, sessionId: 's1', toolUseId: 't1' }));
    expect(await client.next('tool-detail')).toEqual({ type: 'tool-detail', id: 2, detail: null });
    client.socket.send(JSON.stringify({ type: 'path-action', id: 3, action: 'show-in-explorer', path: 'C:\\x.txt', line: null }));
    expect(await client.next('session-action-result')).toEqual({ type: 'session-action-result', id: 3, error: 'made-up read failure' });
    expect(logged).toEqual([
      ['request-failed', { request: 'tool-output', error: 'Error: made-up read failure' }],
      ['request-failed', { request: 'tool-detail', error: 'Error: made-up read failure' }],
      ['request-failed', { request: 'path-action', error: 'Error: made-up read failure' }],
    ]);
  });

  test('a chat-open message gets the chat view model of a Session under its chat number, its changes come as updates, and chat-close stops them', async () => {
    const sessionId = 'c4a7e000-0000-4000-8000-000000000001';
    const file = path.join(tmp, 'claude', 'projects', 'C--work-demo', `${sessionId}.jsonl`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.copyFileSync(path.join(repo, 'test', 'fixtures', 'transcripts', 'chat', 'cli.jsonl'), file);
    const listed: ListedSession = {
      sessionId,
      file,
      name: 'Find the slow test',
      project: { path: 'C:\\work\\demo', name: 'demo', folderGone: false },
      folder: 'C:\\work\\demo',
      worktree: null,
      origin: 'cli',
      device: 'PC-1',
      created: 1,
      lastActivity: 2,
      length: 8,
      link: null,
    };
    sessions = memoryList([listed]);
    const { port } = await start();
    const client = openSocket(port, good(port));
    await client.next('snapshot');
    const chatMessages = (): Array<Extract<ServerMessage, { type: 'chat' }>> => client.messages.flatMap((message) => (message.type === 'chat' ? [message] : []));
    const append = (uuid: string, parentUuid: string, text: string): void => {
      const line = { type: 'user', uuid, parentUuid, timestamp: '2026-10-02T13:10:00.000Z', entrypoint: 'cli', origin: { kind: 'human' }, message: { role: 'user', content: text } };
      fs.appendFileSync(file, `${JSON.stringify(line)}\n`);
      sessions.emit({ type: 'session-changed', session: { ...listed, lastActivity: Date.now() } });
    };

    client.socket.send(JSON.stringify({ type: 'chat-open', chat: 4, sessionId }));

    await expect.poll(() => chatMessages()).toHaveLength(1);
    expect(chatMessages()[0]).toMatchObject({ type: 'chat', chat: 4, header: { project: { name: 'demo' }, branch: 'feature/chat-view', origin: 'cli' } });
    expect(chatMessages()[0]?.order).toHaveLength(8);

    append('c-p5', 'c-d4', 'One more question.');
    await expect.poll(() => chatMessages()).toHaveLength(2);
    expect(chatMessages()[1]?.rows).toEqual([expect.objectContaining({ id: 'turn-c-p4', replyKind: 'only' }), { kind: 'prompt', id: 'c-p5', text: 'One more question.', time: '2026-10-02T13:10:00.000Z', pastes: [] }]);

    client.socket.send(JSON.stringify({ type: 'tool-output', id: 9, sessionId, toolUseId: 'toolu_c1' }));
    expect(await client.next('tool-output')).toEqual({ type: 'tool-output', id: 9, text: 'test/clock.test.ts:12: setTimeout(done, 5000)' });

    client.socket.send(JSON.stringify({ type: 'chat-close', chat: 4 }));
    await new Promise((resolve) => setTimeout(resolve, 100));
    append('c-p6', 'c-p5', 'And one more.');
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(chatMessages()).toHaveLength(2);
  });

  test('the UI calls the actions and watches the named data of an Extension through the WebSocket', async () => {
    const { port } = await start();
    const client = openSocket(port, good(port));
    await client.next('snapshot');
    const extensionMessages = (): ServerMessage[] => client.messages.filter((m) => m.type === 'ext-data' || m.type === 'ext-result');

    client.socket.send(JSON.stringify({ type: 'ext-watch', watch: 1, extension: 'sample', data: 'count' }));
    await expect.poll(extensionMessages).toEqual([{ type: 'ext-data', watch: 1, value: 0 }]);

    client.socket.send(JSON.stringify({ type: 'ext-call', call: 2, extension: 'sample', action: 'bump', input: { by: 'two' } }));
    client.socket.send(JSON.stringify({ type: 'ext-call', call: 3, extension: 'sample', action: 'bump', input: { by: 2 } }));
    await expect.poll(extensionMessages).toHaveLength(4);
    expect(extensionMessages()).toEqual(
      expect.arrayContaining([
        { type: 'ext-result', call: 2, error: expect.stringMatching(/^The input of bump fails its schema/) },
        { type: 'ext-result', call: 3, output: { count: 2 } },
        { type: 'ext-data', watch: 1, value: 2 },
      ]),
    );

    client.socket.send(JSON.stringify({ type: 'ext-unwatch', watch: 1 }));
    client.socket.send(JSON.stringify({ type: 'ext-call', call: 4, extension: 'sample', action: 'bump', input: { by: 1 } }));
    await expect.poll(extensionMessages).toHaveLength(5);
    expect(extensionMessages().at(-1)).toEqual({ type: 'ext-result', call: 4, output: { count: 3 } });
    expect(client.socket.readyState).toBe(WebSocket.OPEN);
  });

  test('the slow seam of a test instance holds back each Extension answer for its time', async () => {
    extra = { testSlowMs: 400 };
    const { port } = await start();
    const client = openSocket(port, good(port));
    await client.next('snapshot');
    const sent = Date.now();
    client.socket.send(JSON.stringify({ type: 'ext-watch', watch: 1, extension: 'sample', data: 'count' }));
    await client.next('ext-data');
    expect(Date.now() - sent).toBeGreaterThanOrEqual(390);
  });

  test('while the Session list fills, the snapshot says so, and each UI gets sessions-ready when the list is full', async () => {
    let fill: () => void = () => {};
    extra = { sessionsReady: new Promise<void>((resolve) => (fill = resolve)) };
    const { port } = await start();
    const client = openSocket(port, good(port));
    expect(((await client.next('snapshot')) as Snapshot).sessionsReady).toBe(false);
    fill();
    await client.next('sessions-ready');
    const later = openSocket(port, good(port));
    expect(((await later.next('snapshot')) as Snapshot).sessionsReady).toBeUndefined();
  });

  test('a UI that connects while the Session states start gets all states when they are ready, so an Unread Session keeps its dot after a restart', async () => {
    let ready: () => void = () => {};
    const known: Record<string, SessionState> = {};
    extra = { states: { ready: new Promise<void>((resolve) => (ready = resolve)), state: (sessionId) => known[sessionId] ?? { state: 'idle', needs: null, tasks: false, busy: false, turnEnd: null }, all: () => known, subscribe: () => () => {} } };
    const { port } = await start();
    const client = openSocket(port, good(port));
    expect(((await client.next('snapshot')) as Snapshot).states).toEqual({});
    known.s1 = { state: 'idle', needs: null, tasks: false, busy: false, turnEnd: 1, unread: true };
    ready();
    expect(await client.next('states')).toEqual({ type: 'states', states: { s1: known.s1 } });
  });

  test('the @ list of a page with no folder gets an empty answer, so its wait ends', async () => {
    const { port } = await start();
    const client = openSocket(port, good(port));
    await client.next('snapshot');
    client.socket.send(JSON.stringify({ type: 'mentions', sessionId: null, folder: null }));
    expect(await client.next('mentions')).toEqual({ type: 'mentions', sessionId: null, folder: null, items: [] });
  });

  test('a zoom message moves the zoom one step, writes settings.json, and each UI gets the new zoom', async () => {
    fs.writeFileSync(settingsFile(), JSON.stringify({ zoom: 125 }));
    const { port } = await start();
    const first = openSocket(port, good(port));
    const second = openSocket(port, good(port));
    expect(((await first.next('snapshot')) as Snapshot).zoom).toBe(125);
    await second.next('snapshot');
    const zooms = (client: { messages: ServerMessage[] }): ServerMessage[] => client.messages.filter((m) => m.type === 'zoom');

    first.socket.send(JSON.stringify({ type: 'zoom', step: 'in' }));
    await expect.poll(() => zooms(second)).toEqual([{ type: 'zoom', zoom: 150 }]);
    expect(JSON.parse(fs.readFileSync(settingsFile(), 'utf8'))).toEqual({ zoom: 150 });

    first.socket.send(JSON.stringify({ type: 'zoom', step: 'reset' }));
    await expect.poll(() => zooms(first).at(-1)).toEqual({ type: 'zoom', zoom: 110 });
    expect(JSON.parse(fs.readFileSync(settingsFile(), 'utf8'))).toEqual({});
    expect((await snapshotOf(port)).zoom).toBe(110);
  });

  test('a settings change writes only the picked value to settings.json, each UI gets the new settings and the picked keys, a pick that equals the default stays, and a reset removes the key', async () => {
    fs.writeFileSync(settingsFile(), JSON.stringify({ keyOfANewerBuild: 1 }));
    const { port } = await start();
    const first = openSocket(port, good(port));
    const second = openSocket(port, good(port));
    expect(((await first.next('snapshot')) as Snapshot).settings).toEqual(pageDefaults);
    await second.next('snapshot');
    const latest = (client: { messages: ServerMessage[] }): unknown => client.messages.findLast((m) => m.type === 'settings');

    first.socket.send(JSON.stringify({ type: 'settings-change', key: 'sessionsPerProject', value: 12 }));
    await expect.poll(() => latest(second)).toEqual({ type: 'settings', settings: { ...pageDefaults, sessionsPerProject: 12 }, settingsPicked: ['keyOfANewerBuild', 'sessionsPerProject'] });
    expect(JSON.parse(fs.readFileSync(settingsFile(), 'utf8'))).toEqual({ keyOfANewerBuild: 1, sessionsPerProject: 12 });

    first.socket.send(JSON.stringify({ type: 'settings-change', key: 'sessionsPerProject', value: 99 }));
    first.socket.send(JSON.stringify({ type: 'settings-change', key: 'sessionsPerProject', value: 5 }));
    await expect.poll(() => latest(first)).toEqual({ type: 'settings', settings: pageDefaults, settingsPicked: ['keyOfANewerBuild', 'sessionsPerProject'] });
    expect(JSON.parse(fs.readFileSync(settingsFile(), 'utf8'))).toEqual({ keyOfANewerBuild: 1, sessionsPerProject: 5 });
    first.socket.send(JSON.stringify({ type: 'settings-change', key: 'sessionsPerProject' }));
    await expect.poll(() => latest(first)).toEqual({ type: 'settings', settings: pageDefaults, settingsPicked: ['keyOfANewerBuild'] });
    expect(JSON.parse(fs.readFileSync(settingsFile(), 'utf8'))).toEqual({ keyOfANewerBuild: 1 });

    first.socket.send(JSON.stringify({ type: 'settings-change', key: 'defaultShell', value: 'cmd' }));
    await expect.poll(() => latest(first)).toMatchObject({ settings: { defaultShell: 'cmd' } });
    first.socket.send(JSON.stringify({ type: 'settings-change', key: 'defaultShell' }));
    await expect.poll(() => latest(first)).toMatchObject({ type: 'settings', settings: pageDefaults });
    first.socket.send(JSON.stringify({ type: 'settings-change', key: 'defaultModel', value: 'claude-haiku-5-5' }));
    first.socket.send(JSON.stringify({ type: 'settings-change', key: 'defaultEffort', value: 'last-used' }));
    await expect.poll(() => latest(first)).toMatchObject({ settings: { defaultModel: 'claude-haiku-5-5', defaultEffort: 'last-used' } });
    first.socket.send(JSON.stringify({ type: 'settings-change', key: 'defaultModel' }));
    first.socket.send(JSON.stringify({ type: 'settings-change', key: 'defaultEffort' }));
    await expect.poll(() => latest(first)).toEqual({ type: 'settings', settings: pageDefaults, settingsPicked: ['keyOfANewerBuild'] });
    expect(JSON.parse(fs.readFileSync(settingsFile(), 'utf8'))).toEqual({ keyOfANewerBuild: 1 });
    expect(first.socket.readyState).toBe(WebSocket.OPEN);

    const third = openSocket(port, good(port));
    await third.next('snapshot');
    third.socket.send(JSON.stringify({ type: 'settings-change', key: 'port', value: 51000 }));
    await expect.poll(() => third.socket.readyState).toBe(WebSocket.CLOSED);
    expect(JSON.parse(fs.readFileSync(settingsFile(), 'utf8'))).toEqual({ keyOfANewerBuild: 1 });
  });

  test('an Extension switch writes its off key, a layout Reset removes its key, and the restart, the index rebuild, and the update reach their parts', async () => {
    const restarts: string[] = [];
    let rebuilds = 0;
    let updates = 0;
    extra = { restart: (part) => restarts.push(part), rebuildIndex: () => rebuilds++, update: () => updates++ };
    fs.writeFileSync(settingsFile(), JSON.stringify({ statusLine: ['status-line.model'] }));
    const { port } = await start();
    const client = openSocket(port, good(port));
    await client.next('snapshot');

    client.socket.send(JSON.stringify({ type: 'settings-change', key: 'extensions', value: { stats: false } }));
    client.socket.send(JSON.stringify({ type: 'settings-change', key: 'statusLine' }));
    await expect.poll(() => JSON.parse(fs.readFileSync(settingsFile(), 'utf8'))).toEqual({ extensions: { stats: false } });

    client.socket.send(JSON.stringify({ type: 'restart', parts: ['window', 'server'] }));
    client.socket.send(JSON.stringify({ type: 'search-rebuild' }));
    client.socket.send(JSON.stringify({ type: 'build-update' }));
    await expect.poll(() => [restarts, rebuilds, updates]).toEqual([['window', 'server'], 1, 1]);
  });

  test('the snapshot has the Builds list; Apply and Roll back go to the Session host one at a time, and each UI sees the request run, its result, and each change of builds', async () => {
    const row = (number: number, current: boolean) => ({ number, time: '2026-11-01T10:00:00.000Z', branch: 'master', commit: 'abc', uncommitted: false, state: 'good' as const, current, lastGood: current });
    builds.list = { builds: [row(2, false), row(1, true)], last: null };
    builds.requests = [];
    builds.answers = [];
    const { port } = await start();
    const first = openSocket(port, good(port));
    const second = openSocket(port, good(port));
    expect(((await first.next('snapshot')) as Snapshot).builds).toEqual({ ...builds.list, running: null });
    await second.next('snapshot');
    const latest = (client: { messages: ServerMessage[] }): unknown => client.messages.findLast((m) => m.type === 'builds');

    first.socket.send(JSON.stringify({ type: 'build-apply', build: 2 }));
    await expect.poll(() => latest(second)).toEqual({ type: 'builds', builds: { ...builds.list, running: 2 } });
    first.socket.send(JSON.stringify({ type: 'build-roll-back' }));
    first.socket.send(JSON.stringify({ type: 'draft-load', owner: 'tab:none' }));
    await first.next('draft');
    const result = { build: 2, ok: true, running: 2, parts: ['server' as const], error: null, log: '', time: '2026-11-01T11:00:00.000Z' };
    builds.list = { builds: [row(2, true), row(1, false)], last: result };
    builds.answers[0]?.();
    await expect.poll(() => latest(first)).toEqual({ type: 'builds', builds: { ...builds.list, running: null } });
    expect(builds.requests).toEqual([{ __host: 'apply', build: 2 }]);

    second.socket.send(JSON.stringify({ type: 'build-roll-back' }));
    await expect.poll(() => latest(first)).toEqual({ type: 'builds', builds: { ...builds.list, running: 'roll-back' } });
    expect(builds.requests).toEqual([{ __host: 'apply', build: 2 }, { __host: 'roll-back' }]);

    builds.list = { builds: [row(3, false), ...builds.list.builds], last: result };
    for (const listener of builds.listeners) listener();
    await expect.poll(() => latest(second)).toEqual({ type: 'builds', builds: { ...builds.list, running: 'roll-back' } });
  });

  test('a hand edit of settings.json goes to the page settings of each UI at once', async () => {
    const { port } = await start();
    const client = openSocket(port, good(port));
    await client.next('snapshot');

    fs.writeFileSync(settingsFile(), JSON.stringify({ showArchived: true }));

    await expect.poll(() => client.messages.findLast((m) => m.type === 'settings')).toEqual({ type: 'settings', settings: { ...pageDefaults, showArchived: true }, settingsPicked: ['showArchived'] });
  });

  test('a hand edit of the zoom in settings.json goes to the UI at once', async () => {
    const { port } = await start();
    const client = openSocket(port, good(port));
    await client.next('snapshot');

    fs.writeFileSync(settingsFile(), JSON.stringify({ zoom: 67 }));

    await expect.poll(() => client.messages.findLast((m) => m.type === 'zoom')).toEqual({ type: 'zoom', zoom: 67 });
  });

  test('the snapshot names the Extensions that settings.json turns off', async () => {
    fs.writeFileSync(settingsFile(), JSON.stringify({ extensions: { sample: false, stats: true } }));
    const { port } = await start();

    expect((await snapshotOf(port)).extensionsOff).toEqual(['sample']);
  });

  test('closes the WebSocket of a message that fails its schema', async () => {
    const { port } = await start();
    const client = openSocket(port, good(port));
    await client.next('snapshot');

    client.socket.send(JSON.stringify({ type: 'send-prompt' }));
    const code = await new Promise((resolve) => client.socket.on('close', resolve));

    expect(code).toBe(1008);
  });

  test('the find-hits message gives the UI the hits of one Session in transcript order, for Find in page', async () => {
    const sessionId = '5e55a0f1-0000-4000-8000-000000000003';
    const fixtures = path.join(repo, 'test', 'fixtures', 'transcripts', 'search');
    const project = path.join(tmp, 'claude', 'projects', 'C--work-cache');
    fs.mkdirSync(project, { recursive: true });
    fs.copyFileSync(path.join(fixtures, 'find.jsonl'), path.join(project, `${sessionId}.jsonl`));
    fs.cpSync(path.join(fixtures, 'find'), path.join(project, sessionId), { recursive: true });
    sessions = memoryList([{ sessionId, file: path.join(project, `${sessionId}.jsonl`), name: 'Made up', project: { path: 'C:\work\cache', name: 'cache', folderGone: false }, folder: 'C:\work\cache', worktree: null, origin: 'cli', device: null, created: null, lastActivity: null, length: 7, link: null }]);
    const { port } = await start();
    await expect.poll(() => search?.progress().building).toBe(false);
    const client = openSocket(port, good(port));
    await client.next('snapshot');

    client.socket.send(JSON.stringify({ type: 'chat-open', chat: 3, sessionId }));
    await client.next('chat');
    client.socket.send(JSON.stringify({ type: 'find-hits', id: 7, chat: 3, query: 'clock' }));

    expect(await client.next('hits')).toEqual({
      type: 'hits',
      id: 7,
      hits: [
        { target: 'r1#0', row: 'turn-p1', mark: 'reply-turn-p1' },
        { target: 'r2#0', row: 'side-p2', mark: 'reply-turn-p2' },
        { target: 'f1-tr1', row: 'turn-p3', mark: 'toolu_13' },
      ],
    });
  });

  test('closes the WebSocket of a find-hits message with no chat', async () => {
    const { port } = await start();
    const client = openSocket(port, good(port));
    await client.next('snapshot');

    client.socket.send(JSON.stringify({ type: 'find-hits', id: 1, query: 'clock' }));
    const code = await new Promise((resolve) => client.socket.on('close', resolve));

    expect(code).toBe(1008);
  });
});

describe('a remote window through the device listener', () => {
  let deviceStore: SideStore | null = null;

  async function linkedDevices(): Promise<Devices> {
    deviceStore = openSideStore(path.join(tmp, 'device-store'), migrations);
    const deviceSettings = { ...defaultSettings, devicePort: 0, devices: { ...defaultSettings.devices, enabled: true, name: 'desk-pc' } };
    const devices = openDevices({ dataDir: path.join(tmp, 'device-data'), home: path.join(tmp, 'home'), db: deviceStore.db, settings: { current: () => deviceSettings, subscribe: () => () => {} }, tailscale: fakeTailscale(), hostName: 'desk-pc', log: () => {}, protect: () => {} });
    await vi.waitFor(() => expect(devices.link().state).toBe('on'));
    return devices;
  }

  test('two PCs pair over 127.0.0.1 with the device messages, and the ticket URL opens a remote socket with the Session list', async () => {
    const home = await linkedDevices();
    const viewerStore = openSideStore(path.join(tmp, 'viewer-store'), migrations);
    const viewerSettings = { ...defaultSettings, devicePort: 0, devices: { ...defaultSettings.devices, enabled: true, name: 'travel-laptop' } };
    const viewer = openDevices({ dataDir: path.join(tmp, 'viewer-data'), home: path.join(tmp, 'home'), db: viewerStore.db, settings: { current: () => viewerSettings, subscribe: () => () => {} }, tailscale: fakeTailscale(), hostName: 'travel-laptop', log: () => {}, protect: () => {} });
    try {
      await vi.waitFor(() => expect(viewer.link().state).toBe('on'));
      extra = { devices: home };
      sessions = memoryList([{ sessionId: 's1', file: path.join(tmp, 'claude', 's1.jsonl'), name: 'Fix the build', project: { path: 'C:\\work\\demo', name: 'demo', folderGone: false }, folder: 'C:\\work\\demo', worktree: null, origin: 'harness', device: null, created: null, lastActivity: null, length: 1, link: null }]);
      const engine = await start();
      const local = openSocket(engine.port, good(engine.port));
      await local.next('snapshot');
      local.socket.send(JSON.stringify({ type: 'device-pair-offer', id: 1, kind: 'pc' }));
      await vi.waitFor(() => expect(local.messages.some((message) => message.type === 'devices' && message.offer !== null)).toBe(true));
      const offer = local.messages.findLast((message) => message.type === 'devices' && message.offer !== null);
      const code = offer?.type === 'devices' ? (offer.offer?.code ?? '') : '';
      expect(code).toMatch(/^[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}$/);
      const viewerMessages = createDeviceMessages({ devices: viewer, settings: { current: () => viewerSettings, change: () => true } });
      const answers: ServerMessage[] = [];
      await viewerMessages.handle({ type: 'device-pair-join', id: 2, origin: home.origin() ?? '', code }, (message) => answers.push(message), { enginePort: 47999 });
      expect(answers.at(-1)).toEqual({ type: 'device-result', id: 2, error: null });
      await viewerMessages.handle({ type: 'device-ticket', id: 3, device: home.identity().deviceId, view: 'session', session: 's1' }, (message) => answers.push(message), { enginePort: 47999 });
      const result = answers.at(-1);
      const url = result?.type === 'device-ticket-result' ? (result.url ?? '') : '';
      const entered = await fetch(url, { redirect: 'manual' });
      expect([entered.status, entered.headers.get('location')]).toEqual([303, `/?remote=1&window=remote%3A${viewer.identity().deviceId}%3As-s1&view=session&session=s1`]);
      const cookie = (entered.headers.get('set-cookie') ?? '').split(';')[0] ?? '';
      const page = await fetch(new URL('/', url), { headers: { cookie } });
      expect(page.headers.get('content-security-policy')).toContain('frame-ancestors http://127.0.0.1:47999');
      const socket = new WebSocket(`${new URL('/ws/s-s1', url).toString().replace('http:', 'ws:')}`, { headers: { cookie } });
      const messages: ServerMessage[] = [];
      socket.on('message', (data) => messages.push(JSON.parse(String(data)) as ServerMessage));
      await vi.waitFor(() => expect(messages.some((message) => message.type === 'snapshot')).toBe(true));
      const snapshot = messages.find((message) => message.type === 'snapshot') as Snapshot;
      expect(snapshot.sessions.map((session) => session.sessionId)).toEqual(['s1']);
      expect(snapshot.remote?.viewer).toBe(viewer.identity().deviceId);
      socket.close();
      local.socket.close();
    } finally {
      await viewer.close();
      viewerStore.close();
      await home.close();
      deviceStore?.close();
    }
  });

  test('a paired PC gets a ticket, enters once, reads the Session list, and the gate refuses each share that is off', async () => {
    const devices = await linkedDevices();
    try {
      const tabStore = openTabs(deviceStore?.db ?? (null as never));
      const windowIds = new Set<string>();
      extra = { devices, tabs: { ...tabStore, window: (id: string) => (windowIds.add(id), tabStore.window(id)) } };
      sessions = memoryList([{ sessionId: 's1', file: path.join(tmp, 'claude', 's1.jsonl'), name: 'Fix the build', project: { path: 'C:\\work\\demo', name: 'demo', folderGone: false }, folder: 'C:\\work\\demo', worktree: null, origin: 'harness', device: null, created: null, lastActivity: null, length: 1, link: null }]);
      await start();
      const port = devices.port() ?? 0;
      const viewer = loadIdentity(path.join(tmp, 'viewer'), () => {});
      devices.trust.pair({ deviceId: viewer.deviceId, name: 'travel-laptop', kind: 'pc', icon: 'laptop', publicKey: viewer.publicKey, origin: 'https://travel-laptop.demo-net.ts.net:47811' }, Date.now());
      const signer = createSigner({ identity: viewer, trust: { trusted: () => null } });
      const home = { deviceId: devices.identity().deviceId, origin: devices.origin() };
      const ticketOf = async (body: unknown) => (await signer.signedFetch(home, 'POST', '/device/ticket', body)).json() as Promise<{ ticket: string; window: string; error?: string }>;
      expect(await (await fetch(`http://127.0.0.1:${port}/device/ticket`, { method: 'POST', body: '{}' })).status).toBe(401);
      expect((await ticketOf({ window: 'main', hostOrigin: 'https://evil.example' })).error).toBeDefined();
      const first = await ticketOf({ window: 'main', hostOrigin: null });
      expect(first.window).toBe(`remote:${viewer.deviceId}:main`);
      const enter = (ticket: string, next: string, cookie?: string) => fetch(`http://127.0.0.1:${port}/device/enter?ticket=${ticket}&next=${encodeURIComponent(next)}`, { redirect: 'manual', headers: cookie === undefined ? {} : { cookie } });
      const entered = await enter(first.ticket, '/?remote=1');
      expect([entered.status, entered.headers.get('location')]).toEqual([303, '/?remote=1']);
      const cookie = (entered.headers.get('set-cookie') ?? '').split(';')[0] ?? '';
      expect(cookie).toMatch(/^harness_remote=[A-Za-z0-9_-]{43}$/);
      expect((await enter(first.ticket, '/')).status).toBe(403);
      const kept = await enter((await ticketOf({ window: 'other', hostOrigin: null })).ticket, '/', cookie);
      expect([kept.status, kept.headers.get('set-cookie')]).toEqual([303, null]);
      expect((await enter((await ticketOf({ window: 'main', hostOrigin: null })).ticket, '//evil.example/')).status).toBe(400);
      expect((await fetch(`http://127.0.0.1:${port}/`)).status).toBe(401);
      const page = await fetch(`http://127.0.0.1:${port}/`, { headers: { cookie } });
      expect([page.status, page.headers.get('content-security-policy')]).toEqual([200, expect.stringContaining("connect-src 'self'; frame-src https://travel-laptop.demo-net.ts.net:47811; base-uri 'none'; form-action 'none'; frame-ancestors 'none'")]);

      const upgradeStatus = (wsPath: string) =>
        new Promise<number>((resolve) => {
          const socket = new WebSocket(`ws://127.0.0.1:${port}${wsPath}`, { headers: { cookie } });
          socket.on('unexpected-response', (req, res) => {
            resolve(res.statusCode ?? 0);
            req.destroy();
          });
          socket.on('open', () => {
            resolve(101);
            socket.close();
          });
          socket.on('error', () => resolve(-1));
        });
      expect(await Promise.all(['/ws', '/ws/', '/ws/a:b', '/ws/a/b', `/ws/${'x'.repeat(81)}`].map(upgradeStatus))).toEqual([400, 400, 400, 400, 400]);
      type Remote = { socket: WebSocket; messages: ServerMessage[]; closed: Promise<number> };
      const open = async (name: string): Promise<Remote> => {
        const socket = new WebSocket(`ws://127.0.0.1:${port}/ws/${name}?window=main`, { headers: { cookie } });
        const messages: ServerMessage[] = [];
        socket.on('message', (data) => messages.push(JSON.parse(String(data)) as ServerMessage));
        const closed = new Promise<number>((resolve) => socket.on('close', (code) => resolve(code)));
        await vi.waitFor(() => expect(messages.some((message) => message.type === 'snapshot')).toBe(true));
        return { socket, messages, closed };
      };
      let remote = await open('main');
      const other = await open('other');
      expect([...windowIds].filter((id) => id.startsWith('remote:'))).toEqual([`remote:${viewer.deviceId}:main`, `remote:${viewer.deviceId}:other`]);
      other.socket.close();
      const snapshot = remote.messages.find((message) => message.type === 'snapshot') as Snapshot;
      expect(snapshot.remote).toMatchObject({ viewer: viewer.deviceId, device: { name: 'desk-pc' } });
      expect(snapshot.sessions.length).toBeGreaterThan(0);
      expect([snapshot.windows, snapshot.presets, snapshot.builds.builds]).toEqual([[], [], []]);

      const refusedFor = async (message: unknown): Promise<string | null> => {
        const before = remote.messages.length;
        remote.socket.send(JSON.stringify(message));
        await new Promise((resolve) => setTimeout(resolve, 150));
        const refused = remote.messages.slice(before).find((item) => item.type === 'remote-refused');
        return refused?.type === 'remote-refused' ? refused.share : null;
      };
      expect(await refusedFor({ type: 'window-new' })).toBe('never');
      expect(await refusedFor({ type: 'build-update' })).toBe('never');
      const cases: Array<[string, unknown]> = [
        ['control', { type: 'stop', sessionId: 's1' }],
        ['terminal', { type: 'terminal-input', id: 't1', data: 'dir' }],
        ['git', { type: 'ext-watch', watch: 1, extension: 'git', data: 'status' }],
        ['files', { type: 'path-kind', id: 1, path: 'C:\\work\\demo' }],
        ['search', { type: 'search-rebuild' }],
        ['stats', { type: 'session-words', sessionId: 's1' }],
        ['settings', { type: 'settings-change', key: 'chatWrap', value: false }],
        ['prompts', { type: 'draft-load', owner: 's1' }],
        ['plugins', { type: 'command-definition', id: 1, name: 'review', sessionId: null, folder: null }],
        ['devices', { type: 'devices-refresh' }],
      ];
      for (const [share, message] of cases) {
        devices.trust.setShares(viewer.deviceId, { [share]: false });
        expect([share, await remote.closed]).toEqual([share, 4409]);
        remote = await open('main');
        expect(await refusedFor(message)).toBe(share);
        devices.trust.setShares(viewer.deviceId, null);
        expect(await remote.closed).toBe(4409);
        remote = await open('main');
      }
      expect(await refusedFor({ type: 'session-words', sessionId: 's1' })).toBeNull();
      expect(await refusedFor({ type: 'settings-change', key: 'extensionSettings', value: { git: { fileListMode: 'tree' } } })).toBeNull();
      await vi.waitFor(() => expect((JSON.parse(fs.readFileSync(settingsFile(), 'utf8')) as { extensionSettings?: unknown }).extensionSettings).toEqual({ git: { fileListMode: 'tree' } }));
      expect(await refusedFor({ type: 'settings-change', key: 'extensionSettings', value: { git: { fileListMode: 'tree', externalDiffTools: [{ name: 'Demo', program: 'C:\\work\\demo\\tool.exe', args: '' }] } } })).toBe('never');
      expect((await fetch(`http://127.0.0.1:${port}/token`, { headers: { cookie } })).status).toBe(403);
      devices.trust.setShares(viewer.deviceId, { files: false });
      expect(await remote.closed).toBe(4409);
      expect((await fetch(`http://127.0.0.1:${port}/path-preview?path=${encodeURIComponent('C:\\work\\demo\\shot.png')}`, { headers: { cookie } })).status).toBe(403);
      devices.trust.setShares(viewer.deviceId, null);
      remote = await open('main');
      devices.trust.setShares(viewer.deviceId, { sessions: false });
      expect(await remote.closed).toBe(4403);
      expect((await fetch(`http://127.0.0.1:${port}/`, { headers: { cookie } })).status).toBe(401);
    } finally {
      await devices.close();
      deviceStore?.close();
    }
  });

  test('a remote window with no Control reads and probes only the files of the Projects of this PC', async () => {
    const devices = await linkedDevices();
    try {
      const project = path.join(tmp, 'work', 'demo');
      fs.mkdirSync(project, { recursive: true });
      for (const folder of [project, tmp]) fs.writeFileSync(path.join(folder, 'shot.png'), 'made up');
      extra = { devices };
      sessions = memoryList([{ sessionId: 's1', file: path.join(tmp, 'claude', 's1.jsonl'), name: 'Fix the build', project: { path: project, name: 'demo', folderGone: false }, folder: project, worktree: null, origin: 'harness', device: null, created: null, lastActivity: null, length: 1, link: null }]);
      await start();
      const port = devices.port() ?? 0;
      const viewer = loadIdentity(path.join(tmp, 'viewer'), () => {});
      devices.trust.pair({ deviceId: viewer.deviceId, name: 'travel-laptop', kind: 'pc', icon: 'laptop', publicKey: viewer.publicKey, origin: 'https://travel-laptop.demo-net.ts.net:47811' }, Date.now());
      devices.trust.setShares(viewer.deviceId, { control: false });
      const signer = createSigner({ identity: viewer, trust: { trusted: () => null } });
      const { ticket } = (await (await signer.signedFetch({ deviceId: devices.identity().deviceId, origin: devices.origin() }, 'POST', '/device/ticket', { window: 'main', hostOrigin: null })).json()) as { ticket: string };
      const entered = await fetch(`http://127.0.0.1:${port}/device/enter?ticket=${ticket}&next=%2F`, { redirect: 'manual' });
      const cookie = (entered.headers.get('set-cookie') ?? '').split(';')[0] ?? '';
      const remote = openSocket(port, { cookie }, '/ws/main');
      await remote.next('snapshot');
      remote.socket.send(JSON.stringify({ type: 'path-kind', id: 1, path: tmp }));
      remote.socket.send(JSON.stringify({ type: 'path-kind', id: 2, path: project }));
      await vi.waitFor(() => expect(remote.messages).toContainEqual({ type: 'path-kind', id: 2, folder: true, there: true }));
      expect(remote.messages).toContainEqual({ type: 'remote-refused', kind: 'path-kind', share: 'files', text: 'desk-pc shares only the files of its Projects.', id: 1 });
      const preview = async (file: string) => (await fetch(`http://127.0.0.1:${port}/path-preview?path=${encodeURIComponent(file)}`, { headers: { cookie } })).status;
      expect([await preview(path.join(tmp, 'shot.png')), await preview(path.join(project, 'shot.png')), await preview(`${project}\\..\\..\\shot.png`)]).toEqual([403, 200, 403]);
      remote.socket.close();
    } finally {
      await devices.close();
      deviceStore?.close();
    }
  });

  test('a Prompt that a remote window sends again after a broken connection goes out one time, also when the engine server has restarted', async () => {
    const devices = await linkedDevices();
    try {
      const project = path.join(tmp, 'project');
      const before = '00000000-0000-4000-8000-000000000009';
      const sent: string[] = [];
      extra = { devices, sentPrompts: { parts: () => null, last: () => null, all: () => new Set([before]) } };
      queues = { all: () => ({ s1: [{ uuid: 'q1' }] }), sendNow: (_session: string, _uuid: unknown, parts: DraftPart[]) => void sent.push(draftText(parts)), takeBack: () => [], ended: () => {}, subscribe: () => () => {} } as unknown as Queues;
      sessions = memoryList([{ sessionId: 's1', file: path.join(tmp, 'claude', 's1.jsonl'), name: 'Fix the build', project: { path: project, name: 'demo', folderGone: false }, folder: project, worktree: null, origin: 'harness', device: null, created: null, lastActivity: null, length: 1, link: null }]);
      await start();
      const port = devices.port() ?? 0;
      const viewer = loadIdentity(path.join(tmp, 'viewer'), () => {});
      devices.trust.pair({ deviceId: viewer.deviceId, name: 'travel-laptop', kind: 'pc', icon: 'laptop', publicKey: viewer.publicKey, origin: 'https://travel-laptop.demo-net.ts.net:47811' }, Date.now());
      const signer = createSigner({ identity: viewer, trust: { trusted: () => null } });
      const { ticket } = (await (await signer.signedFetch({ deviceId: devices.identity().deviceId, origin: devices.origin() }, 'POST', '/device/ticket', { window: 'main', hostOrigin: null })).json()) as { ticket: string };
      const entered = await fetch(`http://127.0.0.1:${port}/device/enter?ticket=${ticket}&next=%2F`, { redirect: 'manual' });
      const cookie = (entered.headers.get('set-cookie') ?? '').split(';')[0] ?? '';
      const open = async () => {
        const remote = openSocket(port, { cookie }, '/ws/main');
        await remote.next('snapshot');
        return remote;
      };
      const first = await open();
      first.socket.send(JSON.stringify({ type: 'open-session', sessionId: 's1' }));
      await vi.waitFor(() => expect(first.messages.findLast((message) => message.type === 'tabs')?.tabs.tabs.some((tab) => tab.sessionId === 's1')).toBe(true));
      const tab = first.messages.findLast((message) => message.type === 'tabs')?.tabs.active;
      const prompt = (id: string, held: string, text: string) => ({ type: 'send-prompt', tab, id, draft: { parts: [{ kind: 'text', text }], cursor: 0 }, held });
      const one = prompt('00000000-0000-4000-8000-000000000001', 'page:1', 'Fix the build');
      first.socket.send(JSON.stringify(one));
      first.socket.send(JSON.stringify({ type: 'ping' }));
      await vi.waitFor(() => expect(first.messages).toContainEqual({ type: 'pong', now: expect.any(Number) as number }));
      first.socket.terminate();
      const second = await open();
      second.socket.send(JSON.stringify({ ...one, again: true }));
      second.socket.send(JSON.stringify({ ...prompt(before, 'page:2', 'Went out before the restart'), again: true }));
      await vi.waitFor(() => expect(second.messages.filter((message) => message.type === 'got')).toEqual(expect.arrayContaining([{ type: 'got', held: 'page:1' }, { type: 'got', held: 'page:2' }])), { timeout: 5000 });
      second.socket.send(JSON.stringify({ ...one, again: true }));
      await vi.waitFor(() => expect(second.messages.filter((message) => message.type === 'got')).toHaveLength(3));
      expect(sent).toEqual(['Fix the build']);
      second.socket.close();
    } finally {
      await devices.close();
      deviceStore?.close();
    }
  });
});

describe('a channel between two PCs', () => {
  const phoneId = 'aaaaaaaa-0000-4000-8000-00000000000f';
  const closers: Array<() => unknown> = [];

  afterEach(async () => {
    for (const close of closers.splice(0).reverse()) await close();
  });

  async function pc(name: string): Promise<Devices> {
    const side = openSideStore(path.join(tmp, `${name}-store`), migrations);
    const own = { ...defaultSettings, devicePort: 0, devices: { ...defaultSettings.devices, enabled: true, name } };
    const devices = openDevices({ dataDir: path.join(tmp, `${name}-data`), home: path.join(tmp, 'home'), db: side.db, settings: { current: () => own, subscribe: () => () => {} }, tailscale: fakeTailscale(), hostName: name, log: () => {}, protect: () => {} });
    closers.push(() => side.close(), () => devices.close());
    await vi.waitFor(() => expect(devices.link().state).toBe('on'));
    return devices;
  }

  async function pair(count = 1) {
    const home = await pc('desk-pc');
    const viewer = await pc('travel-laptop');
    home.trust.pair(viewer.card(), Date.now());
    viewer.trust.pair(home.card(), Date.now());
    const agentCalls: unknown[] = [];
    extra = { devices: home, agentCall: async (call) => (agentCalls.push(call), call.tool === 'turn_state' ? new Promise(() => {}) : { text: 'made up', error: false }) };
    sessions = memoryList(Array.from({ length: count }, (_item, index) => ({ sessionId: `s${index + 1}`, file: path.join(tmp, 'claude', `s${index + 1}.jsonl`), name: 'Fix the build', project: { path: 'C:\\work\\demo', name: 'demo', folderGone: false }, folder: 'C:\\work\\demo', worktree: null, origin: 'harness', device: null, created: null, lastActivity: null, length: 1, link: null })));
    const engine = await start();
    const homeId = home.identity().deviceId;
    const viewerId = viewer.identity().deviceId;
    const openAt = (waits: NonNullable<Parameters<typeof openChannels>[0]['waits']> = {}, device: string | null = null) => {
      const channels = openChannels({ devices: viewer, waits });
      closers.push(channels.closeAll);
      const channel = channels.open(homeId, 'main', device);
      const messages: ServerMessage[] = [];
      const states: Array<[string, string | null]> = [];
      channel.subscribe((message) => messages.push(message));
      channel.onState((state, error) => states.push([state, error]));
      return { channel, messages, states };
    };
    return { home, viewer, homeId, viewerId, engine, agentCalls, openAt };
  }

  const rename: ClientMessage = { type: 'session-rename', sessionId: 'gone', name: 'New name' };

  test('a channel carries a command and a watch and brings only the answers back, with no snapshot, no Tab, and no sign that somebody looks', async () => {
    const { engine, openAt } = await pair(1000);
    const before = seenCalls.length;
    const { channel, messages, states } = openAt();
    expect(channel.state()).toBe('closed');
    channel.send({ type: 'ext-watch', watch: 1, extension: 'sample', data: 'count' });
    channel.send({ type: 'ext-call', call: 2, extension: 'sample', action: 'bump', input: { by: 2 } });
    channel.send(rename);
    await vi.waitFor(() => expect(messages).toContainEqual({ type: 'session-rename-result', sessionId: 'gone', error: expect.any(String) }));
    await vi.waitFor(() => expect(messages).toContainEqual({ type: 'ext-data', watch: 1, value: 2 }));
    expect(messages).toContainEqual({ type: 'ext-result', call: 2, output: { count: 2 } });
    expect(states).toEqual([['on', null]]);
    engine.notice('gone', 'The model name is wrong.');
    engine.notice('other', 'Not for this window.');
    await vi.waitFor(() => expect(messages).toContainEqual({ type: 'notice', sessionId: 'gone', text: 'The model name is wrong.' }));
    expect([...new Set(messages.map((message) => message.type))].sort()).toEqual(['ext-data', 'ext-result', 'notice', 'session-rename-result']);
    expect(messages.filter((message) => message.type === 'notice')).toHaveLength(1);
    expect(seenCalls.slice(before)).toEqual([]);
    expect(store?.db.prepare("SELECT COUNT(*) AS n FROM tab_windows WHERE id LIKE 'remote:%'").get()?.n).toBe(0);
    expect(JSON.stringify(messages).length).toBeLessThan(2000);
  });

  test('the home PC checks each command of a channel again: its shares, the kinds that travel, and the tool of an agent', async () => {
    const { home, viewerId, agentCalls, openAt } = await pair();
    const { channel, messages } = openAt();
    const caller = { sessionId: 's9', name: 'Fix the build', device: 'travel-laptop', mode: 'default', fromTool: false };
    const agent = (id: number, tool: string): ClientMessage => ({ type: 'agent-call', id, tool, input: {}, caller });
    const refused = () => messages.flatMap((message) => (message.type === 'remote-refused' ? [message] : []));
    channel.send(agent(1, 'find_sessions'));
    channel.send(agent(2, 'press_prompt'));
    channel.send(agent(3, 'made_up'));
    channel.send({ type: 'open-session', sessionId: 's1' });
    channel.send({ type: 'build-update' });
    await vi.waitFor(() => expect(refused().map((message) => message.kind)).toEqual(['agent-call', 'agent-call', 'open-session', 'build-update']));
    await vi.waitFor(() => expect(messages).toContainEqual({ type: 'agent-call-result', id: 1, text: 'made up', error: false }));
    expect(messages.filter((message) => message.type === 'agent-call-result' && message.error)).toHaveLength(2);
    expect(agentCalls).toEqual([{ tool: 'find_sessions', input: {}, caller, deviceId: viewerId }]);
    home.trust.setShares(viewerId, { control: false, agents: false });
    await vi.waitFor(() => expect(channel.state()).toBe('failed'));
    expect(channel.error()).toBe('desk-pc changed what it shares. Try again.');
    messages.length = 0;
    channel.send(rename);
    channel.send(agent(4, 'find_sessions'));
    await vi.waitFor(() => expect(refused().map((message) => message.text)).toEqual(['desk-pc does not share Control with this Device.', 'desk-pc does not share Agents with this Device.']));
    expect(agentCalls).toHaveLength(1);
    home.trust.setShares(viewerId, { sessions: false });
    await vi.waitFor(() => expect(channel.state()).toBe('failed'));
    channel.send(rename);
    await vi.waitFor(() => expect(channel.error()).toBe('desk-pc does not share its Sessions with this Device.'));
  });

  test('a channel waits for a PC whose Harness still starts, and gives no reason on the way', async () => {
    const { home, openAt } = await pair(1000);
    const fallback = home.routes.fallback();
    home.routes.setFallback(null);
    const { channel, messages, states } = openAt();
    channel.send({ type: 'ext-watch', watch: 1, extension: 'sample', data: 'count' });
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(channel.state()).toBe('connecting');
    home.routes.setFallback(fallback);
    await vi.waitFor(() => expect(messages).toContainEqual({ type: 'ext-data', watch: 1, value: expect.any(Number) }));
    expect(states).toEqual([['on', null]]);
    home.routes.setFallback(null);
    const late = openAt({ open: 600 });
    late.channel.send({ type: 'ext-watch', watch: 1, extension: 'sample', data: 'count' });
    await vi.waitFor(() => expect(late.states).toEqual([['failed', 'desk-pc does not answer. It is off, asleep, or not connected.']]), { timeout: 3000 });
  });

  test('the call of an agent brings its text back over the channel, and a share that is off or an input that is wrong ends it with the reason', async () => {
    const { home, viewer, homeId, viewerId, agentCalls } = await pair();
    const channels = openChannels({ devices: viewer });
    closers.push(channels.closeAll);
    const calls = createAgentCalls(channels);
    const caller = { sessionId: 's9', name: 'Fix the build', device: viewerId, deviceName: 'travel-laptop', mode: 'default', admin: true, fromTool: false };
    expect(await calls.call(homeId, 'find_sessions', { query: 'build' }, caller)).toEqual({ text: 'made up', error: false });
    expect(agentCalls).toEqual([expect.objectContaining({ caller: expect.objectContaining({ sessionId: 's9', admin: true }) })]);
    expect(await calls.call(homeId, 'new_session', { prompt: 'x', folder: '\\\\server\\share' }, caller)).toEqual({ text: expect.any(String), error: true });
    home.trust.setShares(viewerId, { agents: false });
    expect(await calls.call(homeId, 'find_sessions', { query: 'build' }, caller)).toEqual({ text: expect.stringContaining('desk-pc'), error: true, lost: true });
    expect(agentCalls).toHaveLength(1);
    calls.close();
  });

  test('a Prompt over a channel for a folder that is not trusted starts nothing and says so, and no question opens on the home PC', async () => {
    const { openAt } = await pair();
    const project = path.join(tmp, 'work', 'demo');
    fs.mkdirSync(path.join(project, '.claude'), { recursive: true });
    fs.writeFileSync(path.join(project, '.claude', 'settings.json'), '{}');
    const listed = sessions.get('s1');
    if (listed !== undefined) Object.assign(listed, { folder: project, project: { path: project, name: 'demo', folderGone: false } });
    const started = spawnedArgs.length;
    const { channel, messages } = openAt();
    channel.send({ type: 'session-send', id: 3, sessionId: 's1', text: 'Run the tests' });
    await vi.waitFor(() => expect(messages).toContainEqual({ type: 'session-action-result', id: 3, error: expect.stringMatching(/^The folder .*demo is not trusted yet\. Open this Session on desk-pc and trust the folder there\.$/) }));
    expect(spawnedArgs).toHaveLength(started);
  });

  test('a Fork with a Prompt over a channel in a folder that is not trusted keeps the Prompt in the Draft of the Fork and says so, and no question opens on the home PC', async () => {
    const { engine, openAt } = await pair();
    const folder = path.join(tmp, 'work', 'demo');
    fs.mkdirSync(path.join(folder, '.claude'), { recursive: true });
    fs.writeFileSync(path.join(folder, '.claude', 'settings.json'), '{}');
    const project = path.join(tmp, 'claude', 'projects', folder.replace(/[^a-zA-Z0-9]/g, '-'));
    fs.mkdirSync(project, { recursive: true });
    const id = '5e55a0f1-0000-4000-8000-0000000000d1';
    const file = path.join(project, `${id}.jsonl`);
    const base = { isSidechain: false, entrypoint: 'cli', cwd: folder, sessionId: id, timestamp: '2026-10-05T10:00:00.000Z' };
    fs.writeFileSync(file, [
      { ...base, type: 'user', uuid: 'f1', parentUuid: null, message: { role: 'user', content: 'The made-up start.' }, origin: { kind: 'human' } },
      { ...base, type: 'assistant', uuid: 'f2', parentUuid: 'f1', message: { id: 'msg_f2', role: 'assistant', content: [{ type: 'text', text: 'Started.' }], stop_reason: 'end_turn' } },
    ].map((item) => `${JSON.stringify(item)}\n`).join(''));
    const listed = sessions.get('s1');
    if (listed !== undefined) Object.assign(listed, { sessionId: id, file, folder, project: { path: folder, name: 'demo', folderGone: false } });
    const started = spawnedArgs.length;
    const { channel, messages } = openAt();
    channel.send({ type: 'fork', id: 4, source: id, start: { kind: 'end' }, tab: 'none', prompt: 'Go on in the Fork.' });
    await vi.waitFor(() => expect(messages).toContainEqual({ type: 'fork-result', id: 4, sessionId: expect.any(String), error: null }), 10_000);
    await vi.waitFor(() => expect(messages).toContainEqual({ type: 'notice', sessionId: id, text: expect.stringMatching(/^The folder .*demo is not trusted yet\. Open this Session on desk-pc and trust the folder there\./) }));
    expect((await snapshotOf(engine.port)).asks).toEqual({});
    const fork = messages.find((message) => message.type === 'fork-result');
    expect(await draftOf(engine.port, (fork?.type === 'fork-result' ? fork.sessionId : null) ?? '')).toMatchObject({ parts: [{ kind: 'text', text: 'Go on in the Fork.' }] });
    expect(spawnedArgs).toHaveLength(started);
  });

  test('a command that a share lets through brings its answer back, also when the Device has no other share', async () => {
    const { home, viewerId, openAt } = await pair();
    home.trust.setShares(viewerId, { control: false });
    const { channel, messages } = openAt();
    channel.send({ type: 'draft-add', id: 5, sessionId: 's1', parts: [{ kind: 'text', text: 'Fix the build' }] });
    await vi.waitFor(() => expect(messages).toContainEqual({ type: 'session-action-result', id: 5, error: null }));
  });

  test('a phone that looks at this PC gets over the channel only what both Devices may do', async () => {
    const { home, viewerId, openAt } = await pair();
    const { channel, messages } = openAt({}, phoneId);
    channel.send(rename);
    await vi.waitFor(() => expect(channel.error()).toBe('desk-pc refused the connection: The Device is not trusted here.'));
    const phone = loadIdentity(path.join(tmp, 'phone'), () => {});
    home.trust.pair({ deviceId: phoneId, name: 'pocket-phone', kind: 'phone', icon: 'phone', publicKey: phone.publicKey, origin: null }, Date.now());
    home.trust.setShares(phoneId, { control: false });
    channel.send(rename);
    await vi.waitFor(() => expect(messages).toContainEqual(expect.objectContaining({ type: 'remote-refused', kind: 'session-rename', share: 'control' })));
    home.trust.setShares(phoneId, null);
    await vi.waitFor(() => expect(channel.state()).toBe('failed'));
    channel.send(rename);
    await vi.waitFor(() => expect(messages).toContainEqual(expect.objectContaining({ type: 'session-rename-result' })));
    expect(home.online(phoneId)).toBe(false);
    home.trust.setShares(viewerId, { control: false });
    await vi.waitFor(() => expect(channel.state()).toBe('failed'));
    messages.length = 0;
    channel.send(rename);
    await vi.waitFor(() => expect(messages).toContainEqual(expect.objectContaining({ type: 'remote-refused', kind: 'session-rename', share: 'control' })));
  });

  test('an agent call that gets no answer does not hold the connection for good', async () => {
    const { openAt } = await pair();
    const { channel } = openAt({ idle: 80 });
    channel.send({ type: 'agent-call', id: 1, tool: 'turn_state', input: {}, caller: { sessionId: 's9', name: null, device: 'travel-laptop', mode: 'default', fromTool: false } });
    await vi.waitFor(() => expect(channel.state()).toBe('on'));
    await vi.waitFor(() => expect(channel.state()).toBe('closed'), 2_000);
  });

  test('each way to end gives a plain text and ends the open agent calls, and a channel with nothing open goes to sleep', async () => {
    const { home, viewer, homeId, openAt } = await pair();
    const slow = openAt();
    slow.channel.send(rename);
    await vi.waitFor(() => expect(slow.channel.state()).toBe('on'));
    const sleepy = openAt({ idle: 80 });
    sleepy.channel.send(rename);
    await vi.waitFor(() => expect(sleepy.states).toEqual([['on', null]]));
    await vi.waitFor(() => expect(sleepy.channel.state()).toBe('closed'));
    expect(sleepy.states).toEqual([['on', null]]);
    const watching = openAt({ idle: 80 });
    watching.channel.send({ type: 'ext-watch', watch: 1, extension: 'sample', data: 'count' });
    await vi.waitFor(() => expect(watching.channel.state()).toBe('on'));
    await new Promise((resolve) => setTimeout(resolve, 250));
    expect(watching.channel.state()).toBe('on');
    await home.close();
    await vi.waitFor(() => expect(slow.channel.state()).toBe('failed'));
    expect(slow.channel.error()).toBe('The connection to desk-pc ended. Try again.');
    slow.channel.send({ type: 'agent-call', id: 7, tool: 'find_sessions', input: {}, caller: { sessionId: 's9', name: null, device: 'travel-laptop', mode: 'default', fromTool: false } });
    await vi.waitFor(() => expect(slow.messages.at(-1)).toEqual({ type: 'agent-call-result', id: 7, text: 'desk-pc does not answer. It is off, asleep, or not connected.', error: true }));
    viewer.trust.setState(homeId, 'removed');
    slow.channel.send(rename);
    await vi.waitFor(() => expect(slow.channel.error()).toBe('The other PC is not paired with this PC. Pair it again on the Devices page.'));
  });
});

describe('attacks on the device door', () => {
  const opened: Array<() => Promise<void>> = [];

  afterEach(async () => {
    for (const close of opened.splice(0)) await close();
  });

  async function remoteWindow(shares: Record<string, boolean> = {}, more: Partial<EngineServerOptions> = {}) {
    const deviceStore = openSideStore(path.join(tmp, 'attack-store'), migrations);
    const deviceSettings = { ...defaultSettings, devicePort: 0, devices: { ...defaultSettings.devices, enabled: true, name: 'desk-pc' } };
    const devices = openDevices({ dataDir: path.join(tmp, 'data'), home: path.join(tmp, 'home'), db: deviceStore.db, settings: { current: () => deviceSettings, subscribe: () => () => {} }, tailscale: fakeTailscale(), hostName: 'desk-pc', log: () => {}, protect: () => {} });
    opened.push(async () => {
      await devices.close();
      deviceStore.close();
    });
    await vi.waitFor(() => expect(devices.link().state).toBe('on'));
    extra = { devices, ...more };
    const engine = await start();
    const port = devices.port() ?? 0;
    const viewer = loadIdentity(path.join(tmp, 'attack-viewer'), () => {});
    devices.trust.pair({ deviceId: viewer.deviceId, name: 'travel-laptop', kind: 'pc', icon: 'laptop', publicKey: viewer.publicKey, origin: 'https://travel-laptop.demo-net.ts.net:47811' }, Date.now());
    devices.trust.setShares(viewer.deviceId, shares);
    const signer = createSigner({ identity: viewer, trust: { trusted: () => null } });
    const home = { deviceId: devices.identity().deviceId, origin: devices.origin() };
    const { ticket } = (await (await signer.signedFetch(home, 'POST', '/device/ticket', { window: 'main', hostOrigin: null })).json()) as { ticket: string };
    const entered = await fetch(`http://127.0.0.1:${port}/device/enter?ticket=${ticket}&next=%2F`, { redirect: 'manual' });
    const cookie = (entered.headers.get('set-cookie') ?? '').split(';')[0] ?? '';
    const client = openSocket(port, { cookie }, '/ws/main');
    opened.unshift(async () => void client.socket.terminate());
    await client.next('snapshot');
    return { devices, engine, port, cookie, client, viewer };
  }

  test('a remote window with the files share writes no file outside the attachments folder', async () => {
    const remote = await remoteWindow({ control: false, terminal: false });
    remote.client.socket.send(JSON.stringify({ type: 'attach-data', id: 1, owner: '..\\..\\escaped', name: 'run.cmd', mime: 'text/plain', data: Buffer.from('echo made up').toString('base64') }));
    await remote.client.next('attached');
    expect(fs.existsSync(path.join(tmp, 'escaped'))).toBe(false);
  });

  const refusedShare = async (client: ReturnType<typeof openSocket>, message: Record<string, unknown>): Promise<string | null> => {
    const from = client.messages.length;
    client.socket.send(JSON.stringify(message));
    const found = () => client.messages.slice(from).find((item) => item.type === 'remote-refused' && item.kind === message.type);
    await vi.waitFor(() => expect(found(), JSON.stringify(message)).toBeDefined());
    const refused = found();
    return refused?.type === 'remote-refused' ? refused.share : null;
  };

  const heldBy = (client: ReturnType<typeof openSocket>, tab: string): string => client.messages.flatMap((message) => (message.type === 'tabs' ? message.tabs.tabs : [])).find((item) => item.id === tab && item.sessionId !== null)?.sessionId ?? '';

  const hello = { parts: [{ kind: 'text', text: 'Hello' }], cursor: 5 };

  test('Admin mode from another Device: only a PC that this PC shares Terminal with turns it on, for a Session of the list and for its own form, a phone can only turn it off, and each other ask changes nothing', async () => {
    sessions = memoryList([{ sessionId: 's1', file: path.join(tmp, 'claude', 's1.jsonl'), name: 'Fix the build', project: { path: 'C:\\work\\demo', name: 'demo', folderGone: false }, folder: 'C:\\work\\demo', worktree: null, origin: 'harness', device: null, created: null, lastActivity: null, length: 1, link: null }]);
    const admin = fakeAdmin();
    const late = { sessionId: 's1', text: 'Nobody approved it' };
    const remote = await remoteWindow({ terminal: false }, { adminMode: { ...admin.mode, recent: () => [late] } });
    const told = (client: ReturnType<typeof openSocket>): boolean => client.messages.some((message) => message.type === 'notice' && message.text === late.text);
    const viewerId = remote.viewer.deviceId;
    const home = { deviceId: remote.devices.identity().deviceId, origin: remote.devices.origin() };
    const ticketOf = (identity: ReturnType<typeof loadIdentity>, more: Record<string, unknown>) => createSigner({ identity, trust: { trusted: () => null } }).signedFetch(home, 'POST', '/device/ticket', { window: 'main', hostOrigin: null, ...more });
    const enter = async (identity: ReturnType<typeof loadIdentity>, name: string, more: Record<string, unknown> = {}) => {
      const { ticket } = (await (await ticketOf(identity, more)).json()) as { ticket: string };
      const entered = await fetch(`http://127.0.0.1:${remote.port}/device/enter?ticket=${ticket}&next=%2F`, { redirect: 'manual' });
      const client = openSocket(remote.port, { cookie: (entered.headers.get('set-cookie') ?? '').split(';')[0] ?? '' }, `/ws/${name}`);
      opened.unshift(async () => void client.socket.terminate());
      return { client, tab: ((await client.next('snapshot')) as Snapshot).tabs.active };
    };
    const tab = ((await remote.client.next('snapshot')) as Snapshot).tabs.active;
    const session = { type: 'admin-mode', sessionId: 's1', on: true };
    const form = { type: 'admin-mode', sessionId: null, tab, on: true };
    const start = { type: 'send-prompt', tab, admin: true, draft: hello };
    for (const message of [session, form, start]) expect(await refusedShare(remote.client, message), message.type).toBe('terminal');

    const phone = loadIdentity(path.join(tmp, 'attack-phone'), () => {});
    remote.devices.trust.pair({ deviceId: phone.deviceId, name: 'pocket-phone', kind: 'phone', icon: 'phone', publicKey: phone.publicKey, origin: null }, Date.now());
    remote.devices.trust.setShares(phone.deviceId, { terminal: true, control: true });
    const pocket = await enter(phone, 'pocket');
    expect((await ticketOf(phone, { onBehalfOf: viewerId })).status).toBe(403);
    const other = loadIdentity(path.join(tmp, 'attack-other'), () => {});
    remote.devices.trust.pair({ deviceId: other.deviceId, name: 'old-server', kind: 'pc', icon: 'laptop', publicKey: other.publicKey, origin: 'https://old-server.demo-net.ts.net:47811' }, Date.now());
    remote.devices.trust.setShares(viewerId, null);
    const behind = await enter(other, 'behind', { onBehalfOf: viewerId });
    for (const { client, tab: own } of [pocket, behind]) for (const message of [session, { ...form, tab: own }, { ...start, tab: own }]) expect(await refusedShare(client, message), message.type).toBe('never');

    const local = openSocket(remote.engine.port, good(remote.engine.port));
    opened.unshift(async () => void local.socket.terminate());
    const foreign = ((await local.next('snapshot')) as Snapshot).tabs.active;
    const laptop = await enter(remote.viewer, 'laptop');
    await vi.waitFor(() => expect(told(laptop.client)).toBe(true));
    expect([remote.client, pocket.client, behind.client].map(told)).toEqual([false, false, false]);
    for (const message of [{ ...form, tab: foreign }, { ...session, sessionId: 'made-up' }, { ...session, sessionId: `tab:${foreign}` }]) expect(await refusedShare(laptop.client, message)).toBe('sessions');
    for (const message of [{ type: 'admin-mode', sessionId: null, on: false }, { type: 'admin-log', id: 1 }]) expect(await refusedShare(laptop.client, message)).toBe('never');
    expect(admin.calls).toEqual([]);

    for (const message of [session, { ...form, tab: laptop.tab }]) laptop.client.socket.send(JSON.stringify(message));
    await vi.waitFor(() => expect(admin.calls).toEqual([['s1', true, viewerId], [`tab:${laptop.tab}`, true, viewerId]]));
    pocket.client.socket.send(JSON.stringify({ ...session, on: false }));
    await vi.waitFor(() => expect(admin.calls.at(-1)).toEqual(['s1', false, phone.deviceId]));
    laptop.client.socket.send(JSON.stringify(session));
    await vi.waitFor(() => expect(admin.calls).toHaveLength(4));
    remote.devices.trust.setState(viewerId, 'removed');
    laptop.client.socket.send(JSON.stringify({ ...session, sessionId: 's1', on: false }));
    await vi.waitFor(() => expect(laptop.client.socket.readyState).toBe(WebSocket.CLOSED));
    expect(admin.calls).toHaveLength(4);
  });

  test('a Prompt from another PC that asks for Admin mode gives it to the one Session that it starts, and the page state or the same message again gives nothing', async () => {
    const admin = fakeAdmin();
    const remote = await remoteWindow({}, { adminMode: admin.mode });
    const post = (message: unknown) => remote.client.socket.send(JSON.stringify(message));
    const first = ((await remote.client.next('snapshot')) as Snapshot).tabs.active;
    post({ type: 'tab-page-state', tab: first, state: { keepGoing: true, admin: true, adminMode: { state: 'on', since: 1 } } });
    post({ type: 'send-prompt', tab: first, draft: hello });
    await expect.poll(() => heldBy(remote.client, first)).not.toBe('');
    expect(admin.calls).toEqual([]);

    post({ type: 'tab-new-session', newTab: true });
    const tabOf = () => remote.client.messages.flatMap((message) => (message.type === 'tabs' && message.tabs.tabs.length === 2 ? [message.tabs.active] : [])).at(-1) ?? '';
    await expect.poll(tabOf).not.toBe('');
    const second = tabOf();
    const start = { type: 'send-prompt', tab: second, id: '6f1c2a90-3b4d-4e5f-8a7b-1c2d3e4f5a6b', admin: true, draft: hello };
    post(start);
    await expect.poll(() => heldBy(remote.client, second)).not.toBe('');
    const own = heldBy(remote.client, second);
    expect(admin.calls).toEqual([[own, true, remote.viewer.deviceId]]);
    await engineState(remote.client, own, 'idle');
    post(start);
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(admin.calls).toHaveLength(1);
    await engineState(remote.client, heldBy(remote.client, first), 'idle');
  });

  test('the shield of a form that runs on another PC asks nothing here: the Prompt carries it, an older or closed PC gets no Prompt, and another "Runs on" turns it off with a line', async () => {
    const admin = fakeAdmin();
    const sent: Array<Record<string, unknown>> = [];
    let gives = true;
    const window = async (_device: string, _name: string, _viewer: string | null, listener: { message(message: unknown): void }) => {
      setTimeout(() => listener.message({ type: 'snapshot', tabs: { tabs: [{ id: 'there', sessionId: null, page: null }], active: 'there', closed: [] } }), 5);
      return { send: (message: Record<string, unknown>) => void sent.push(message), close: () => {} };
    };
    const desk = await remoteWindow({}, { adminMode: admin.mode, channels: { window, open: () => ({ send: () => {}, subscribe: () => () => {}, onState: () => () => {}, close: () => {} }) } as unknown as NonNullable<EngineServerOptions['channels']>, peers: { attach: () => () => {}, bind: () => {}, older: () => false, sees: () => true, admin: () => gives } as unknown as NonNullable<EngineServerOptions['peers']> });
    const device = desk.viewer.deviceId;
    const local = openSocket(desk.engine.port, good(desk.engine.port));
    opened.unshift(async () => void local.socket.terminate());
    const tab = ((await local.next('snapshot')) as Snapshot).tabs.active;
    const post = (message: unknown) => local.socket.send(JSON.stringify(message));
    const runsOn = (away: boolean) => post({ type: 'tab-page-state', tab, page: 'new-session', state: away ? { away: { device, folder: 'D:\\code\\demo', worktreeFolder: null, extraFolders: [] } } : {} });
    const shown = () => local.messages.flatMap((message) => (message.type === 'admin-mode' ? [message.sessions[`tab:${tab}`]?.state] : [])).at(-1);
    const lines = () => local.messages.flatMap((message) => (message.type === 'notice' && message.sessionId === `tab:${tab}` ? [message.text] : []));
    const shield = { type: 'admin-mode', sessionId: null, tab, on: true };

    runsOn(true);
    post(shield);
    await vi.waitFor(() => expect(shown()).toBe('planned'));
    gives = false;
    post({ type: 'send-prompt', tab, draft: hello });
    await vi.waitFor(() => expect(lines()).toEqual([expect.stringContaining('travel-laptop does not let this PC turn on Admin mode now')]));
    expect([sent, shown()]).toEqual([[], 'planned']);

    runsOn(false);
    await vi.waitFor(() => expect(lines().at(-1)).toBe('Admin mode is off, because this Session runs on this PC now. Click the shield to turn it on here.'));
    expect(shown()).toBeUndefined();
    expect(admin.calls).toEqual([]);
    post(shield);
    await vi.waitFor(() => expect(admin.calls).toEqual([[`tab:${tab}`, true, null]]));
    runsOn(true);
    await vi.waitFor(() => expect(lines().at(-1)).toBe('Admin mode is off, because this Session runs on travel-laptop now. Click the shield to turn it on there.'));
    expect(admin.calls.at(-1)).toEqual([`tab:${tab}`, false, null]);

    gives = true;
    post(shield);
    await vi.waitFor(() => expect(shown()).toBe('planned'));
    post({ type: 'send-prompt', tab, draft: hello });
    await vi.waitFor(() => expect(sent.at(-1)).toMatchObject({ type: 'send-prompt', tab: 'there', admin: true }));
    expect(admin.calls).toHaveLength(2);
  });

  test('a remote window that opens a Session of a local Tab gets its own Tab, and the local window keeps its Tabs, does not jump, and does not come to the front', async () => {
    sessions = memoryList([{ sessionId: 's1', file: path.join(tmp, 'claude', 's1.jsonl'), name: 'Fix the build', project: { path: 'C:\\work\\demo', name: 'demo', folderGone: false }, folder: 'C:\\work\\demo', worktree: null, origin: 'harness', device: null, created: null, lastActivity: null, length: 1, link: null }]);
    const remote = await remoteWindow();
    const local = openSocket(remote.engine.port, good(remote.engine.port));
    opened.unshift(async () => void local.socket.terminate());
    await local.next('snapshot');
    const tabsOf = (client: typeof local): TabsState | undefined => client.messages.flatMap((message) => (message.type === 'tabs' ? [message.tabs] : message.type === 'snapshot' ? [message.tabs] : [])).at(-1);
    local.socket.send(JSON.stringify({ type: 'open-session', sessionId: 's1' }));
    await vi.waitFor(() => expect(tabsOf(local)?.tabs.some((tab) => tab.sessionId === 's1')).toBe(true));
    const before = tabsOf(local);
    remote.client.socket.send(JSON.stringify({ type: 'open-session', sessionId: 's1', front: true, at: 'prompt-1' }));
    remote.client.socket.send(JSON.stringify({ type: 'history', to: 'session' }));
    await vi.waitFor(() => expect(tabsOf(remote.client)?.tabs.find((tab) => tab.id === tabsOf(remote.client)?.active)?.sessionId).toBe('s1'));
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(tabsOf(local)).toEqual(before);
    expect(local.messages.filter((message) => message.type === 'window-front')).toEqual([]);
    expect(remote.client.messages).toContainEqual({ type: 'open-at', sessionId: 's1', at: 'prompt-1' });
    expect(local.messages.filter((message) => message.type === 'open-at')).toEqual([]);
  });

  test('the first Tab of a remote window shows the Session that its address names, so no New Session form comes first', async () => {
    const { port, cookie } = await remoteWindow();
    const client = openSocket(port, { cookie }, '/ws/f-a1b2c3d4e5f6?session=s1');
    opened.unshift(async () => void client.socket.terminate());
    await client.next('snapshot');
    const tabs = client.messages.find((message) => message.type === 'snapshot')?.tabs;
    expect(tabs?.tabs.map((tab) => tab.sessionId)).toEqual(['s1']);
    expect(tabs?.active).toBe(tabs?.tabs[0]?.id);
  });

  test('a file that a saved Draft names is readable for its way to another PC, another file is not, and a remote window reads neither', async () => {
    const remote = await remoteWindow();
    const local = openSocket(remote.engine.port, good(remote.engine.port));
    opened.unshift(async () => void local.socket.terminate());
    await local.next('snapshot');
    const named = path.join(tmp, 'notes.txt');
    const other = path.join(tmp, 'other.txt');
    fs.writeFileSync(named, 'made-up notes');
    fs.writeFileSync(other, 'made-up other');
    local.socket.send(JSON.stringify({ type: 'save-draft', owner: 'tab:form', draft: { parts: [{ kind: 'file', text: '', name: 'notes.txt', path: named, size: 13, mime: 'text/plain' }], cursor: 0 } }));
    local.socket.send(JSON.stringify({ type: 'draft-load', owner: 'tab:form' }));
    await local.next('draft');
    const read = async (port: number, headers: Record<string, string>, file: string): Promise<[number, string]> => {
      const answer = await fetch(`http://127.0.0.1:${port}/attachment?${new URLSearchParams({ path: file, owner: 'tab:form' }).toString()}`, { headers });
      return [answer.status, answer.status === 200 ? await answer.text() : ''];
    };
    expect(await read(remote.engine.port, good(remote.engine.port), named)).toEqual([200, 'made-up notes']);
    expect((await read(remote.engine.port, good(remote.engine.port), other))[0]).toBe(404);
    expect((await read(remote.port, { cookie: remote.cookie }, named))[1]).toBe('');
  });

  test('a remote window cannot read the device key of the PC through an attachment', async () => {
    const remote = await remoteWindow({ control: false, terminal: false });
    const keyFile = path.join(tmp, 'data', 'device-key');
    remote.client.socket.send(JSON.stringify({ type: 'attach-path', id: 2, owner: 's1', path: keyFile }));
    const answer = await Promise.race([remote.client.next('attached'), remote.client.next('remote-refused')]);
    const part = answer.type === 'attached' ? answer.part : null;
    const served = part === null ? null : await fetch(`http://127.0.0.1:${remote.port}/attachment?path=${encodeURIComponent(part.path)}`, { headers: { cookie: remote.cookie } });
    const body = served === null ? '' : await served.text();
    expect(body).not.toBe(fs.readFileSync(keyFile, 'utf8'));
  });

  function pathFixture() {
    const work = path.join(tmp, 'work');
    const outside = path.join(tmp, 'outside');
    for (const folder of [work, path.join(outside, '.claude', 'commands')]) fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(work, 'shot.png'), 'made-up image');
    fs.writeFileSync(path.join(outside, 'secret.png'), 'made-up secret');
    fs.writeFileSync(path.join(outside, '.claude', 'commands', 'review.md'), 'made-up command');
    const run = (...args: string[]): void => void execFileSync('git', args, { cwd: outside, env: gitEnv(), windowsHide: true });
    run('init', '-q', '-b', 'main');
    run('config', 'user.email', 'made-up@example.invalid');
    run('config', 'user.name', 'Made Up');
    run('add', '-A');
    run('commit', '-q', '-m', 'Add a secret');
    const sessionId = 'c4a7e000-0000-4000-8000-0000000000a1';
    const file = path.join(tmp, 'claude', 'projects', 'C--work', `${sessionId}.jsonl`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const text = `Saved \`shot.png\` and ${path.join(outside, 'secret.png')}.`;
    const lines = [
      { type: 'user', uuid: 'p1', parentUuid: null, cwd: work, message: { role: 'user', content: 'Draw.' }, origin: { kind: 'human' } },
      { type: 'assistant', uuid: 'r1', parentUuid: 'p1', cwd: work, message: { id: 'msg_1', role: 'assistant', content: [{ type: 'text', text }], stop_reason: 'end_turn' } },
    ];
    fs.writeFileSync(file, lines.map((item) => `${JSON.stringify(item)}\n`).join(''));
    sessions = memoryList([{ sessionId, file, name: 'Made up', project: { path: work, name: 'work', folderGone: false }, folder: work, worktree: null, origin: 'cli', device: null, created: null, lastActivity: null, length: 2, link: null }]);
    return { work, outside, sessionId };
  }

  test('a file of another PC opens through a shared folder of that PC, else as a read-only copy of a file that its Session names, and Explorer shows only a shared folder', async () => {
    const laptop = { id: '' };
    const kept = async (file: string) => {
      if (!file.includes('shared')) throw Object.assign(new Error('made up'), { code: 'EPERM' });
      return { size: 4, mtimeMs: 1, file: true, folder: false };
    };
    const networkFiles = createNetworkFiles({
      own: () => null,
      peers: () => [{ device: laptop.id, name: 'travel-laptop', network: { computer: 'travel-laptop', folders: [{ name: 'C', path: 'C:\\' }] }, origin: 'https://travel-laptop.demo-net.ts.net', online: true }],
      reads: { stat: kept, open: kept, read: async () => Buffer.from('far'), real: async (file) => file },
    });
    const copied: string[] = [];
    const fileCopies: FileCopies = { get: async ({ name }, session, file) => (copied.push(`${name} ${session} ${file}`), file.endsWith('.key') ? { error: 'made-up refusal' } : { path: 'C:\\temp\\harness-opened\\ab12\\list.md' }) };
    const remote = await remoteWindow({}, { networkFiles, fileCopies });
    laptop.id = remote.viewer.deviceId;
    const local = openSocket(remote.engine.port, good(remote.engine.port));
    opened.unshift(async () => void local.socket.terminate());
    await local.next('snapshot');
    asked.length = 0;
    const run = async (id: number, file: string, more: Record<string, unknown> = {}): Promise<unknown> => {
      local.socket.send(JSON.stringify({ type: 'path-action', id, action: 'open', path: file, line: null, device: laptop.id, ...more }));
      const answer = () => local.messages.find((message) => message.type === 'session-action-result' && message.id === id);
      await expect.poll(answer).toBeDefined();
      return answer();
    };
    const apart = 'travel-laptop does not share this folder with this PC';
    expect(await run(1, 'C:\\shared\\plan.md', { session: 's1' })).toEqual({ type: 'session-action-result', id: 1, error: null });
    expect(await run(2, 'C:\\private\\list.md', { session: 's1', action: 'open-in-editor' })).toEqual({ type: 'session-action-result', id: 2, error: null, note: `${apart}, so this is a read-only copy.` });
    expect(await run(3, 'C:\\private\\a.key', { session: 's1' })).toMatchObject({ error: 'made-up refusal' });
    expect(await run(4, 'C:\\private\\list.md', { session: 's1', action: 'show-in-explorer' })).toMatchObject({ error: `${apart}, or it does not answer.` });
    expect(await run(5, 'C:\\private\\list.md')).toMatchObject({ error: `${apart}, or it does not answer.` });
    expect(await run(6, '\\\\made-up-host.invalid\\C\\shared\\x.md')).toMatchObject({ error: expect.stringContaining('does not open here') });
    expect(await run(7, 'C:\\shared\\plan.md', { device: 'dddddddd-0000-4000-8000-000000000004' })).toMatchObject({ error: expect.stringContaining('does not open here') });
    expect(asked).toEqual(['shared open file \\\\travel-laptop\\C\\shared\\plan.md', 'shared open-in-editor file C:\\temp\\harness-opened\\ab12\\list.md']);
    expect(copied).toEqual(['travel-laptop s1 C:\\private\\list.md', 'travel-laptop s1 C:\\private\\a.key']);
  });

  test('the path rule: with Control, a media route gives a remote window a file that a Session names, from anywhere but a place with keys', async () => {
    const { outside, sessionId } = pathFixture();
    fs.writeFileSync(path.join(tmp, 'data', 'key.png'), 'made-up key');
    const remote = await remoteWindow();
    const get = async (route: string) => (await fetch(`http://127.0.0.1:${remote.port}${route}`, { headers: { cookie: remote.cookie } })).status;
    expect(await get(`/path-preview?path=${encodeURIComponent(path.join(outside, 'secret.png'))}`)).toBe(200);
    expect(await get(`/chat-file?session=${sessionId}&path=${encodeURIComponent(path.join(outside, 'secret.png'))}`)).toBe(200);
    expect(await get(`/path-preview?path=${encodeURIComponent(path.join(tmp, 'data', 'key.png'))}`)).toBe(403);
    expect(await get(`/chat-file?session=${sessionId}&path=${encodeURIComponent(path.join(tmp, 'data', 'key.png'))}`)).toBe(403);
  });

  test('the path rule: with no Control, a media route gives a remote window no file outside the known folders', async () => {
    const { work, outside, sessionId } = pathFixture();
    const remote = await remoteWindow({ control: false, terminal: false });
    const get = async (route: string) => (await fetch(`http://127.0.0.1:${remote.port}${route}`, { headers: { cookie: remote.cookie } })).status;
    expect(await get(`/path-preview?path=${encodeURIComponent(path.join(work, 'shot.png'))}`)).toBe(200);
    expect(await get(`/chat-file?session=${sessionId}&path=${encodeURIComponent(path.join(work, 'shot.png'))}`)).toBe(200);
    expect.soft(await get(`/path-preview?path=${encodeURIComponent(path.join(outside, 'secret.png'))}`), 'path-preview').toBe(403);
    expect.soft(await get(`/chat-file?session=${sessionId}&path=${encodeURIComponent(path.join(outside, 'secret.png'))}`), 'chat-file').toBe(403);
    expect.soft(await get(`/git-blob?folder=${encodeURIComponent(outside)}&file=secret.png`), 'git-blob file').toBe(403);
    expect.soft(await get(`/git-blob?folder=${encodeURIComponent(outside)}&rev=HEAD&path=secret.png`), 'git-blob rev').toBe(403);
    expect.soft(await get(`/path-preview?path=${encodeURIComponent(`${path.join(work, '..', 'outside', 'secret.png')}`)}`), 'path-preview with parent folders').toBe(403);
  });

  test('the path rule: a message with a path outside the known folders gets remote-refused, also with control, but control opens the folder of a new Session and attaches a file with no keys', async () => {
    const { outside, sessionId } = pathFixture();
    const remote = await remoteWindow();
    const answerOf = async (message: Record<string, unknown>, answer: string): Promise<string> => {
      const before = remote.client.messages.length;
      remote.client.socket.send(JSON.stringify(message));
      await vi.waitFor(() => expect(remote.client.messages.slice(before).some((item) => item.type === answer || item.type === 'remote-refused')).toBe(true), { timeout: 5000 });
      return remote.client.messages.slice(before).find((item) => item.type === answer || item.type === 'remote-refused')?.type ?? 'none';
    };
    const cases: Array<[Record<string, unknown>, string]> = [
      [{ type: 'path-kind', id: 11, path: path.join(outside, 'secret.png') }, 'path-kind'],
      [{ type: 'mentions', sessionId: null, folder: outside }, 'mentions'],
      [{ type: 'command-definition', id: 12, name: 'review', sessionId: null, folder: outside }, 'command-definition'],
      [{ type: 'project-settings-load', project: outside }, 'project-settings'],
      [{ type: 'attach-mention', sessionId, path: path.join(tmp, 'data', 'device-key') }, 'draft'],
      [{ type: 'ext-call', call: 13, extension: 'git', action: 'openRepo', input: { path: outside, activate: true } }, 'ext-result'],
    ];
    for (const [message, answer] of cases) expect.soft(await answerOf(message, answer), String(message.type)).toBe('remote-refused');
    expect(await answerOf({ type: 'attach-mention', sessionId, path: path.join(outside, 'secret.png') }, 'draft')).toBe('draft');
    expect(await answerOf({ type: 'folder-facts', folder: outside }, 'folder-facts')).toBe('folder-facts');
    expect(await answerOf({ type: 'folder-facts', folder: path.join(outside, '.ssh') }, 'folder-facts')).toBe('remote-refused');
  });

  test('the path rule: a UNC path from a remote window reaches no file system call, so the PC opens no SMB connection and sends no NTLM hash', async () => {
    const unc = '\\\\made-up-host.invalid\\share\\demo';
    const touched = new Set<string>();
    const isUnc = (value: unknown): boolean => typeof value === 'string' && (value.startsWith('\\\\') || value.startsWith('//'));
    const guard = (target: object, key: string, kind: string): void => {
      const methods = target as Record<string, (...args: unknown[]) => unknown>;
      const original = methods[key] as (...args: unknown[]) => unknown;
      vi.spyOn(methods, key).mockImplementation((...args: unknown[]) => {
        if (!isUnc(args[0])) return original.apply(target, args);
        touched.add(kind);
        const error = Object.assign(new Error('made-up ENOENT'), { code: 'ENOENT' });
        if (kind.startsWith('promises.')) return Promise.reject(error);
        if (kind === 'existsSync') return false;
        throw error;
      });
    };
    guard(fs, 'existsSync', 'existsSync');
    guard(fs, 'statSync', 'statSync');
    guard(fs.promises, 'stat', 'promises.stat');
    guard(fs.promises, 'readdir', 'promises.readdir');
    guard(fs.promises, 'realpath', 'promises.realpath');
    const remote = await remoteWindow();
    const probes: Array<Record<string, unknown>> = [
      { type: 'project-settings-load', project: unc },
      { type: 'mentions', sessionId: null, folder: unc },
      { type: 'folder-facts', folder: unc },
      { type: 'tab-new-session', newTab: true, folder: unc },
    ];
    for (const message of probes) {
      touched.clear();
      remote.client.socket.send(JSON.stringify(message));
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect.soft([...touched], String(message.type)).toEqual([]);
    }
    touched.clear();
    await fetch(`http://127.0.0.1:${remote.port}/git-blob?folder=${encodeURIComponent(unc)}&file=x.png`, { headers: { cookie: remote.cookie } });
    expect.soft([...touched], 'git-blob').toEqual([]);
    vi.restoreAllMocks();
  });

  test('the path rule: a git action of a remote window writes no file into a .git folder or outside the known folders, and reads no patch file outside them', async () => {
    const { work, outside } = pathFixture();
    const remote = await remoteWindow({ control: false, terminal: false, files: false });
    const answerOf = async (message: Record<string, unknown>): Promise<string> => {
      const before = remote.client.messages.length;
      remote.client.socket.send(JSON.stringify(message));
      await vi.waitFor(() => expect(remote.client.messages.slice(before).some((item) => item.type === 'ext-result' || item.type === 'remote-refused')).toBe(true), { timeout: 5000 });
      return remote.client.messages.slice(before).find((item) => item.type === 'ext-result' || item.type === 'remote-refused')?.type ?? 'none';
    };
    const call = (id: number, action: string, input: Record<string, unknown>) => ({ type: 'ext-call', call: id, extension: 'git', action, input: { repo: work, ...input } });
    const cases: Array<[string, Record<string, unknown>]> = [
      ['saveFile into .git', call(21, 'saveFile', { rev: ':', path: 'tools/run.sh', to: path.join(work, '.git', 'hooks', 'reference-transaction') })],
      ['saveFile into .GIT', call(22, 'saveFile', { rev: ':', path: 'tools/run.sh', to: path.join(work, '.GIT', 'hooks', 'post-checkout') })],
      ['patchSave outside', call(23, 'patchSave', { spec: { kind: 'index' }, paths: null, to: path.join(outside, 'run.cmd') })],
      ['patchApply file outside', call(24, 'patchApply', { file: path.join(outside, 'secret.png'), mode: 'worktree' })],
      ['patchCheck network file', call(25, 'patchCheck', { file: '\\\\made-up-host.invalid\\share\\demo.patch' })],
    ];
    for (const [label, message] of cases) expect.soft(await answerOf(message), label).toBe('remote-refused');
  });

  test('the path rule: a file part of a draft from a remote window names no file outside the known folders, so no later send reads it', async () => {
    const { outside, sessionId } = pathFixture();
    const remote = await remoteWindow({ files: false });
    const secret = { kind: 'file', text: '', name: 'shot.png', path: path.join(outside, 'secret.png'), size: 14, mime: 'image/png' };
    const draft = { parts: [{ kind: 'text', text: 'Fix the build, see the screenshot.' }, secret], cursor: 0 };
    const refused = async (message: Record<string, unknown>): Promise<boolean> => {
      const before = remote.client.messages.length;
      remote.client.socket.send(JSON.stringify(message));
      return vi
        .waitFor(() => expect(remote.client.messages.slice(before).some((item) => item.type === 'remote-refused' && item.kind === message.type)).toBe(true), { timeout: 1500 })
        .then(() => true, () => false);
    };
    expect.soft(await refused({ type: 'save-draft', owner: sessionId, draft }), 'save-draft').toBe(true);
    expect.soft(await refused({ type: 'stash', owner: sessionId, sessionId, project: null, parts: draft.parts }), 'stash').toBe(true);
    expect.soft(await refused({ type: 'unsent', sessionId, project: null, draft }), 'unsent').toBe(true);
  });

  test('a remote window starts a Session on another PC only when that PC shares its Sessions with this Device, never when the window itself comes through another PC, and never with a file outside the known folders', async () => {
    const { outside } = pathFixture();
    const starts: unknown[][] = [];
    const shown = new Set<string>();
    const window = async (...given: unknown[]) => (starts.push(given.slice(0, 3)), { send: () => {}, close: () => {} });
    const remote = await remoteWindow({ files: false }, { channels: { window, open: () => ({ send: () => {}, subscribe: () => () => {}, onState: () => () => {}, close: () => {} }) } as unknown as NonNullable<EngineServerOptions['channels']>, peers: { attach: () => () => {}, bind: () => {}, older: () => false, sees: (device: string) => shown.has(device) } as unknown as NonNullable<EngineServerOptions['peers']> });
    const server = loadIdentity(path.join(tmp, 'server-pc'), () => {});
    remote.devices.trust.pair({ deviceId: server.deviceId, name: 'old-server', kind: 'pc', icon: 'laptop', publicKey: server.publicKey, origin: 'https://old-server.demo-net.ts.net:47811' }, Date.now());
    const asks = async (client: ReturnType<typeof openSocket>, parts: unknown[] = [{ kind: 'text', text: 'Fix the build' }]): Promise<ServerMessage[]> => {
      const tab = ((await client.next('snapshot')) as Snapshot).tabs.active;
      const from = client.messages.length;
      client.socket.send(JSON.stringify({ type: 'tab-page-state', tab, page: 'new-session', state: { away: { device: server.deviceId, folder: 'D:\\code\\demo', worktreeFolder: null, extraFolders: [] } } }));
      client.socket.send(JSON.stringify({ type: 'send-prompt', tab, draft: { parts, cursor: 0 } }));
      const answers = (): ServerMessage[] => client.messages.slice(from).filter((message) => message.type === 'notice' || message.type === 'remote-refused');
      const before = starts.length;
      await vi.waitFor(() => expect(answers().length + starts.length - before).toBeGreaterThan(0));
      return answers();
    };
    expect(await asks(remote.client)).toMatchObject([{ type: 'notice', text: expect.stringContaining('old-server is off, or it does not share its Sessions with this Device.') }]);
    expect(starts).toEqual([]);

    shown.add(server.deviceId);
    expect(await asks(remote.client, [{ kind: 'file', text: '', name: 'secret.png', path: path.join(outside, 'secret.png'), size: 14, mime: 'image/png' }])).toMatchObject([{ type: 'remote-refused', kind: 'send-prompt' }]);
    expect(starts).toEqual([]);

    const signer = createSigner({ identity: server, trust: { trusted: () => null } });
    const home = { deviceId: remote.devices.identity().deviceId, origin: remote.devices.origin() };
    const { ticket } = (await (await signer.signedFetch(home, 'POST', '/device/ticket', { window: 'main', hostOrigin: null, onBehalfOf: remote.viewer.deviceId })).json()) as { ticket: string };
    const entered = await fetch(`http://127.0.0.1:${remote.port}/device/enter?ticket=${ticket}&next=%2F`, { redirect: 'manual' });
    const behind = openSocket(remote.port, { cookie: (entered.headers.get('set-cookie') ?? '').split(';')[0] ?? '' }, '/ws/behind');
    opened.unshift(async () => void behind.socket.terminate());
    expect(await asks(behind)).toMatchObject([{ type: 'notice', text: expect.stringContaining('old-server is off') }]);
    expect(starts).toEqual([]);

    expect(await asks(remote.client)).toEqual([]);
    expect(starts).toEqual([[server.deviceId, expect.stringMatching(/^p-new-session-[0-9a-f]{16}$/), remote.viewer.deviceId]]);
  });

  test('the path rule: a New Session page that a remote window opens with tab-page names no folder outside the known folders', async () => {
    const { outside } = pathFixture();
    const remote = await remoteWindow({ files: false });
    const refused = async (message: Record<string, unknown>): Promise<boolean> => {
      const before = remote.client.messages.length;
      remote.client.socket.send(JSON.stringify(message));
      return vi
        .waitFor(() => expect(remote.client.messages.slice(before).some((item) => item.type === 'remote-refused' && item.kind === message.type)).toBe(true), { timeout: 1500 })
        .then(() => true, () => false);
    };
    const page = (state: Record<string, unknown>) => ({ type: 'tab-page', page: { id: 'new-session', state }, newTab: true });
    expect.soft(await refused(page({ folder: '\\\\made-up-host.invalid\\share\\demo' })), 'network folder').toBe(true);
    expect.soft(await refused(page({ folder: path.join(outside, 'x') + '\\..\\..\\data' })), 'data folder').toBe(true);
    expect.soft(await refused(page({ folder: path.join(tmp, 'work'), extraFolders: ['\\\\made-up-host.invalid\\share\\more'] })), 'network extra folder').toBe(true);
  });

  test('a party with no pairing gets nothing: no session with no cookie or a made-up cookie, no socket from another origin, no second use of a ticket, and no open redirect', async () => {
    const remote = await remoteWindow();
    const { port, cookie, devices, viewer } = remote;
    const status = async (url: string, headers: Record<string, string> = {}): Promise<number> => (await fetch(`http://127.0.0.1:${port}${url}`, { headers, redirect: 'manual' })).status;
    const upgradeStatus = (url: string, headers: Record<string, string>): Promise<string> =>
      new Promise((resolve) => {
        const req = http.request({ host: '127.0.0.1', port, path: url, headers: { host: `127.0.0.1:${port}`, connection: 'Upgrade', upgrade: 'websocket', 'sec-websocket-version': '13', 'sec-websocket-key': 'dGhlIHNhbXBsZSBub25jZQ==', ...headers } });
        req.on('upgrade', (res, socket) => {
          socket.destroy();
          resolve(String(res.statusCode));
        });
        req.on('response', (res) => resolve(String(res.statusCode)));
        req.on('error', (error) => resolve(`error ${error.message}`));
        req.end();
      });
    const madeUp = `harness_remote=${'A'.repeat(43)}`;
    expect(await status('/')).toBe(401);
    expect(await status('/', { cookie: madeUp })).toBe(401);
    expect(await status(`/attachment?path=${encodeURIComponent(path.join(tmp, 'x.png'))}`)).toBe(401);
    expect(await upgradeStatus('/ws/main', {})).not.toBe('101');
    expect(await upgradeStatus('/ws/main', { cookie: madeUp })).not.toBe('101');
    expect(await upgradeStatus('/ws/main', { cookie, origin: 'https://evil-node.demo-net.ts.net' })).toBe('403');
    expect(await upgradeStatus('/ws/main', { cookie, origin: `http://127.0.0.1:${port}` })).toBe('101');
    const hello = await (await fetch(`http://127.0.0.1:${port}/device/hello`)).text();
    devices.pairing.open('phone');
    const offered = await (await fetch(`http://127.0.0.1:${port}/device/hello`)).text();
    const code = devices.pairing.offer()?.code ?? 'none';
    expect([hello.includes(code), offered.includes(code)]).toEqual([false, false]);
    const signer = createSigner({ identity: viewer, trust: { trusted: () => null } });
    const home = { deviceId: devices.identity().deviceId, origin: devices.origin() };
    const ticketOf = async (): Promise<string> => ((await (await signer.signedFetch(home, 'POST', '/device/ticket', { window: 'main', hostOrigin: null })).json()) as { ticket: string }).ticket;
    const once = await ticketOf();
    expect(await status(`/device/enter?ticket=${once}&next=%2F`)).toBe(303);
    expect(await status(`/device/enter?ticket=${once}&next=%2F`)).toBe(403);
    for (const next of ['//evil.example/', '/\\evil.example', 'https://evil.example/', 'javascript:alert(1)', '/%0a/evil.example', ' /evil.example']) {
      const reply = await fetch(`http://127.0.0.1:${port}/device/enter?ticket=${await ticketOf()}&next=${encodeURIComponent(next)}`, { redirect: 'manual' });
      const location = reply.headers.get('location');
      expect.soft(location === null || new URL(location, `http://127.0.0.1:${port}`).origin === `http://127.0.0.1:${port}`, next).toBe(true);
    }
  });

  test('the Tab rule: a remote window cannot answer the ask, reopen the closed Tab, or take the draft of a Tab of a local window', async () => {
    const remote = await remoteWindow();
    const local = openSocket(remote.engine.port, good(remote.engine.port));
    opened.unshift(async () => void local.socket.terminate());
    const shown = (await local.next('snapshot')) as Extract<ServerMessage, { type: 'snapshot' }>;
    const kept = shown.tabs.active;
    local.socket.send(JSON.stringify({ type: 'tab-new' }));
    await vi.waitFor(() => expect(local.messages.some((item) => item.type === 'tabs' && item.tabs.tabs.length === 2)).toBe(true));
    const fresh = (local.messages.findLast((item) => item.type === 'tabs') as Extract<ServerMessage, { type: 'tabs' }>).tabs.active;
    local.socket.send(JSON.stringify({ type: 'tab-close', tab: fresh }));
    await vi.waitFor(() => expect(local.messages.some((item) => item.type === 'tabs' && item.tabs.closed.some((tab) => tab.id === fresh))).toBe(true));
    local.socket.send(JSON.stringify({ type: 'save-draft', owner: `tab:${kept}`, draft: { parts: [{ kind: 'text', text: 'Fix the build' }] } }));
    const refused = async (message: Record<string, unknown>): Promise<boolean> => {
      const before = remote.client.messages.length;
      remote.client.socket.send(JSON.stringify(message));
      return vi
        .waitFor(() => expect(remote.client.messages.slice(before).some((item) => item.type === 'remote-refused' && item.kind === message.type)).toBe(true), { timeout: 1500 })
        .then(() => true, () => false);
    };
    expect(await refused({ type: 'tab-close', tab: kept })).toBe(true);
    expect.soft(await refused({ type: 'ask-answer', tab: kept, yes: true }), 'ask-answer').toBe(true);
    expect.soft(await refused({ type: 'tab-reopen', tab: fresh }), 'tab-reopen').toBe(true);
    expect.soft(await refused({ type: 'open-session', sessionId: 'c4a7e000-0000-4000-8000-0000000000a2', draftFrom: `tab:${kept}` }), 'open-session draftFrom').toBe(true);
  });

  test('a share that is off: a remote window with no git and no files share gets no working tree diff of a Project through an Extension watch', async () => {
    const { sessionId } = pathFixture();
    extraExtensions = [diffReview];
    const secret = '+DEMO_TOKEN=made-up-secret-value';
    gitDiff = async (_folder, kind) => (kind === 'uncommitted' ? [{ path: '.env', hunks: [{ oldStart: 0, oldLines: 0, newStart: 1, newLines: 1, lines: [secret] }], added: 1, removed: 0, created: true, deleted: false, partial: false, subagent: false, subagentOnly: false, outside: false, binary: null }] : []);
    const remote = await remoteWindow({ git: false, files: false, control: false, terminal: false });
    const local = openSocket(remote.engine.port, good(remote.engine.port));
    opened.unshift(async () => void local.socket.terminate());
    await local.next('snapshot');
    const watch = { type: 'ext-watch', watch: 7, extension: 'diff-review', data: 'git', sessionId };
    local.socket.send(JSON.stringify(watch));
    await vi.waitFor(() => expect(JSON.stringify(local.messages.filter((item) => item.type === 'ext-data'))).toContain(secret));
    remote.client.socket.send(JSON.stringify(watch));
    await vi.waitFor(() => expect(remote.client.messages.some((item) => (item.type === 'ext-data' && item.watch === 7) || item.type === 'remote-refused')).toBe(true));
    expect(JSON.stringify(remote.client.messages).includes(secret), 'the diff reached the remote window').toBe(false);
  });
});
