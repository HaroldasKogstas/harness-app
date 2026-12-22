import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { WebSocket } from 'ws';
import type { PeerAlert, PeerAlertEnd } from '@harness/extension-api';
import type { ServerMessage } from '@harness/protocol';
import { sharesFor } from '@harness/protocol/devices';
import { draftOf } from '@harness/protocol/draft';
import type { KeepWarmView } from '@harness/protocol/keep-warm';
import type { KeepGoingView, ListedSession, MarksView, SessionListEvent, SessionState, SessionStateEvent } from '@harness/protocol/sessions';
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

type Node = { name: string; person: { input: number }; devices: Devices; side: SideStore; settings: ReturnType<typeof settingsOf>; sessions: ReturnType<typeof sessionList>; states: ReturnType<typeof stateSource>; peers: PeerLink; marks: ReturnType<typeof views<MarksView>>; waiting: Set<string>; seen: ServerMessage[]; repos: { found(repos: Record<string, string | null>): void } };

async function node(name: string, sessions: ListedSession[] = []): Promise<Node> {
  const side = store(name);
  const settings = settingsOf(name);
  const devices = openDevices({ dataDir: path.join(tmp, name), db: side.db, settings, tailscale: fakeTailscale(), hostName: name, log: () => {}, protect: () => {} });
  closers.push(() => devices.close());
  await waitFor(() => devices.link().state === 'on');
  const list = sessionList(sessions);
  const states = stateSource();
  const repoListeners = new Set<(repos: Record<string, string | null>) => void>();
  const repos = { found: (found: Record<string, string | null>) => repoListeners.forEach((listener) => listener(found)) };
  const marks = views<MarksView>({ sessions: {}, projects: {} });
  const waiting = new Set<string>();
  const person = { input: Date.now() };
  const peers = openPeerLink({ lastInput: () => person.input, onRepos: (listener) => (repoListeners.add(listener), () => repoListeners.delete(listener)), devices, db: side.db, settings, sessions: list, states, marks, waiting: { of: (sessionId) => waiting.has(sessionId), subscribe: () => () => {} }, version: '0.6.0', build: 1, log: () => {}, waits: { first: 30, max: 120 }, pollMs: 40, flushMs: 10 });
  closers.push(() => peers.close());
  const seen: ServerMessage[] = [];
  peers.attach((message) => seen.push(message), 'main');
  return { name, person, devices, side, settings, sessions: list, states, peers, marks, waiting, seen, repos };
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

const lastSessions = (seen: ServerMessage[], device: string): string[] => {
  const last = seen.filter((message) => message.type === 'peer-sessions' && message.device === device).at(-1);
  return last?.type === 'peer-sessions' ? last.sessions.map((item) => item.name ?? '') : [];
};

const deskSession = 'aaaaaaaa-0000-4000-8000-000000000001';

const inboxTable = 'CREATE TABLE ext_inbox_events (id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, session_id TEXT, at INTEGER NOT NULL, text TEXT NOT NULL, turn_start TEXT, late INTEGER NOT NULL DEFAULT 0, start_read INTEGER NOT NULL DEFAULT 0)';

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
  });

  test('the marks, the switches, the worktree, the file, the Fork link, the wait with the look at it, and the share Agents of A reach B, also when they change', async () => {
    const source = 'aaaaaaaa-0000-4000-8000-00000000000a';
    const listed: ListedSession = { ...session(deskSession, 'Fix the build'), worktree: 'fix-build', link: { kind: 'fork', source, forkPoint: null } };
    const desk = await node('desk-pc', [listed]);
    const keepGoing = views<Record<string, KeepGoingView>>({});
    const keepWarm = views<Record<string, KeepWarmView>>({});
    desk.peers.follow({ keepGoing, keepWarm });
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
    laptop.devices.trust.update(phone, { shares: { sessions: false } });
    await waitFor(() => lastSessions(got, laptopId).length === 0);
    expect(desk.peers.sees(laptopId, phone)).toBe(false);
  });

  test('a message of an older Harness has no marks and no word about Agents, and a wrong new field does not drop the Session', () => {
    const row = { sessionId: deskSession, name: 'Fix the build', project: { path: 'C:\\work\\demo', name: 'demo' }, folder: 'C:\\work\\demo', created: 1, lastActivity: 2, origin: 'harness', length: 3 };
    const read = (sessions: unknown[]) => readLink(JSON.stringify({ type: 'sessions', full: true, sessions, removed: [], states: {} }));
    expect(read([row])).toEqual({ type: 'sessions', full: true, sessions: [row], removed: [], states: {} });
    expect(read([{ ...row, marks: 'pinned', keepWarm: { until: 'soon' }, link: { kind: 'fork' }, file: 7 }])).toMatchObject({ sessions: [{ sessionId: deskSession, name: 'Fix the build' }] });
    expect(readLink('{"type":"gives","control":true}')).toEqual({ type: 'gives', control: true });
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

  test('a PC that cannot prove the key of the stored device gets no data', async () => {
    const desk = await node('desk-pc', [session(deskSession, 'Fix the build')]);
    const laptop = await node('travel-laptop');
    const stranger = await node('spare-pc');
    await pair(desk, laptop);
    const deskId = desk.devices.identity().deviceId;
    await waitFor(() => laptop.peers.online(deskId));
    expect(laptop.devices.trust.pair({ ...desk.devices.card(), publicKey: stranger.devices.card().publicKey }, Date.now())).toBeNull();
    laptop.side.db.prepare('UPDATE devices SET public_key = ? WHERE device_id = ?').run(stranger.devices.card().publicKey, deskId);
    laptop.devices.trust.update(deskId, {});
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
    laptop.devices.trust.update(deskId, { icon: 'rocket' });
    ws.send(JSON.stringify({ type: 'hello', v: 1, version: '0.7.1', build: 2, device: { name: 'desk-pc-new', icon: 'tower', color: '#3fb68b', kind: 'pc' } }));
    await waitFor(() => laptop.devices.trust.get(deskId)?.version === '0.7.1');
    expect(laptop.devices.trust.get(deskId)).toMatchObject({ name: 'desk-pc-new', icon: 'rocket', kind: 'pc' });
  });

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
