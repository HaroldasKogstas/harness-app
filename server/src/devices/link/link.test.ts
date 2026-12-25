import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { WebSocket } from 'ws';
import type { PeerAlert, PeerAlertEnd } from '@harness/extension-api';
import type { ServerMessage } from '@harness/protocol';
import { sharesFor } from '@harness/protocol/devices';
import { draftOf } from '@harness/protocol/draft';
import type { KeepWarmView } from '@harness/protocol/keep-warm';
import type { AdminView, KeepGoingView, ListedSession, MarksView, SessionListEvent, SessionState, SessionStateEvent } from '@harness/protocol/sessions';
import { defaultSettings, type Settings } from '@harness/protocol/settings';
import type { SyncEntry } from '@harness/protocol/settings-sync';
import { createDrafts } from '../../drafts.ts';
import { createHistory } from '../../history/history.ts';
import { migrations } from '../../migrations.ts';
import { createSentPrompts } from '../../sent-prompts.ts';
import type { SettingsSync, SyncNews } from '../../settings-sync.ts';
import { openSideStore, type SideStore } from '../../side-store.ts';
import { openDevices, type Devices } from '../devices.ts';
import type { PeerFacts } from '../messages.ts';
import { loadIdentity } from '../identity.ts';
import { joinOffer } from '../pairing.ts';
import { fakeTailscale } from '../tailscale.ts';
import type { Device } from '../trust.ts';
import { alertReader, alertsPath, alertsRoute } from './alerts.ts';
import { chunked, linkPath, readLink } from './messages.ts';
import { openPeerLink, type PeerLink } from './link.ts';
import { createPromptSource } from './prompts.ts';

const idle: SessionState = { state: 'idle', needs: null, tasks: false, busy: false, turnEnd: null };

let tmp: string;
let closers: Array<() => unknown>;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-link-'));
  closers = [];
});

afterEach(async () => {
  for (const close of closers.reverse()) await close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

function store(name: string): SideStore {
  const opened = openSideStore(path.join(tmp, name), migrations);
  closers.push(() => opened.close());
  return opened;
}

function session(id: string, name: string): ListedSession {
  return { sessionId: id, file: `C:\\work\\demo\\${id}.jsonl`, name, project: { path: 'C:\\work\\demo', name: 'demo', folderGone: false }, folder: 'C:\\work\\demo', worktree: null, origin: 'harness', device: 'desk-pc', created: 1, lastActivity: Date.now(), length: 3, link: null };
}

function sessionList(start: ListedSession[] = []) {
  const list = [...start];
  const listeners = new Set<(event: SessionListEvent) => void>();
  return {
    list: () => list,
    get: (sessionId: string) => list.find((item) => item.sessionId === sessionId),
    subscribe(listener: (event: SessionListEvent) => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    add(item: ListedSession) {
      list.push(item);
      for (const listener of listeners) listener({ type: 'session-added', session: item });
    },
    change(item: ListedSession) {
      list.splice(list.findIndex((old) => old.sessionId === item.sessionId), 1, item);
      for (const listener of listeners) listener({ type: 'session-changed', session: item });
    },
  };
}

function settingsOf(name: string) {
  let value: Settings = { ...defaultSettings, devicePort: 0, devices: { ...defaultSettings.devices, enabled: true, name } };
  const listeners = new Set<() => void>();
  return {
    current: () => value,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    set(devices: Partial<Settings['devices']>) {
      value = { ...value, devices: { ...value.devices, ...devices } };
      for (const listener of listeners) listener();
    },
    looks(deviceLooks: Settings['deviceLooks']) {
      value = { ...value, deviceLooks };
      for (const listener of listeners) listener();
    },
  };
}

function views<T>(start: T) {
  let value = start;
  const listeners = new Set<(view: T) => void>();
  return {
    all: () => value,
    views: () => value,
    subscribe(listener: (view: T) => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    set(next: T) {
      value = next;
      for (const listener of listeners) listener(next);
    },
  };
}

function stateSource() {
  const values = new Map<string, SessionState>();
  const listeners = new Set<(event: SessionStateEvent) => void>();
  return {
    all: () => Object.fromEntries(values),
    state: (sessionId: string) => values.get(sessionId) ?? idle,
    read: (sessionId: string, state: SessionState) => void values.set(sessionId, state),
    subscribe(listener: (event: SessionStateEvent) => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    set(sessionId: string, state: SessionState) {
      values.set(sessionId, state);
      for (const listener of listeners) listener({ type: 'session-state', sessionId, state });
    },
  };
}

type Node = { name: string; clock: { ahead: number }; person: { input: number }; devices: Devices; side: SideStore; settings: ReturnType<typeof settingsOf>; sessions: ReturnType<typeof sessionList>; states: ReturnType<typeof stateSource>; peers: PeerLink; marks: ReturnType<typeof views<MarksView>>; waiting: Set<string>; seen: ServerMessage[]; repos: { found(repos: Record<string, string | null>): void } };

async function node(name: string, sessions: ListedSession[] = [], ping = 10_000, flushMs = 10, { ready, ahead = 0, ...waits }: { first?: number; max?: number; grace?: number; ready?: Promise<void>; ahead?: number } = {}): Promise<Node> {
  const clock = { ahead };
  const now = () => Date.now() + clock.ahead;
  const side = store(name);
  const settings = settingsOf(name);
  const devices = openDevices({ dataDir: path.join(tmp, name), db: side.db, settings, tailscale: fakeTailscale(), hostName: name, log: () => {}, protect: () => {}, now });
  closers.push(() => devices.close());
  await waitFor(() => devices.link().state === 'on');
  const list = sessionList(sessions);
  const states = { ...stateSource(), ready };
  const repoListeners = new Set<(repos: Record<string, string | null>) => void>();
  const repos = { found: (found: Record<string, string | null>) => repoListeners.forEach((listener) => listener(found)) };
  const marks = views<MarksView>({ sessions: {}, projects: {} });
  const waiting = new Set<string>();
  const person = { input: Date.now() };
  const peers = openPeerLink({ lastInput: () => person.input, onRepos: (listener) => (repoListeners.add(listener), () => repoListeners.delete(listener)), devices, db: side.db, settings, sessions: list, states, marks, waiting: { of: (sessionId) => waiting.has(sessionId), subscribe: () => () => {} }, version: '0.6.0', build: 1, log: () => {}, waits: { first: 30, max: 120, ping, grace: 0, ...waits }, pollMs: 40, flushMs, listMs: 40, now });
  closers.push(() => peers.close());
  const seen: ServerMessage[] = [];
  peers.attach((message) => seen.push(message), 'main');
  return { name, clock, person, devices, side, settings, sessions: list, states, peers, marks, waiting, seen, repos };
}

async function waitFor(check: () => boolean, ms = 5_000): Promise<void> {
  const until = Date.now() + ms;
  while (!check()) {
    if (Date.now() > until) throw new Error('The wait timed out.');
    await new Promise((resolve) => setTimeout(resolve, 15));
  }
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function pair(host: Node, guest: Node): Promise<void> {
  const offer = host.devices.pairing.open('pc');
  expect(await joinOffer({ origin: host.devices.origin() ?? '', code: offer.code, self: guest.devices.card(), trust: guest.devices.trust })).toMatchObject({ ok: true });
}

async function lineTo(port: number, delay = 0): Promise<{ origin: string; cut(): void }> {
  const open = new Set<net.Socket>();
  const line = net.createServer((client) => {
    const target = net.connect(port, '127.0.0.1');
    for (const [from, to] of [[client, target], [target, client]] as const) {
      open.add(from);
      from.on('error', () => {});
      from.on('close', () => to.destroy());
    }
    const own = (): string => `127.0.0.1:${(line.address() as net.AddressInfo).port}`;
    const swap = (data: Buffer | string, from: string, to: string): Buffer => Buffer.from(Buffer.from(data).toString('latin1').replaceAll(from, to), 'latin1');
    client.on('data', (data) => void setTimeout(() => target.write(swap(data, own(), `127.0.0.1:${port}`)), delay));
    target.on('data', (data) => void setTimeout(() => client.write(swap(data, `127.0.0.1:${port}`, own())), delay));
  });
  await new Promise<void>((resolve) => line.listen(0, '127.0.0.1', resolve));
  const cut = (): void => {
    for (const socket of open) socket.destroy();
    open.clear();
  };
  closers.push(() => (cut(), line.close()));
  return { origin: `http://127.0.0.1:${(line.address() as net.AddressInfo).port}`, cut };
}

const lastSessions = (seen: ServerMessage[], device: string): string[] => {
  const last = seen.filter((message) => message.type === 'peer-sessions' && message.device === device).at(-1);
  return last?.type === 'peer-sessions' ? last.sessions.map((item) => item.name ?? '') : [];
};

const deskSession = 'aaaaaaaa-0000-4000-8000-000000000001';

const inboxTable = 'CREATE TABLE ext_inbox_events (id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, session_id TEXT, at INTEGER NOT NULL, text TEXT NOT NULL, open INTEGER NOT NULL DEFAULT 1, turn_start TEXT, late INTEGER NOT NULL DEFAULT 0, start_read INTEGER NOT NULL DEFAULT 0)';

const inboxEvent = (side: SideStore, kind: string, text = 'Fix the build'): void => void side.db.prepare('INSERT INTO ext_inbox_events (kind, session_id, at, text) VALUES (?, ?, ?, ?)').run(kind, deskSession, Date.now(), text);

describe('the device link', () => {
  test('B gets the Sessions and a Draft of A, and after A removes B, B gets nothing more', async () => {
    const desk = await node('desk-pc', [session(deskSession, 'Fix the build')]);
    const laptop = await node('travel-laptop');
    await pair(desk, laptop);
    const deskId = desk.devices.identity().deviceId;
    await waitFor(() => lastSessions(laptop.seen, deskId).includes('Fix the build'));
    expect(laptop.peers.online(deskId)).toBe(true);
    createDrafts(desk.side.db).save(deskSession, draftOf('Fix the flaky test'));
    await waitFor(() => laptop.peers.prompts().some((prompt) => prompt.text === 'Fix the flaky test'));
    const history = createHistory({ db: laptop.side.db, claudeFolder: path.join(tmp, 'claude'), sessions: { list: () => [] }, devices: () => laptop.peers.prompts() });
    expect((await history.entries(null, null))[0]).toMatchObject({ parts: [{ kind: 'text', text: 'Fix the flaky test' }], unsent: true, device: deskId });
    desk.sessions.add(session('aaaaaaaa-0000-4000-8000-000000000002', 'Add the tests'));
    await waitFor(() => lastSessions(laptop.seen, deskId).includes('Add the tests'));
    desk.devices.trust.setState(laptop.devices.identity().deviceId, 'removed');
    await waitFor(() => !laptop.peers.online(deskId) && laptop.peers.count(deskId) === 0 && laptop.peers.prompts().length === 0);
    desk.sessions.add(session('aaaaaaaa-0000-4000-8000-000000000003', 'Ship the release'));
    createDrafts(desk.side.db).save(deskSession, draftOf('Write the notes'));
    await pause(400);
    expect(lastSessions(laptop.seen, deskId)).toEqual([]);
    expect(laptop.peers.prompts()).toEqual([]);
    expect(laptop.peers.online(deskId)).toBe(false);
  });

  test('two PCs link in both directions when the clock of one is two hours ahead, and each one knows the clock of the other', async () => {
    const desk = await node('desk-pc', [session(deskSession, 'Fix the build')]);
    const laptop = await node('travel-laptop', [session('aaaaaaaa-0000-4000-8000-000000000002', 'Add the tests')], 10_000, 10, { ahead: 7_200_000 });
    await pair(desk, laptop);
    const deskId = desk.devices.identity().deviceId;
    const laptopId = laptop.devices.identity().deviceId;
    await waitFor(() => lastSessions(laptop.seen, deskId).includes('Fix the build') && lastSessions(desk.seen, laptopId).includes('Add the tests'));
    expect(Math.round((desk.devices.signer().clockOf(laptopId) ?? 0) / 60_000)).toBe(120);
    expect(Math.round((laptop.devices.signer().clockOf(deskId) ?? 0) / 60_000)).toBe(-120);
  });

  test('the times of a PC whose clock is two hours behind come in the time of this PC: the Sessions, the states, and the Alerts', async () => {
    const minute = 60_000;
    const at = Date.now() - minute;
    const desk = await node('desk-pc', [{ ...session(deskSession, 'Fix the build'), created: at - minute, lastActivity: at }]);
    desk.states.read(deskSession, { ...idle, turnEnd: at, lastViewed: at, seenAt: at });
    desk.side.db.exec(inboxTable);
    const laptop = await node('travel-laptop', [], 60, 10, { ahead: 120 * minute });
    const got: PeerAlert[] = [];
    laptop.peers.subscribeAlerts((alert) => got.push(alert));
    await pair(desk, laptop);
    const deskId = desk.devices.identity().deviceId;
    await waitFor(() => lastSessions(laptop.seen, deskId).includes('Fix the build'));
    const minutes = (time: number | null | undefined): number => Math.round((Date.now() + laptop.clock.ahead - (time ?? 0)) / minute);
    const ages = (): number[] => {
      const { sessions, states } = laptop.peers.list(deskId);
      const state = states[deskSession];
      return [sessions[0]?.created, sessions[0]?.lastActivity, state?.turnEnd, state?.lastViewed, state?.seenAt].map(minutes);
    };
    expect(ages()).toEqual([2, 1, 1, 1, 1]);
    await pause(100);
    inboxEvent(desk.side, 'finished');
    await waitFor(() => got.length === 1);
    expect(minutes(got[0]?.at)).toBe(0);
    laptop.clock.ahead = 0;
    expect(ages()).toEqual([-118, -119, -119, -119, -119]);
    await waitFor(() => ages().join() === '2,1,1,1,1' && laptop.devices.signer().clockOf(deskId) === undefined);
    await waitFor(() => desk.peers.online(laptop.devices.identity().deviceId) && desk.devices.signer().clockOf(laptop.devices.identity().deviceId) === undefined);
  });

  test('after A removes B, the facts of A on B say that A does not trust B now, and a new pairing clears that', async () => {
    const desk = await node('desk-pc', [session(deskSession, 'Fix the build')]);
    const laptop = await node('travel-laptop');
    let facts: PeerFacts = () => ({});
    laptop.peers.bind({
      setPeerFacts: (next) => {
        facts = next;
      },
    });
    await pair(desk, laptop);
    const deskId = desk.devices.identity().deviceId;
    await waitFor(() => laptop.peers.online(deskId));
    expect(facts(deskId).trustsThis).toBeUndefined();
    desk.devices.trust.setState(laptop.devices.identity().deviceId, 'removed');
    await waitFor(() => facts(deskId).trustsThis === false);
    expect(laptop.peers.online(deskId)).toBe(false);
    await pair(desk, laptop);
    await waitFor(() => laptop.peers.online(deskId));
    expect(facts(deskId).trustsThis).toBeUndefined();
  });

  test('a link that opens while A still reads the states of its Sessions waits for them, so B sees at once which Session needs you', async () => {
    let end = (): void => {};
    const desk = await node('desk-pc', [session(deskSession, 'Fix the build')], undefined, undefined, { ready: new Promise((resolve) => (end = resolve)) });
    const laptop = await node('travel-laptop');
    await pair(desk, laptop);
    const deskId = desk.devices.identity().deviceId;
    await waitFor(() => laptop.peers.online(deskId));
    await pause(200);
    desk.states.read(deskSession, { ...idle, state: 'needs-you', needs: { kind: 'error', detail: null } });
    end();
    await waitFor(() => lastSessions(laptop.seen, deskId).includes('Fix the build'));
    expect(laptop.peers.list(deskId).states[deskSession]).toMatchObject({ state: 'needs-you', needs: { kind: 'error' } });
  });

  test('a state change of one Session of 3000 sends a small peer-states message and not the full list', async () => {
    const many = Array.from({ length: 3000 }, (_, index) => session(`cccccccc-0000-4000-8000-${String(index).padStart(12, '0')}`, `Session ${index}`));
    const desk = await node('desk-pc', many);
    const laptop = await node('travel-laptop');
    await pair(desk, laptop);
    const deskId = desk.devices.identity().deviceId;
    await waitFor(() => lastSessions(laptop.seen, deskId).length === 3000, 15_000);
    await pause(100);
    const from = laptop.seen.length;
    const target = many[1500]?.sessionId ?? '';
    desk.states.set(target, { ...idle, state: 'running', busy: true });
    await waitFor(() => laptop.seen.slice(from).some((message) => message.type === 'peer-states'));
    await pause(200);
    const sent = laptop.seen.slice(from).filter((message) => (message.type === 'peer-states' || message.type === 'peer-sessions') && message.device === deskId);
    expect(sent.map((message) => message.type)).toEqual(['peer-states']);
    expect(JSON.stringify(sent[0]).length).toBeLessThan(2048);
    expect(sent[0]).toMatchObject({ online: true, states: { [target]: { state: 'running' } }, activity: {} });
  });

  test('a Session that grows on A sends only its own row to the window of B, and never the full list again', async () => {
    const many = Array.from({ length: 3000 }, (_, index) => session(`cccccccc-0000-4000-8000-${String(index).padStart(12, '0')}`, `Session ${index}`));
    const desk = await node('desk-pc', many);
    const laptop = await node('travel-laptop');
    await pair(desk, laptop);
    const deskId = desk.devices.identity().deviceId;
    await waitFor(() => lastSessions(laptop.seen, deskId).length === 3000, 15_000);
    await pause(100);
    const from = laptop.seen.length;
    const sent = () => laptop.seen.slice(from).flatMap((message) => ((message.type === 'peer-states' || message.type === 'peer-sessions') && message.device === deskId ? [message] : []));
    const rows = () => sent().flatMap((message) => (message.type === 'peer-states' ? (message.rows ?? []) : []));
    desk.sessions.change({ ...session(many[1500]?.sessionId ?? '', 'Session 1500'), length: 40 });
    await waitFor(() => rows().length > 0);
    await pause(200);
    expect(rows()).toMatchObject([{ name: 'Session 1500', length: 40 }]);
    expect(sent().filter((message) => message.type === 'peer-sessions')).toEqual([]);
    expect(JSON.stringify(sent()).length).toBeLessThan(4096);
  });

  test('the first change of a state reaches B at once, and the changes after it come together', async () => {
    const id = '11111111-0000-4000-8000-000000000001';
    const desk = await node('desk-pc', [session(id, 'Fix the build')], 10_000, 1_500);
    const laptop = await node('travel-laptop', [], 10_000, 1_500);
    await pair(desk, laptop);
    const deskId = desk.devices.identity().deviceId;
    await waitFor(() => lastSessions(laptop.seen, deskId).length === 1);
    await pause(1_600);
    const from = laptop.seen.length;
    const states = () => laptop.seen.slice(from).flatMap((message) => (message.type === 'peer-states' ? [message.states[id]?.busy] : []));
    const at = Date.now();
    desk.states.set(id, { ...idle, state: 'running', busy: true });
    await waitFor(() => states().length === 1);
    expect(Date.now() - at).toBeLessThan(1_000);
    for (const busy of [false, true, false]) {
      desk.states.set(id, { ...idle, busy });
      await pause(60);
    }
    await waitFor(() => states().length === 2);
    await pause(200);
    expect(states()).toEqual([true, false]);
  });

  test('the repo of a Project and the share Control reach B, also when they change', async () => {
    const a = await node('desk-pc', [session('11111111-0000-4000-8000-000000000001', 'Fix the build')]);
    const b = await node('travel-laptop');
    await pair(a, b);
    const deskId = a.devices.identity().deviceId;
    const facts: Array<{ controls?: boolean }> = [];
    b.peers.bind({ setPeerFacts: (of) => void facts.push(of(deskId)) });
    const repos = (): Array<string | undefined> => b.peers.projects().map((project) => project.repo);
    await waitFor(() => repos().length === 1);
    expect(repos()).toEqual([undefined]);
    const listed = a.sessions.list()[0] as ListedSession;
    listed.project = { path: 'C:\\work\\demo', name: 'demo', folderGone: false, repo: 'github.com/demo/game' };
    a.repos.found({ 'C:\\work\\demo': 'github.com/demo/game' });
    await waitFor(() => repos()[0] === 'github.com/demo/game');
    await waitFor(() => b.seen.some((message) => message.type === 'peer-sessions' && message.sessions.some((item) => item.project.repo === 'github.com/demo/game')));
    expect(facts.at(-1)?.controls).toBeUndefined();
    a.settings.set({ shares: { control: false } });
    await waitFor(() => facts.at(-1)?.controls === false);
    a.settings.set({ shares: {} });
    await waitFor(() => facts.at(-1)?.controls === undefined);
    a.settings.set({ shares: { sessions: false } });
    await waitFor(() => facts.at(-1)?.controls === false);
  });

  test('the marks, the switches, the worktree, the file, the Fork link, the wait with the look at it, and the share Agents of A reach B, also when they change', async () => {
    const source = 'aaaaaaaa-0000-4000-8000-00000000000a';
    const listed: ListedSession = { ...session(deskSession, 'Fix the build'), worktree: 'fix-build', link: { kind: 'fork', source, forkPoint: null } };
    const desk = await node('desk-pc', [listed]);
    const keepGoing = views<Record<string, KeepGoingView>>({});
    const keepWarm = views<Record<string, KeepWarmView>>({});
    const adminMode = views<Record<string, AdminView>>({});
    desk.peers.follow({ keepGoing, keepWarm, adminMode });
    const laptop = await node('travel-laptop');
    await pair(desk, laptop);
    const deskId = desk.devices.identity().deviceId;
    const last = () => laptop.seen.findLast((message) => message.type === 'peer-sessions' && message.device === deskId) as Extract<ServerMessage, { type: 'peer-sessions' }>;
    await waitFor(() => last()?.sessions.length === 1);
    expect(last().sessions[0]).toMatchObject({ marks: {}, worktree: 'fix-build', file: listed.file, link: { kind: 'fork', source, forkPoint: null } });
    expect([last().sessions[0]?.keepGoing, last().sessions[0]?.keepWarm, last().projectMarks]).toEqual([undefined, undefined, {}]);
    await waitFor(() => laptop.peers.agents(deskId) === true);
    desk.marks.set({ sessions: { [deskSession]: { pinned: true, unimportant: false, archived: true } }, projects: { 'C:\\work\\demo': { pinned: false, unimportant: true } } });
    keepGoing.set({ [deskSession]: { next: 5, limit: null, blocked: null } });
    keepWarm.set({ [deskSession]: { until: 9, minutes: 50, next: null, cacheAt: null, blocked: 'the Session has no cache' } });
    await waitFor(() => last().sessions[0]?.keepWarm !== undefined && last().projectMarks?.['C:\\work\\demo'] !== undefined, 2_000);
    expect(last().sessions[0]).toMatchObject({ marks: { pinned: true, archived: true }, keepGoing: { next: 5, limit: null, blocked: null }, keepWarm: { until: 9, minutes: 50, next: null, cacheAt: null, blocked: 'the Session has no cache' } });
    expect(last().projectMarks).toEqual({ 'C:\\work\\demo': { pinned: false, unimportant: true } });
    keepGoing.set({});
    desk.marks.set({ sessions: {}, projects: {} });
    await waitFor(() => last().sessions[0]?.keepGoing === undefined && last().sessions[0]?.marks?.pinned === undefined && JSON.stringify(last().projectMarks) === '{}', 2_000);
    desk.waiting.add(deskSession);
    desk.states.set(deskSession, { ...idle, state: 'needs-you', needs: { kind: 'permission', detail: null } });
    await waitFor(() => laptop.peers.list(deskId).states[deskSession]?.waits === true);
    expect(laptop.peers.list(deskId).states[deskSession]?.waitRead).toBeUndefined();
    desk.states.set(deskSession, { ...idle, state: 'needs-you', needs: { kind: 'permission', detail: null }, seenAt: Date.now() });
    await waitFor(() => laptop.peers.list(deskId).states[deskSession]?.waitRead === true);
    expect(laptop.peers.list(deskId)).toMatchObject({ online: true, sessions: [{ sessionId: deskSession }] });
    desk.settings.set({ shares: { agents: false } });
    await waitFor(() => laptop.peers.agents(deskId) === false);
    adminMode.set({ [deskSession]: { state: 'asking', since: 4, by: 'travel-laptop' } });
    await waitFor(() => last().sessions[0]?.admin?.state === 'asking', 2_000);
    expect([last().sessions[0]?.admin, laptop.peers.admin(deskId)]).toEqual([{ state: 'asking', since: 4, by: 'travel-laptop' }, true]);
    desk.settings.set({ shares: { terminal: false } });
    await waitFor(() => !laptop.peers.admin(deskId));
    adminMode.set({ [deskSession]: { state: 'on', since: 5, by: 'travel-laptop' } });
    await waitFor(() => last().sessions[0]?.admin === undefined, 2_000);
  });

  test('a phone that looks at A gets the Sessions of B only while B trusts the phone and shares its Sessions with it', async () => {
    const desk = await node('desk-pc');
    const laptop = await node('travel-laptop', [session(deskSession, 'Fix the build')]);
    await pair(desk, laptop);
    const laptopId = laptop.devices.identity().deviceId;
    const phone = 'cccccccc-0000-4000-8000-000000000003';
    const key = loadIdentity(path.join(tmp, 'phone'), () => {}).publicKey;
    const got: ServerMessage[] = [];
    await waitFor(() => lastSessions(desk.seen, laptopId).includes('Fix the build'));
    desk.peers.attach((message) => got.push(message), `remote:${phone}:window`);
    await pause(100);
    expect([got, desk.peers.sees(laptopId, phone), desk.peers.sees(laptopId, null)]).toEqual([[], false, true]);
    laptop.devices.trust.pair({ deviceId: phone, name: 'pocket-phone', kind: 'phone', icon: 'phone', publicKey: key, origin: null }, Date.now());
    await waitFor(() => lastSessions(got, laptopId).includes('Fix the build'));
    expect(desk.peers.sees(laptopId, phone)).toBe(true);
    laptop.devices.trust.setShares(phone, { sessions: false });
    await waitFor(() => lastSessions(got, laptopId).length === 0);
    expect(desk.peers.sees(laptopId, phone)).toBe(false);
  });

  test('after a restart of A while B is off, a phone that looks at A still sees the Sessions of B', async () => {
    const desk = await node('desk-pc');
    const laptop = await node('travel-laptop', [session(deskSession, 'Fix the build')]);
    await pair(desk, laptop);
    const laptopId = laptop.devices.identity().deviceId;
    const phone = 'cccccccc-0000-4000-8000-000000000003';
    laptop.devices.trust.pair({ deviceId: phone, name: 'pocket-phone', kind: 'phone', icon: 'phone', publicKey: loadIdentity(path.join(tmp, 'phone'), () => {}).publicKey, origin: null }, Date.now());
    await waitFor(() => desk.peers.sees(laptopId, phone) && lastSessions(desk.seen, laptopId).includes('Fix the build'));
    for (const part of [laptop.peers, laptop.devices, desk.peers, desk.devices]) await part.close();
    const again = await node('desk-pc');
    const got: ServerMessage[] = [];
    again.peers.attach((message) => got.push(message), `remote:${phone}:window`);
    await waitFor(() => lastSessions(got, laptopId).includes('Fix the build'));
    expect([again.peers.sees(laptopId, phone), again.peers.sees(laptopId, 'dddddddd-0000-4000-8000-000000000004'), again.peers.online(laptopId)]).toEqual([true, false, false]);
  });

  test('a message of an older Harness has no marks and no word about Agents, and a wrong new field does not drop the Session', () => {
    const row = { sessionId: deskSession, name: 'Fix the build', project: { path: 'C:\\work\\demo', name: 'demo' }, folder: 'C:\\work\\demo', created: 1, lastActivity: 2, origin: 'harness', length: 3 };
    const read = (sessions: unknown[]) => readLink(JSON.stringify({ type: 'sessions', full: true, sessions, removed: [], states: {} }));
    expect(read([row])).toEqual({ type: 'sessions', full: true, sessions: [row], removed: [], states: {} });
    expect(read([{ ...row, marks: 'pinned', keepWarm: { until: 'soon' }, link: { kind: 'fork' }, file: 7 }])).toMatchObject({ sessions: [{ sessionId: deskSession, name: 'Fix the build' }] });
    expect(readLink('{"type":"gives","control":true}')).toEqual({ type: 'gives', control: true });
  });

  test('a PC names its computer and its shared folders only in a plain form, and a wrong one drops only that part', () => {
    const read = (facts: object) => readLink(JSON.stringify({ type: 'gives', control: true, ...facts }));
    const folder = { name: 'C', path: 'C:\\' };
    expect(read({ computer: 'desk-pc', folders: [folder, { name: 'C$', path: 'C:\\' }, { name: 'nas', path: '\\\\nas\\x' }, 7] })).toEqual({ type: 'gives', control: true, network: { computer: 'desk-pc', folders: [folder] } });
    expect(read({ computer: 'desk-pc', folders: Array.from({ length: 60 }, () => folder) })).toEqual({ type: 'gives', control: true, network: { computer: 'desk-pc', folders: [] } });
    for (const computer of ['evil.example.com', '100.64.0.9', 'desk-pc\\C', 'localhost', 7]) expect(read({ computer, folders: [folder] })).toEqual({ type: 'gives', control: true });
  });

  test('an Alert event of A gives one alert on B, and none while the switch of B or the sessions share of A is off', async () => {
    const desk = await node('desk-pc', [session(deskSession, 'Fix the build')]);
    desk.side.db.exec(inboxTable);
    const laptop = await node('travel-laptop');
    const got: PeerAlert[] = [];
    laptop.peers.subscribeAlerts((alert) => got.push(alert));
    await pair(desk, laptop);
    const deskId = desk.devices.identity().deviceId;
    await waitFor(() => lastSessions(laptop.seen, deskId).includes('Fix the build'));
    inboxEvent(desk.side, 'finished');
    await waitFor(() => got.length > 0);
    await pause(200);
    expect(got).toEqual([expect.objectContaining({ device: deskId, deviceName: 'desk-pc', sessionId: deskSession, name: 'Fix the build', project: 'demo', kind: 'finished', seen: false })]);
    laptop.settings.set({ alertsFromDevices: false });
    await pause(100);
    inboxEvent(desk.side, 'question');
    await pause(300);
    expect(got).toHaveLength(1);
    desk.settings.set({ shares: { sessions: false } });
    laptop.settings.set({ alertsFromDevices: true });
    await pause(100);
    inboxEvent(desk.side, 'permission');
    await pause(300);
    expect(got).toHaveLength(1);
  });

  test('an alert has the text of a local one on one line with at most 300 characters', async () => {
    const desk = await node('desk-pc', [session(deskSession, 'Fix the build')]);
    desk.side.db.exec(inboxTable);
    const laptop = await node('travel-laptop');
    const got: PeerAlert[] = [];
    laptop.peers.subscribeAlerts((alert) => got.push(alert));
    await pair(desk, laptop);
    await waitFor(() => lastSessions(laptop.seen, desk.devices.identity().deviceId).includes('Fix the build'));
    inboxEvent(desk.side, 'prompt', '**Fix** the build');
    inboxEvent(desk.side, 'finished', 'Finished');
    inboxEvent(desk.side, 'question', 'Which `build`\r\n\tdo **you** want?\u001b');
    inboxEvent(desk.side, 'permission', 'x'.repeat(5000));
    await waitFor(() => got.length === 3);
    expect(got.map((alert) => alert.text)).toEqual(['Finished: Fix the build', 'Which build do you want?', `${'x'.repeat(299)}…`]);
    const plain = { type: 'alert', id: 1, sessionId: deskSession, name: 'Fix the build', project: null, kind: 'question', at: 1, seen: false };
    expect(readLink(JSON.stringify(plain))).toEqual(plain);
    expect(readLink(JSON.stringify({ ...plain, text: 'x'.repeat(301) }))).toEqual(plain);
  });

  test('an alert ends with the answer or with a look at the Session on its PC, and a look before it came makes it seen', async () => {
    const desk = await node('desk-pc', [session(deskSession, 'Fix the build')]);
    desk.side.db.exec(inboxTable);
    const laptop = await node('travel-laptop');
    const got: PeerAlert[] = [];
    const ends: PeerAlertEnd[] = [];
    laptop.peers.subscribeAlerts((alert) => got.push(alert));
    laptop.peers.subscribeAlertEnds((end) => ends.push(end));
    await pair(desk, laptop);
    const deskId = desk.devices.identity().deviceId;
    const stateThere = () => laptop.peers.list(deskId).states[deskSession];
    await waitFor(() => lastSessions(laptop.seen, deskId).includes('Fix the build'));
    const asks: SessionState = { ...idle, state: 'needs-you', needs: { kind: 'question', detail: null }, viewing: false, seenAt: 1 };
    inboxEvent(desk.side, 'question');
    await waitFor(() => got.length === 1);
    desk.states.set(deskSession, { ...asks, state: 'running', needs: null });
    await waitFor(() => stateThere()?.state === 'running');
    desk.states.set(deskSession, asks);
    await waitFor(() => stateThere()?.needs?.kind === 'question');
    expect(ends).toEqual([]);
    desk.states.set(deskSession, { ...asks, state: 'running', needs: null });
    await waitFor(() => ends.length === 1);
    inboxEvent(desk.side, 'finished');
    await waitFor(() => got.length === 2);
    desk.states.set(deskSession, { ...idle, viewing: false, seenAt: 1 });
    await waitFor(() => stateThere()?.state === 'idle');
    expect(ends).toHaveLength(1);
    const looked = { ...idle, viewing: false, seenAt: Date.now() + 60_000 };
    desk.states.set(deskSession, looked);
    await waitFor(() => ends.length === 2);
    expect(ends).toEqual([{ device: deskId, sessionId: deskSession }, { device: deskId, sessionId: deskSession }]);
    inboxEvent(desk.side, 'finished');
    await waitFor(() => got.length === 3);
    expect(got.map((alert) => alert.seen)).toEqual([false, false, true]);
  });

  test('an alert of a Session that shows on a PC with nobody at it counts as not seen, and only the answer or a new look ends it', async () => {
    const desk = await node('desk-pc', [session(deskSession, 'Fix the build')]);
    desk.side.db.exec(inboxTable);
    const laptop = await node('travel-laptop');
    const got: PeerAlert[] = [];
    const ends: PeerAlertEnd[] = [];
    laptop.peers.subscribeAlerts((alert) => got.push(alert));
    laptop.peers.subscribeAlertEnds((end) => ends.push(end));
    await pair(desk, laptop);
    const deskId = desk.devices.identity().deviceId;
    const there = async (state: SessionState): Promise<void> => {
      desk.states.set(deskSession, state);
      await waitFor(() => laptop.peers.list(deskId).states[deskSession]?.seenAt === state.seenAt && laptop.peers.list(deskId).states[deskSession]?.state === state.state);
    };
    await waitFor(() => lastSessions(laptop.seen, deskId).includes('Fix the build'));
    const shown: SessionState = { ...idle, viewing: true, seenAt: Date.now() + 1000 };
    await there(shown);
    inboxEvent(desk.side, 'finished');
    await waitFor(() => got.length === 1);
    desk.person.input = Date.now() - 2 * 60_000;
    inboxEvent(desk.side, 'finished');
    await waitFor(() => got.length === 2);
    expect(got.map((alert) => alert.seen)).toEqual([true, false]);
    await there({ ...shown, seenAt: Date.now() + 2000 });
    await there({ ...shown, viewing: false, seenAt: Date.now() + 3000 });
    expect(ends).toEqual([]);
    await there({ ...shown, seenAt: Date.now() + 4000 });
    expect(ends).toEqual([{ device: deskId, sessionId: deskSession }]);
    inboxEvent(desk.side, 'question');
    await waitFor(() => got.length === 3);
    await there({ ...shown, state: 'needs-you', needs: { kind: 'question', detail: null } });
    expect(ends).toHaveLength(1);
    await there({ ...shown, state: 'running' });
    expect(ends).toHaveLength(2);
  });

  test('a PC that turns off Prompts from other devices stops the stream and deletes the copies', async () => {
    const desk = await node('desk-pc', [session(deskSession, 'Fix the build')]);
    const laptop = await node('travel-laptop');
    await pair(desk, laptop);
    createDrafts(desk.side.db).save(deskSession, draftOf('Fix the flaky test'));
    await waitFor(() => laptop.peers.prompts().length === 1);
    laptop.settings.set({ promptsFromDevices: false });
    const rows = () => Number(laptop.side.db.prepare('SELECT COUNT(*) AS count FROM peer_prompts').get()?.count);
    expect(rows()).toBe(0);
    createDrafts(desk.side.db).save('tab:demo', draftOf('Write the notes'));
    await pause(300);
    expect(rows()).toBe(0);
  });

  test('a share that is off sends nothing, and a share that goes off stops the stream and clears the copy', async () => {
    const desk = await node('desk-pc', [session(deskSession, 'Fix the build')]);
    desk.settings.set({ shares: { prompts: false } });
    const laptop = await node('travel-laptop');
    await pair(desk, laptop);
    const deskId = desk.devices.identity().deviceId;
    createDrafts(desk.side.db).save(deskSession, draftOf('Fix the flaky test'));
    await waitFor(() => lastSessions(laptop.seen, deskId).includes('Fix the build'));
    await pause(300);
    expect(laptop.peers.prompts()).toEqual([]);
    desk.settings.set({ shares: { prompts: false, sessions: false } });
    await waitFor(() => laptop.peers.count(deskId) === 0);
    desk.sessions.add(session('aaaaaaaa-0000-4000-8000-000000000002', 'Add the tests'));
    await pause(300);
    expect(laptop.peers.count(deskId)).toBe(0);
    expect(lastSessions(laptop.seen, deskId)).toEqual([]);
  });

  test('a device-added from a PC with the devices share becomes pending, and a device-removed removes', async () => {
    const desk = await node('desk-pc');
    const laptop = await node('travel-laptop');
    const tablet = await node('spare-pc');
    await pair(desk, laptop);
    await pair(desk, tablet);
    const tabletId = tablet.devices.identity().deviceId;
    await waitFor(() => laptop.devices.trust.get(tabletId)?.state === 'pending');
    expect(laptop.devices.trust.get(tabletId)?.addedBy).toBe(desk.devices.identity().deviceId);
    laptop.devices.trust.setState(tabletId, 'trusted');
    desk.devices.trust.setState(tabletId, 'removed');
    await waitFor(() => laptop.devices.trust.get(tabletId)?.state === 'removed');
    await pause(5);
    laptop.devices.trust.pair(tablet.devices.card(), Date.now());
    desk.settings.set({ shares: { devices: false } });
    desk.settings.set({ shares: {} });
    await pause(300);
    expect(laptop.devices.trust.get(tabletId)?.state).toBe('trusted');
  });

  test('a Device that you remove and pair again on one PC waits for your yes on the other PC again, and an old message changes nothing', async () => {
    const desk = await node('desk-pc');
    const laptop = await node('travel-laptop');
    const tablet = await node('spare-pc');
    await pair(desk, laptop);
    await pair(desk, tablet);
    const deskId = desk.devices.identity().deviceId;
    const tabletId = tablet.devices.identity().deviceId;
    const onLaptop = () => laptop.devices.trust.get(tabletId);
    await waitFor(() => onLaptop()?.state === 'pending');
    laptop.devices.trust.setState(tabletId, 'trusted');
    laptop.devices.trust.setShares(tabletId, { control: false });
    desk.devices.trust.setState(tabletId, 'removed');
    await waitFor(() => onLaptop()?.state === 'removed');
    const removedAt = Date.now();
    await pause(5);
    desk.devices.trust.pair(tablet.devices.card(), Date.now());
    await waitFor(() => onLaptop()?.state === 'pending');
    expect(onLaptop()).toMatchObject({ addedBy: deskId, shares: null });
    expect(onLaptop()?.addedAt).toBeGreaterThan(removedAt);
    desk.settings.set({ shares: { devices: false } });
    laptop.devices.trust.setState(tabletId, 'removed');
    await pause(100);
    expect(desk.devices.trust.get(tabletId)?.state).toBe('trusted');
    desk.settings.set({ shares: {} });
    await pause(300);
    expect(onLaptop()?.state).toBe('removed');
  });

  test('a PC that cannot prove the key of the stored device gets no data', async () => {
    const desk = await node('desk-pc', [session(deskSession, 'Fix the build')]);
    const laptop = await node('travel-laptop');
    const stranger = await node('spare-pc');
    await pair(desk, laptop);
    const deskId = desk.devices.identity().deviceId;
    await waitFor(() => laptop.peers.online(deskId));
    expect(laptop.devices.trust.pair({ ...desk.devices.card(), publicKey: stranger.devices.card().publicKey }, Date.now())).toBeNull();
    laptop.side.db.prepare('UPDATE devices SET public_key = ? WHERE device_id = ?').run(stranger.devices.card().publicKey, deskId);
    laptop.devices.trust.looksChanged();
    await waitFor(() => !laptop.peers.online(deskId));
    desk.sessions.add(session('aaaaaaaa-0000-4000-8000-000000000002', 'Add the tests'));
    await pause(400);
    expect(laptop.peers.online(deskId)).toBe(false);
    expect(lastSessions(laptop.seen, deskId)).not.toContain('Add the tests');
  });

  test('a new name, icon, and color of A reach the trust store of B with no new pairing, a hello with a bad field changes nothing, and a local pick on B stays', async () => {
    const desk = await node('desk-pc');
    const laptop = await node('travel-laptop');
    await pair(desk, laptop);
    const deskId = desk.devices.identity().deviceId;
    await waitFor(() => laptop.peers.online(deskId) && desk.peers.online(laptop.devices.identity().deviceId));
    desk.settings.set({ name: 'desk-pc-new', icon: 'tower', color: '#3fb68b' });
    await waitFor(() => laptop.devices.trust.get(deskId)?.name === 'desk-pc-new');
    expect(laptop.devices.trust.get(deskId)).toMatchObject({ name: 'desk-pc-new', icon: 'tower', color: '#3fb68b' });
    await desk.peers.close();
    const headers = desk.devices.signer().headersFor(laptop.devices.identity().deviceId, 'GET', linkPath);
    const ws = new WebSocket(`ws://127.0.0.1:${laptop.devices.port() ?? 0}${linkPath}`, { headers });
    closers.push(() => ws.close());
    await new Promise((resolve, reject) => {
      ws.on('open', resolve);
      ws.on('error', reject);
    });
    ws.send(JSON.stringify({ type: 'hello', v: 1, version: '0.7.0', build: 2, device: { name: 'desk-pc-bad', icon: 'tower', color: 'blue', kind: 'pc' } }));
    await waitFor(() => laptop.devices.trust.get(deskId)?.version === '0.7.0');
    expect(laptop.devices.trust.get(deskId)).toMatchObject({ name: 'desk-pc-new', icon: 'tower', color: '#3fb68b' });
    laptop.settings.looks({ [deskId]: { name: 'desk-pc-new', icon: 'rocket', color: null } });
    ws.send(JSON.stringify({ type: 'hello', v: 1, version: '0.7.1', build: 2, device: { name: 'desk-pc-new', icon: 'tower', color: '#3fb68b', kind: 'pc' } }));
    await waitFor(() => laptop.devices.trust.get(deskId)?.version === '0.7.1');
    expect(laptop.devices.trust.get(deskId)).toMatchObject({ name: 'desk-pc-new', icon: 'rocket', kind: 'pc' });
  });

  test('a short break of the network does not show: the other PC stays online with its states, and the link comes back when the other PC calls', async () => {
    const desk = await node('desk-pc', [session(deskSession, 'Fix the build')], 10_000, 10, { first: 200, grace: 3_000 });
    const laptop = await node('travel-laptop', [], 10_000, 10, { first: 20_000, max: 20_000, grace: 3_000 });
    await pair(desk, laptop);
    const [toDesk, toLaptop] = [await lineTo(desk.devices.port() ?? 0), await lineTo(laptop.devices.port() ?? 0)];
    for (const [on, other, line] of [[laptop, desk, toDesk], [desk, laptop, toLaptop]] as const) on.devices.trust.pair({ ...other.devices.card(), origin: line.origin }, Date.now());
    const deskId = desk.devices.identity().deviceId;
    desk.states.set(deskSession, { ...idle, state: 'running', busy: true });
    const running = (): boolean => laptop.peers.list(deskId).states[deskSession]?.state === 'running';
    await waitFor(() => running() && desk.peers.online(laptop.devices.identity().deviceId));
    const from = laptop.seen.length;
    for (const line of [toDesk, toLaptop]) line.cut();
    const at = Date.now();
    await pause(100);
    expect([laptop.peers.online(deskId), running()]).toEqual([true, true]);
    desk.states.set(deskSession, { ...idle, turnEnd: 5 });
    await waitFor(() => !running());
    expect(Date.now() - at).toBeLessThan(2_500);
    await pause(3_200);
    const shown = laptop.seen.slice(from).filter((message) => (message.type === 'peer-sessions' || message.type === 'peer-states') && message.device === deskId);
    expect(shown.filter((message) => 'online' in message && message.online === false)).toEqual([]);
    expect(shown.filter((message) => message.type === 'peer-sessions' && message.states[deskSession] === undefined)).toEqual([]);
    expect(laptop.peers.online(deskId)).toBe(true);
    await desk.peers.close();
    await desk.devices.close();
    await waitFor(() => !laptop.peers.online(deskId));
    expect(laptop.peers.list(deskId)).toMatchObject({ online: false, states: {} });
  });

  test('two PCs that dial at the same moment on a line of more than a second find each other, and do not end the dial of each other again and again', async () => {
    const waits = { first: 100, max: 200 };
    const desk = await node('desk-pc', [session(deskSession, 'Fix the build')], 10_000, 10, waits);
    const laptop = await node('travel-laptop', [], 10_000, 10, waits);
    await pair(desk, laptop);
    const [deskId, laptopId] = [desk.devices.identity().deviceId, laptop.devices.identity().deviceId];
    await waitFor(() => lastSessions(laptop.seen, deskId).includes('Fix the build') && desk.peers.online(laptopId));
    const [toDesk, toLaptop] = [await lineTo(desk.devices.port() ?? 0, 1_100), await lineTo(laptop.devices.port() ?? 0, 1_100)];
    for (const [on, other, line] of [[laptop, desk, toDesk], [desk, laptop, toLaptop]] as const) on.devices.trust.pair({ ...other.devices.card(), origin: line.origin }, Date.now());
    desk.sessions.add(session('aaaaaaaa-0000-4000-8000-000000000002', 'Add the tests'));
    laptop.sessions.add(session('aaaaaaaa-0000-4000-8000-000000000003', 'Write the notes'));
    await waitFor(() => lastSessions(laptop.seen, deskId).includes('Add the tests') && lastSessions(desk.seen, laptopId).includes('Write the notes'), 9_000);
  }, 20_000);

  test('the link of A turns off while B holds an open link into A', async () => {
    const desk = await node('desk-pc');
    const laptop = await node('travel-laptop');
    await pair(desk, laptop);
    const deskId = desk.devices.identity().deviceId;
    await waitFor(() => laptop.peers.online(deskId) && desk.peers.online(laptop.devices.identity().deviceId));
    await pause(300);
    await desk.devices.setEnabled(false);
    expect(desk.devices.link().state).toBe('off');
    await waitFor(() => !laptop.peers.online(deskId));
  });

  test('a PC that sleeps answers no ping, so it is offline soon, also while its own link into this PC looks open', async () => {
    const desk = await node('desk-pc', [], 60);
    const laptop = await node('travel-laptop');
    await laptop.devices.setEnabled(false);
    await pair(desk, laptop);
    const laptopId = laptop.devices.identity().deviceId;
    const headers = laptop.devices.signer().headersFor(desk.devices.identity().deviceId, 'GET', linkPath);
    const ws = new WebSocket(`ws://127.0.0.1:${desk.devices.port() ?? 0}${linkPath}`, { headers, autoPong: false });
    ws.on('ping', () => {});
    await waitFor(() => desk.peers.online(laptopId));
    await waitFor(() => !desk.peers.online(laptopId));
  });

  test('an unknown kind and an unknown field do not end the link, and a link with no signature is refused', async () => {
    const desk = await node('desk-pc', [session(deskSession, 'Fix the build')]);
    const laptop = await node('travel-laptop');
    await laptop.devices.setEnabled(false);
    await pair(desk, laptop);
    const port = desk.devices.port() ?? 0;
    const unsigned = await new Promise<string>((resolve) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}${linkPath}`);
      ws.on('error', (error) => resolve(error.message));
      ws.on('open', () => resolve('open'));
    });
    expect(unsigned).toContain('401');
    expect((await fetch(`http://127.0.0.1:${port}${alertsPath}?cursor=0`)).status).toBe(401);
    const headers = laptop.devices.signer().headersFor(desk.devices.identity().deviceId, 'GET', linkPath);
    const ws = new WebSocket(`ws://127.0.0.1:${port}${linkPath}`, { headers });
    const got: string[] = [];
    ws.on('message', (data) => got.push(String(data)));
    await new Promise((resolve) => ws.on('open', resolve));
    ws.send(JSON.stringify({ type: 'teleport', to: 'mars' }));
    ws.send('not json');
    ws.send(JSON.stringify({ type: 'subscribe', what: ['sessions', 'weather'], color: 'blue' }));
    await waitFor(() => got.some((text) => readLink(text)?.type === 'sessions'));
    const sessions = got.map(readLink).find((message) => message?.type === 'sessions');
    expect(sessions).toMatchObject({ full: true, sessions: [{ name: 'Fix the build' }] });
    expect(ws.readyState).toBe(WebSocket.OPEN);
    const closedWith = new Promise<number>((resolve) => ws.on('close', (code) => resolve(code)));
    for (let index = 0; index < 150; index++) ws.send(JSON.stringify({ type: 'teleport', index }));
    expect(await closedWith).toBe(4008);
  });

  test('a changed setting of A reaches B with the time and the Device of the change, and a share or a switch that is off stops it', async () => {
    const desk = await node('desk-pc');
    const laptop = await node('travel-laptop');
    const deskId = desk.devices.identity().deviceId;
    const entry = (value: number): SyncEntry => ({ id: 'keepGoingMinutes', at: value, by: deskId, value });
    const fake = () => {
      const listeners = new Set<(news: SyncNews) => void>();
      const made = { rows: [] as SyncEntry[], on: true, taken: [] as Array<{ from: string; entries: readonly SyncEntry[] }>, tell: (news: SyncNews) => listeners.forEach((listener) => listener(news)) };
      const sync: SettingsSync = { entries: () => made.rows, take: (from, entries) => void made.taken.push({ from, entries }), wants: (shares) => (made.on && shares.settings ? 'helpers' : null), subscribe: (listener) => (listeners.add(listener), () => listeners.delete(listener)), close: () => {} };
      return { made, sync };
    };
    const [a, b] = [fake(), fake()];
    a.made.rows = [entry(20)];
    desk.peers.sync(a.sync);
    laptop.peers.sync(b.sync);
    await pair(desk, laptop);
    await waitFor(() => b.made.taken.length > 0);
    expect(b.made.taken).toEqual([{ from: deskId, entries: [entry(20)] }]);
    a.made.rows = [entry(30)];
    a.made.tell({ ids: new Set(['keepGoingMinutes']), from: laptop.devices.identity().deviceId });
    await pause(100);
    expect(b.made.taken.length).toBe(1);
    a.made.tell({ ids: new Set(['keepGoingMinutes']), from: null });
    await waitFor(() => b.made.taken.length === 2);
    desk.settings.set({ shares: { settings: false } });
    a.made.tell({ ids: null, from: null });
    await pause(100);
    expect(b.made.taken.length).toBe(2);
    b.made.on = false;
    laptop.settings.set({});
    await pause(50);
    desk.settings.set({ shares: {} });
    a.made.tell({ ids: null, from: null });
    await pause(100);
    expect(b.made.taken.length).toBe(2);
    b.made.on = true;
    laptop.settings.set({});
    await waitFor(() => b.made.taken.length > 2);
  });
});

describe('alerts for the phone', () => {
  test('a long poll gives a new Alert event one time, skips the events that do not alert, and refuses a device without the sessions share', async () => {
    const side = store('alerts');
    side.db.exec(inboxTable);
    const add = (kind: string, change: { start?: string; late?: number; read?: number; session?: string } = {}) => side.db.prepare('INSERT INTO ext_inbox_events (kind, session_id, at, text, turn_start, late, start_read) VALUES (?, ?, ?, ?, ?, ?, ?)').run(kind, change.session ?? deskSession, 1000, 'Fix the build', change.start ?? null, change.late ?? 0, change.read ?? 0);
    const unimportant = 'aaaaaaaa-0000-4000-8000-000000000002';
    add('finished');
    const phone: Device = { deviceId: '00000000-0000-4000-8000-000000000009', name: 'pocket-phone', kind: 'phone', icon: 'phone', color: null, publicKey: 'AA==', origin: null, address: null, state: 'trusted', addedAt: 1, addedBy: null, lastSeen: null, version: null, shares: null };
    let sessionsOn = true;
    const route = alertsRoute({ reader: alertReader(side.db, () => 'Fix the build', (sessionId) => sessionId === unimportant), trust: { trusted: () => phone }, shares: () => ({ ...sharesFor('phone', {}, null), sessions: sessionsOn }), holdMs: 300, tickMs: 20 });
    const server = http.createServer((req, res) => void route.handle(req, res, { device: phone, body: Buffer.alloc(0) }));
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    closers.push(() => new Promise((resolve) => server.close(resolve)));
    const port = (server.address() as { port: number }).port;
    const get = async (query: string) => {
      const answer = await fetch(`http://127.0.0.1:${port}${alertsPath}${query}`);
      return { status: answer.status, body: (await answer.json()) as unknown };
    };
    expect((await get('')).body).toEqual({ cursor: 1, alerts: [] });
    const waiting = get('?cursor=1');
    await pause(60);
    add('prompt');
    add('finished', { start: 'scheduled' });
    add('error', { late: 1 });
    add('plan', { read: 1 });
    add('permission', { session: unimportant });
    add('question');
    expect((await waiting).body).toEqual({ cursor: 7, alerts: [{ id: 7, sessionId: deskSession, name: 'Fix the build', kind: 'question', at: 1000 }] });
    expect((await get('?cursor=7')).body).toEqual({ cursor: 7, alerts: [] });
    expect((await get('?cursor=../1')).status).toBe(400);
    sessionsOn = false;
    expect((await get('?cursor=7')).status).toBe(403);
  });

  test('the phone gets no Alert that you saw or answered already, waits while you look at the Session on the PC, and hears which of its notifications are done', async () => {
    const side = store('alerts-seen');
    side.db.exec(inboxTable);
    let now = 1_000_000;
    const other = 'aaaaaaaa-0000-4000-8000-000000000003';
    const add = (kind: string, session: string | null = deskSession) => Number(side.db.prepare('INSERT INTO ext_inbox_events (kind, session_id, at, text, open, turn_start, late, start_read) VALUES (?, ?, ?, ?, ?, NULL, 0, 0)').run(kind, session, now, 'Fix the build', kind === 'question' ? 1 : 0).lastInsertRowid);
    const phone: Device = { deviceId: '00000000-0000-4000-8000-000000000009', name: 'pocket-phone', kind: 'phone', icon: 'phone', color: null, publicKey: 'AA==', origin: null, address: null, state: 'trusted', addedAt: 1, addedBy: null, lastSeen: null, version: null, shares: null };
    const looked = new Map<string, number>();
    const views = new Map<string, string[]>();
    let input = 0;
    const reader = alertReader(side.db, () => 'Fix the build', () => false, (sessionId) => looked.get(sessionId) ?? 0);
    const route = alertsRoute({ reader, looks: { viewers: (sessionId) => views.get(sessionId) ?? [], lastInput: () => input }, trust: { trusted: () => phone }, shares: () => sharesFor('phone', {}, null), now: () => now, holdMs: 0, tickMs: 20 });
    const server = http.createServer((req, res) => void route.handle(req, res, { device: phone, body: Buffer.alloc(0) }));
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    closers.push(() => new Promise((resolve) => server.close(resolve)));
    const port = (server.address() as { port: number }).port;
    const get = async (query: string) => (await (await fetch(`http://127.0.0.1:${port}${alertsPath}?${query}`)).json()) as { cursor: number; alerts: { id: number }[]; read?: number[] };
    const ids = async (query: string) => (await get(query)).alerts.map((alert) => alert.id);

    const finished = add('finished');
    views.set(deskSession, [`remote:${phone.deviceId}:main`]);
    expect(await get('cursor=0')).toEqual({ cursor: finished, alerts: [] });
    views.set(deskSession, ['main']);
    input = now - 1000;
    expect(await get('cursor=0')).toEqual({ cursor: 0, alerts: [] });
    now += 31_000;
    expect(await ids('cursor=0')).toEqual([finished]);
    expect((await get(`cursor=${finished}&shown=${finished}`)).read).toBeUndefined();
    looked.set(deskSession, now);
    expect(await ids('cursor=0')).toEqual([]);
    expect((await get(`cursor=${finished}&shown=${finished}`)).read).toEqual([finished]);
    views.clear();

    now += 1000;
    const question = add('question', other);
    const limit = add('limit', null);
    expect(await ids(`cursor=${finished}`)).toEqual([question, limit]);
    expect((await get(`cursor=${limit}&shown=${question},${limit}`)).read).toBeUndefined();
    side.db.prepare('UPDATE ext_inbox_events SET open = 0 WHERE id = ?').run(question);
    side.db.prepare('UPDATE ext_inbox_events SET start_read = 1 WHERE id = ?').run(limit);
    expect((await get(`cursor=${limit}&shown=${question},${limit},999`)).read).toEqual([question, limit, 999]);
    expect(await ids(`cursor=${finished}`)).toEqual([]);
  });
});

describe('chunks', () => {
  test('a chunk holds at most the count and the bytes, and one large item still goes alone', () => {
    const sizes = [400, 400, 400, 900, 100, 100, 100];
    expect(chunked(sizes, 3, (size) => size, 1000)).toEqual([[400, 400], [400], [900, 100], [100, 100]]);
    expect(chunked([], 3, () => 1, 10)).toEqual([[]]);
    expect(chunked([5000, 1], 3, (size) => size, 1000)).toEqual([[5000], [1]]);
  });
});

describe('link messages', () => {
  test('a bad entry drops alone, and an unknown kind reads as nothing', () => {
    expect(readLink(JSON.stringify({ type: 'something-new', a: 1 }))).toBeNull();
    const read = readLink(JSON.stringify({ type: 'prompts', full: false, cursor: 5, entries: [{ id: 'sent:a:b', kind: 'sent', text: 'Fix the build', at: 1, remoteSession: 'a', project: null, extra: true }, { id: 'x', kind: 'sent', text: 'y'.repeat(20_001), at: 2 }, { id: 'z', kind: 'odd', text: 'z', at: 3 }], future: 1 }));
    expect(read).toEqual({ type: 'prompts', full: false, cursor: 5, more: false, removed: [], entries: [{ id: 'sent:a:b', kind: 'sent', text: 'Fix the build', at: 1, remoteSession: 'a', project: null }] });
  });
});

describe('the prompts source', () => {
  test('the cursor gives each entry one time, and an emptied Draft is a removal', () => {
    const side = store('source');
    const drafts = createDrafts(side.db);
    const sent = createSentPrompts(side.db);
    const source = createPromptSource(side.db, () => 'C:\\work\\demo');
    sent.record(deskSession, 'bbbbbbbb-0000-4000-8000-000000000001', [{ kind: 'text', text: 'Fix the build' }]);
    drafts.save(deskSession, draftOf('Fix the flaky test'));
    const first = source.since(null, Date.now() + 10);
    expect(first.entries.map((entry) => entry.text).sort()).toEqual(['Fix the build', 'Fix the flaky test']);
    const second = source.since(first.cursor, Date.now() + 20);
    expect(second.entries).toEqual([]);
    side.db.prepare('UPDATE drafts SET text = ?, data = ?, saved_at = ? WHERE owner = ?').run('', JSON.stringify(draftOf('')), first.cursor + 5, deskSession);
    side.db.prepare('INSERT INTO unsent_drafts (id, project, session_id, time, parts) VALUES (?, ?, ?, ?, ?)').run('u1', 'C:\\work\\demo', null, first.cursor + 5, JSON.stringify([{ kind: 'text', text: 'Add the tests' }]));
    side.db.prepare('INSERT INTO unsent_drafts (id, project, session_id, time, parts) VALUES (?, ?, ?, ?, ?)').run('u2', 'C:\\work\\demo', null, first.cursor + 1_000_000, JSON.stringify([{ kind: 'text', text: 'Later text' }]));
    const third = source.since(first.cursor, first.cursor + 100);
    expect(third.entries.map((entry) => entry.text)).toEqual(['Add the tests']);
    expect(third.removed).toEqual([`draft:${deskSession}`]);
    expect(source.since(third.cursor, third.cursor + 50).entries).toEqual([]);
  });
});

describe('history with other devices', () => {
  test('entries of another device come after this Session, by time, and the same text shows one time', async () => {
    const side = store('history');
    const sent = createSentPrompts(side.db);
    sent.record(deskSession, 'bbbbbbbb-0000-4000-8000-000000000001', [{ kind: 'text', text: 'Fix the build' }]);
    const at = Date.now();
    const remote = [
      { deviceId: 'laptop', kind: 'unsent' as const, text: 'Draft on the laptop', at: at + 5_000, remoteSession: null },
      { deviceId: 'laptop', kind: 'sent' as const, text: 'Fix the build', at: at + 6_000, remoteSession: null },
      { deviceId: 'laptop', kind: 'sent' as const, text: 'Old laptop prompt', at: at - 60_000, remoteSession: null },
      { deviceId: 'tablet', kind: 'unsent' as const, text: 'Old laptop prompt', at: at - 70_000, remoteSession: null },
    ];
    const history = createHistory({ db: side.db, claudeFolder: path.join(tmp, 'claude'), sessions: { list: () => [{ sessionId: deskSession, file: path.join(tmp, 'none.jsonl'), origin: 'harness', project: { path: 'C:\\work\\demo' } }] }, devices: () => remote });
    const entries = await history.entries(deskSession, null);
    expect(entries.map((entry) => [entry.parts.map((part) => part.text).join(''), entry.device ?? 'here'])).toEqual([
      ['Fix the build', 'here'],
      ['Draft on the laptop', 'laptop'],
      ['Old laptop prompt', 'laptop'],
    ]);
  });
});
