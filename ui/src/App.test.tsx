import { emptyTerminals, type TerminalsState } from '@harness/protocol/terminals';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, onTestFinished, test, vi } from 'vitest';
import { defineUi, z, type UiApi } from '@harness/extension-api';
import type { ClientMessage, ServerMessage } from '@harness/protocol';
import { sharesFor, type PeerSession } from '@harness/protocol/devices';
import { noProjectSettings, type ModelList } from '@harness/protocol/launch';
import type { ListedSession } from '@harness/protocol/sessions';
import { defaultSettings, pageSettings, type Zoom } from '@harness/protocol/settings';
import type { TabsState } from '@harness/protocol/tabs';
import { draftText, type Draft } from '@harness/protocol/draft';
import { App } from './App.tsx';
import { hostBar } from './compact/frameBar.ts';
import { frameHeld, frameInput } from './remote/newPage.ts';
import { listOnPhone } from './compact/nav.ts';
import type { UiExtensionEntry } from './extensions.tsx';

const page = vi.hoisted((): { remote: { view: 'window' } | null } => ({ remote: null }));
vi.mock('./bridge.ts', async (importOriginal) => {
  const { remote: _, ...original } = await importOriginal<typeof import('./bridge.ts')>();
  return {
    ...original,
    get remote() {
      return page.remote;
    },
  };
});

const sample: UiExtensionEntry = { name: 'sample', load: () => import('../../test/extensions/sample/ui.tsx') };
const broken: UiExtensionEntry = { name: 'broken', load: () => import('../../test/extensions/broken/ui.tsx') };

const modelList: ModelList = {
  top: [
    { id: 'claude-fable-5-2', name: 'Fable 5.2', note: '' },
    { id: 'claude-opus-5-5', name: 'Opus 5.5', note: 'Best for everyday, complex tasks' },
    { id: 'claude-sonnet-5-5', name: 'Sonnet 5.5', note: 'Efficient for routine tasks' },
    { id: 'claude-haiku-5-5', name: 'Haiku 5.5', note: 'Fastest for quick answers' },
  ],
  more: [
    { id: 'claude-fable-5-1', name: 'Fable 5.1', note: '' },
    { id: 'claude-opus-5', name: 'Opus 5', note: '' },
  ],
  resolve: { default: 'claude-opus-5-5', opus: 'claude-opus-5-5', sonnet: 'claude-sonnet-5-5', haiku: 'claude-haiku-5-5', fable: 'claude-fable-5-2', 'claude-fable-5-1[1m]': 'claude-fable-5-1' },
};

const oneTab: TabsState = { tabs: [{ id: 't1', sessionId: 'session-1', page: null }], active: 't1', closed: [] };

const threeTabs: TabsState = {
  tabs: [
    { id: 't1', sessionId: 'session-1', page: null },
    { id: 't2', sessionId: 's2', page: null },
    { id: 't3', sessionId: null, page: null },
  ],
  active: 't1',
  closed: [],
};

class FakeEngineServer {
  static current: FakeEngineServer;
  static OPEN = 1;
  readyState = 1;
  onclose: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  sent: ClientMessage[] = [];
  count = 0;
  watches = new Map<number, Extract<ClientMessage, { type: 'ext-watch' }>>();
  tabs: TabsState = oneTab;
  drafts = new Map<string, Draft>();
  held: ServerMessage[] | null = null;

  constructor() {
    FakeEngineServer.current = this;
  }

  send(text: string): void {
    const message = JSON.parse(text) as ClientMessage;
    this.sent.push(message);
    if (message.type === 'tab-page' || message.type === 'tab-page-state' || message.type === 'history') this.answer(message);
    else queueMicrotask(() => this.answer(message));
  }

  close(): void {}

  drop(): void {
    this.readyState = 3;
    act(() => this.onclose?.());
  }

  deliver(message: ServerMessage): void {
    act(() => this.onmessage?.({ data: JSON.stringify(message) }));
  }

  snapshot(extensionsOff: string[] = [], zoom: Zoom = 100, tabs: TabsState = oneTab, terminals: TerminalsState = emptyTerminals): void {
    this.tabs = tabs;
    this.deliver({
      type: 'snapshot',
      engines: { 'session-1': { state: 'idle', stopReason: null, waits: [] } },
      cuts: {},
      queues: {},
      commands: [{ name: "compact", description: "Compact the context", argumentHint: "" }],
      engineDefaults: { model: 'opus', effort: 'xhigh', permissionMode: 'auto' },
      models: modelList,
      asks: {},
      tabs,
      spellCheck: true,
      projectViews: {},
      marks: { sessions: {}, projects: {} },
      settingsNotice: null,
      extensionsOff,
      zoom,
      sessions: [],
      registry: [],
      states: {},
      elsewhere: {},
      shutdown: null,
      limits: [],
      statusLine: ['sample.count', 'broken.state'],
      settings: { ...pageSettings(defaultSettings), railLayout: [['sample.greeting']] },
      builds: { builds: [], last: null, running: null },
      terminals,
      engineFacts: null,
      fallbacks: [],
      riderFound: null,
      rail: { hidden: false, collapsed: [], width: null, sidebarWidth: null, sidebarHidden: false, statusHidden: false, pageHidden: true, parts: ['info'], partsInLayout: true, columns: [], overlayWidth: null, heights: {} },
    });
  }

  private data(watch: Extract<ClientMessage, { type: 'ext-watch' }>): ServerMessage {
    const key = `${watch.extension}/${watch.data}`;
    if (key === 'sample/count') return { type: 'ext-data', watch: watch.watch, value: this.count };
    if (key === 'sample/greeting') return { type: 'ext-data', watch: watch.watch, value: { text: `Hello from Session ${watch.sessionId}` } };
    return { type: 'ext-data', watch: watch.watch, error: 'Its server half failed to start: The broken sample fails at start.' };
  }

  private setPage(page: TabsState['tabs'][number]['page']): void {
    this.tabs = { ...this.tabs, tabs: this.tabs.tabs.map((tab) => (tab.id === this.tabs.active ? { ...tab, page } : tab)) };
    this.deliver({ type: 'tabs', tabs: this.tabs });
  }

  private answer(message: ClientMessage): void {
    if (message.type === 'tab-page') this.setPage(message.page);
    if (message.type === 'tab-page-state') this.setPage({ ...(this.tabs.tabs.find((tab) => tab.id === message.tab)?.page ?? { id: message.page ?? '' }), state: message.state });
    if (message.type === 'history') this.setPage(null);
    if (message.type === 'tab-activate') {
      if (this.tabs.active !== message.tab && this.tabs.tabs.some((tab) => tab.id === message.tab)) {
        this.tabs = { ...this.tabs, active: message.tab };
        this.deliver({ type: 'tabs', tabs: this.tabs });
      }
      this.deliver({ type: 'tab-activated' });
    }
    if (message.type === 'ext-watch') {
      this.watches.set(message.watch, message);
      this.deliver(this.data(message));
    } else if (message.type === 'ext-unwatch') {
      this.watches.delete(message.watch);
    } else if (message.type === 'save-draft') {
      this.drafts.set(message.owner, message.draft);
    } else if (message.type === 'draft-load') {
      const answer: ServerMessage = { type: 'draft', owner: message.owner, draft: this.drafts.get(message.owner) ?? { parts: [], cursor: 0 }, load: true, ...(message.n === undefined ? {} : { n: message.n }) };
      if (this.held === null) this.deliver(answer);
      else this.held.push(answer);
    } else if (message.type === 'ext-call') {
      this.count += (message.input as { by: number }).by;
      this.deliver({ type: 'ext-result', call: message.call, output: { count: this.count } });
      for (const watch of this.watches.values()) if (watch.data === 'count') this.deliver(this.data(watch));
    }
  }
}

beforeEach(() => {
  vi.stubGlobal('WebSocket', FakeEngineServer);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function typeInto(box: HTMLElement, text: string): void {
  box.textContent = text;
  fireEvent.input(box);
}

async function boxOf(scope: Pick<typeof screen, 'getByRole'> = screen): Promise<HTMLElement> {
  await act(async () => {});
  return scope.getByRole('textbox', { name: 'Prompt' });
}

function startApp(entries: UiExtensionEntry[] = [sample, broken], extensionsOff: string[] = [], tabs: TabsState = oneTab): FakeEngineServer {
  render(<App extensions={entries} />);
  FakeEngineServer.current.snapshot(extensionsOff, 100, tabs);
  return FakeEngineServer.current;
}

vi.mock('./XtermView.tsx', () => ({ XtermView: ({ id, focus }: { id: string; focus: number }) => <div data-testid="terminal" data-terminal={id} data-focus={focus} /> }));

const renders = vi.hoisted(() => ({ tabStrip: 0, chatView: 0, statusLine: 0, dots: 0 }));

vi.mock('./TabStrip.tsx', async (importOriginal) => {
  const original = await importOriginal<typeof import('./TabStrip.tsx')>();
  return { ...original, TabStrip: (props: Parameters<typeof original.TabStrip>[0]) => (renders.tabStrip++, original.TabStrip(props)) };
});

vi.mock('./chat/ChatView.tsx', async (importOriginal) => {
  const original = await importOriginal<typeof import('./chat/ChatView.tsx')>();
  return { ...original, ChatView: (props: Parameters<typeof original.ChatView>[0]) => (renders.chatView++, original.ChatView(props)) };
});

vi.mock('./extensions.tsx', async (importOriginal) => {
  const original = await importOriginal<typeof import('./extensions.tsx')>();
  return { ...original, StatusLine: (props: Parameters<typeof original.StatusLine>[0]) => (renders.statusLine++, original.StatusLine(props)) };
});

vi.mock('./StateDot.tsx', async (importOriginal) => {
  const original = await importOriginal<typeof import('./StateDot.tsx')>();
  return { ...original, StateDot: (props: Parameters<typeof original.StateDot>[0]) => (renders.dots++, original.StateDot(props)) };
});

const listed = (sessionId: string, name: string): ListedSession => ({ sessionId, file: `${sessionId}.jsonl`, name, project: null, folder: null, worktree: null, origin: 'cli', device: null, created: 1, lastActivity: 1, length: 2, link: null });

test('a change of a Session that no Tab shows renders its Sidebar row once, and not the Tab strip, the chat view, or the status line', async () => {
  const engine = startApp([]);
  engine.deliver({ type: 'session-added', session: listed('session-1', 'Shown') });
  engine.deliver({ type: 'session-added', session: listed('other', 'Not shown') });
  await boxOf();
  expect(renders.chatView).toBeGreaterThan(0);
  Object.assign(renders, { tabStrip: 0, chatView: 0, statusLine: 0, dots: 0 });

  engine.deliver({ type: 'session-changed', session: { ...listed('other', 'Not shown'), lastActivity: 2, length: 3 } });
  engine.deliver({ type: 'session-state', sessionId: 'other', state: { state: 'running', needs: null, tasks: false, busy: true, turnEnd: null } });

  expect(renders).toEqual({ tabStrip: 0, chatView: 0, statusLine: 0, dots: 2 });
  expect(screen.getByText('Not shown')).toBeTruthy();
});

test('a typed /plugin and /login start their dialog run for the Session, and send no Prompt', async () => {
  const engine = startApp([]);
  const box = await boxOf();

  typeInto(box, '/plugin');
  fireEvent.click(screen.getByRole('button', { name: 'Send' }));
  typeInto(await boxOf(), '/login');
  fireEvent.click(screen.getByRole('button', { name: 'Send' }));

  expect(engine.sent.filter((message) => message.type === 'dialog-run')).toEqual([
    { type: 'dialog-run', kind: 'plugin', sessionId: 'session-1' },
    { type: 'dialog-run', kind: 'login', sessionId: 'session-1' },
  ]);
  expect(engine.sent.some((message) => message.type === 'send-prompt')).toBe(false);
});

test('the login guard notice has Sign in, which starts the Sign in run, and the Prompt box stays open for the next Prompt', async () => {
  const engine = startApp([]);
  await boxOf();

  engine.deliver({ type: 'engine', sessionId: 'session-1', engine: { state: 'stopped', stopReason: 'You are not signed in to your Claude plan. Sign in, then send your Prompt again.', waits: [] } });
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

  expect(engine.sent).toContainEqual({ type: 'dialog-run', kind: 'login', sessionId: 'session-1' });
  typeInto(screen.getByRole('textbox', { name: 'Prompt' }), 'Try again.');
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Send' }).disabled).toBe(false);
});

test('Ctrl+` opens the terminal pane of the Session and starts a Terminal, the pane shows its Terminals, and the Terminal button hides it', async () => {
  const engine = startApp([]);
  await boxOf();

  fireEvent.keyDown(document.body, { code: 'Backquote', ctrlKey: true });
  expect(engine.sent).toContainEqual({ type: 'terminal-pane', sessionId: 'session-1', open: true });
  expect(engine.sent).toContainEqual({ type: 'terminal-new', sessionId: 'session-1', cols: 80, rows: 24 });

  engine.deliver({ type: 'terminals', terminals: { terminals: [{ id: 'x1', sessionId: 'session-1', shell: 'powershell', folder: 'C:\work', name: 'Windows PowerShell', code: null, asleep: false }], open: ['session-1'], height: null, fill: false } });
  expect(screen.getByRole('tab', { name: 'Windows PowerShell' })).toBeTruthy();
  expect(screen.getByTestId('terminal').dataset.terminal).toBe('x1');
  fireEvent.click(screen.getByRole('button', { name: 'Terminal' }));
  expect(engine.sent).toContainEqual({ type: 'terminal-pane', sessionId: 'session-1', open: false });
});

test('on the phone, a Terminal pane that is open on the PC does not cover the chat, the phone opens its own and leaves the PC as it is, and its end shows the chat again', async () => {
  const width = window.innerWidth;
  const resize = (to: number): void =>
    act(() => {
      window.innerWidth = to;
      window.dispatchEvent(new Event('resize'));
    });
  onTestFinished(() => resize(width));
  const engine = startApp([]);
  await boxOf();
  resize(400);
  const terminal = { id: 'x1', sessionId: 'session-1', shell: 'powershell' as const, folder: 'C:\\work', name: 'Windows PowerShell', code: null, asleep: false };
  engine.deliver({ type: 'terminals', terminals: { terminals: [terminal], open: ['session-1'], height: null, fill: false } });
  expect(screen.queryByTestId('terminal-pane')).toBeNull();

  fireEvent.click(within(screen.getByTestId('main-area')).getByRole('button', { name: 'More actions' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Terminals' }));
  expect(screen.getByTestId('terminal-pane').className).toBe('phone-layer');
  expect(engine.sent.filter((message) => message.type === 'terminal-pane' || message.type === 'terminal-new')).toEqual([]);

  engine.deliver({ type: 'terminals', terminals: { terminals: [], open: [], height: null, fill: false } });
  expect(screen.queryByTestId('terminal-pane')).toBeNull();
});

test('on the phone, /resume shows the Session list with the caret in its filter', async () => {
  const width = window.innerWidth;
  const resize = (to: number): void =>
    act(() => {
      window.innerWidth = to;
      window.dispatchEvent(new Event('resize'));
    });
  onTestFinished(() => resize(width));
  startApp([]);
  const box = await boxOf();
  resize(400);
  expect(screen.getByTestId('window').dataset.screen).toBe('view');
  typeInto(box, '/resume');
  fireEvent.keyDown(box, { key: 'Enter', code: 'Enter' });
  expect(screen.getByTestId('window').dataset.screen).toBe('list');
  expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Filter Sessions' }));
});

test('on the phone, a tap on a Session asks for its chat at once, with no wait for the Tabs of the engine server, and asks for the Session again after a lost connection', async () => {
  const width = window.innerWidth;
  const resize = (to: number): void =>
    act(() => {
      window.innerWidth = to;
      window.dispatchEvent(new Event('resize'));
    });
  onTestFinished(() => {
    page.remote = null;
    resize(width);
  });
  const engine = startApp([]);
  await boxOf();
  page.remote = { view: 'window' };
  resize(400);
  engine.deliver({ type: 'session-added', session: listed('other', 'Fix the build') });
  fireEvent.click(within(screen.getByTestId('main-area')).getByRole('button', { name: 'Back' }));
  const opened = (): string[] => engine.sent.flatMap((message) => (message.type === 'chat-open' ? [message.sessionId] : []));
  const asks = (): number => engine.sent.filter((message) => message.type === 'open-session').length;
  const title = (): string | null => within(screen.getByTestId('main-area')).getByTestId('phone-title').textContent;

  await act(async () => fireEvent.click(screen.getByRole('option', { name: /Fix the build/ })));
  expect(asks()).toBe(1);
  expect(opened().at(-1)).toBe('other');

  engine.deliver({ type: 'tabs', tabs: oneTab });
  expect(title()).toBe('Fix the build');

  engine.snapshot();
  expect(asks()).toBe(2);
  engine.deliver({ type: 'tabs', tabs: { ...oneTab, tabs: oneTab.tabs.map((tab) => ({ ...tab, sessionId: 'other' })) } });
  engine.deliver({ type: 'tabs', tabs: oneTab });
  expect(title()).not.toBe('Fix the build');
});

test('on the phone, another Tab that you pick right after a tap on a Session stays: the late answer to the tap does not bring the Session back', async () => {
  const width = window.innerWidth;
  const resize = (to: number): void =>
    act(() => {
      window.innerWidth = to;
      window.dispatchEvent(new Event('resize'));
    });
  onTestFinished(() => {
    page.remote = null;
    resize(width);
  });
  const engine = startApp([]);
  await boxOf();
  page.remote = { view: 'window' };
  resize(400);
  const both = (active: string): TabsState => ({ active, closed: [], tabs: [...oneTab.tabs, { id: 't2', sessionId: 'other', page: null }] });
  const first = oneTab.active;
  engine.deliver({ type: 'session-added', session: listed('other', 'Fix the build') });
  engine.deliver({ type: 'tabs', tabs: both(first) });
  const title = (): string | null => within(screen.getByTestId('main-area')).getByTestId('phone-title').textContent;
  const before = title();
  engine.send = (text) => void engine.sent.push(JSON.parse(text) as ClientMessage);
  fireEvent.click(within(screen.getByTestId('main-area')).getByRole('button', { name: 'Back' }));

  await act(async () => fireEvent.click(screen.getByRole('option', { name: /Fix the build/ })));
  expect(title()).toBe('Fix the build');
  fireEvent.click(within(screen.getByTestId('main-area')).getByRole('button', { name: '2 Tabs' }));
  await act(async () => fireEvent.click(within(screen.getByTestId('phone-tabs')).getAllByRole('button', { name: (name) => name === before || name.startsWith(before ?? '') })[0] as HTMLElement));
  engine.deliver({ type: 'tabs', tabs: both('t2') });
  engine.deliver({ type: 'tabs', tabs: both(first) });
  engine.deliver({ type: 'tab-activated' });
  expect(title()).toBe(before);
  engine.deliver({ type: 'tabs', tabs: both(first) });
  expect(title()).toBe(before);
});

test('a remote window jumps to a message by itself, together with the open of the chat, and it asks the engine server for no jump', async () => {
  onTestFinished(() => {
    page.remote = null;
  });
  let api: UiApi | null = null;
  const opener: UiExtensionEntry = { name: 'opener', load: async () => ({ default: defineUi({}, (given) => ((api = given), {})) }) };
  const engine = startApp([opener]);
  await boxOf();
  page.remote = { view: 'window' };
  engine.deliver({ type: 'session-added', session: listed('other', 'Fix the build') });
  await vi.waitFor(() => expect(api).not.toBeNull());
  act(() => (api as unknown as UiApi).openSession('other', { at: { kind: 'message', uuid: 'r1' } }));
  expect(engine.sent.findLast((message) => message.type === 'open-session')).toEqual({ type: 'open-session', sessionId: 'other' });
  engine.deliver({ type: 'tabs', tabs: { ...oneTab, tabs: oneTab.tabs.map((tab) => ({ ...tab, sessionId: 'other' })) } });
  const chat = engine.sent.findLast((message) => message.type === 'chat-open');
  expect(chat).toMatchObject({ sessionId: 'other' });
  expect(engine.sent.filter((message) => message.type === 'chat-jump')).toEqual([{ type: 'chat-jump', chat: chat?.type === 'chat-open' ? chat.chat : 0, target: 'r1' }]);
});

test('the Sidebar and the phone window stay when the count of the Inbox has an error', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  onTestFinished(() => void vi.restoreAllMocks());
  const inbox: UiExtensionEntry = { name: 'inbox', load: async () => ({ default: defineUi({ data: { unread: { scope: 'all', schema: z.number() } } }, () => ({ pages: [{ id: 'main', title: 'Inbox', component: () => null, button: { count: 'unread' } }] })) }) };
  const engine = startApp([inbox]);

  await boxOf();
  await vi.waitFor(() => expect(engine.sent.some((message) => message.type === 'ext-watch' && message.data === 'unread')).toBe(true));

  await boxOf();
  expect(screen.queryByRole('alert')).toBeNull();
});

test('a jump from a page to the Session that the same Tab showed before waits until the chat shows again', async () => {
  onTestFinished(() => {
    page.remote = null;
  });
  let api: UiApi | null = null;
  const opener: UiExtensionEntry = { name: 'opener', load: async () => ({ default: defineUi({}, (given) => ((api = given), {})) }) };
  const engine = startApp([opener]);
  await boxOf();
  page.remote = { view: 'window' };
  engine.deliver({ type: 'session-added', session: listed('other', 'Fix the build') });
  const withPage = (shown: { id: string } | null): void => engine.deliver({ type: 'tabs', tabs: { ...oneTab, tabs: oneTab.tabs.map((tab) => ({ ...tab, sessionId: 'other', page: shown })) } });
  withPage({ id: 'inbox' });
  await vi.waitFor(() => expect(api).not.toBeNull());

  act(() => (api as unknown as UiApi).openSession('other', { at: { kind: 'card' } }));
  withPage(null);

  const chat = engine.sent.findLast((message) => message.type === 'chat-open');
  expect(engine.sent.filter((message) => message.type === 'chat-jump')).toEqual([{ type: 'chat-jump', chat: chat?.type === 'chat-open' ? chat.chat : 0, target: ':end' }]);
});

test('on the phone, the bar of an open chat has a dot while the Session works and no dot for Unread, so its title does not move when you read it', async () => {
  const width = window.innerWidth;
  const resize = (to: number): void =>
    act(() => {
      window.innerWidth = to;
      window.dispatchEvent(new Event('resize'));
    });
  onTestFinished(() => resize(width));
  const engine = startApp([]);
  await boxOf();
  resize(400);
  const states = (state: 'idle' | 'running', unread: boolean): void => engine.deliver({ type: 'session-state', sessionId: 'session-1', state: { state, needs: null, tasks: false, busy: state === 'running', turnEnd: null, unread } });
  const dots = (): number => within(screen.getByTestId('main-area')).getByTestId('phone-bar').querySelectorAll('.dot').length;
  states('idle', true);
  expect(dots()).toBe(0);
  states('running', false);
  expect(dots()).toBe(1);
});

test('on the phone, Rename in the menu of a chat asks for the name in a sheet, because no Tab label shows there', async () => {
  const width = window.innerWidth;
  const resize = (to: number): void =>
    act(() => {
      window.innerWidth = to;
      window.dispatchEvent(new Event('resize'));
    });
  onTestFinished(() => resize(width));
  const engine = startApp([]);
  await boxOf();
  resize(400);
  fireEvent.click(within(screen.getByTestId('main-area')).getByRole('button', { name: 'More actions' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Rename' }));
  const sheet = screen.getByRole('dialog', { name: 'Rename Session' });
  fireEvent.change(within(sheet).getByRole('textbox', { name: 'Session name' }), { target: { value: 'Parser work' } });
  fireEvent.click(within(sheet).getByRole('button', { name: 'Save' }));
  expect(engine.sent).toContainEqual({ type: 'session-rename', sessionId: 'session-1', name: 'Parser work' });
  await act(async () => engine.deliver({ type: 'session-rename-result', sessionId: 'session-1', error: null }));
  expect(screen.queryByRole('dialog', { name: 'Rename Session' })).toBeNull();
});

test('on the phone, × on an incognito Tab shows its question again, when you went back to the Session list with the question still open', async () => {
  const width = window.innerWidth;
  const resize = (to: number): void =>
    act(() => {
      window.innerWidth = to;
      window.dispatchEvent(new Event('resize'));
    });
  onTestFinished(() => resize(width));
  const engine = startApp([]);
  await boxOf();
  engine.deliver({ type: 'tabs', tabs: { tabs: [{ id: 't1', sessionId: 'session-1', page: null }, { id: 't2', sessionId: 's2', page: null }], active: 't1', closed: [] } });
  resize(400);
  act(listOnPhone);
  const shown = (): string | undefined => screen.getByTestId('window').dataset.screen;
  const close = (): void => {
    fireEvent.click(screen.getAllByRole('button', { name: /^\d+ Tabs?$/ })[0] as HTMLElement);
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Tabs' })).getAllByRole('button', { name: /^Close / })[0] as HTMLElement);
  };
  expect(shown()).toBe('list');
  close();
  expect(shown()).toBe('list');
  engine.deliver({ type: 'ask', tab: 't1', ask: { kind: 'end-incognito' } });
  close();
  expect(shown()).toBe('view');
  expect(engine.sent.filter((message) => message.type === 'tab-close')).toEqual([{ type: 'tab-close', tab: 't1' }, { type: 'tab-close', tab: 't1' }]);
});

test('on the phone, a Mark that the menu of a chat sets or takes away says so above the Prompt box, with Undo, and the menu does not offer to open the Session that shows', async () => {
  const width = window.innerWidth;
  const resize = (to: number): void =>
    act(() => {
      window.innerWidth = to;
      window.dispatchEvent(new Event('resize'));
    });
  onTestFinished(() => resize(width));
  const engine = startApp([]);
  await boxOf();
  resize(400);
  const chat = (): HTMLElement => screen.getByTestId('main-area');
  const pick = (name: string): void => {
    fireEvent.click(within(chat()).getByRole('button', { name: 'More actions' }));
    expect(screen.queryByRole('menuitem', { name: 'Open in new Tab' })).toBeNull();
    fireEvent.click(screen.getByRole('menuitemcheckbox', { name }));
  };
  const marks = (): unknown[] => engine.sent.flatMap((message) => (message.type === 'set-mark' ? [[message.mark, message.on]] : []));

  pick('Archive');
  expect(marks()).toEqual([['archived', true]]);
  expect(within(chat()).getByText(/^Archived “/)).toBeTruthy();
  fireEvent.click(within(chat()).getByRole('button', { name: 'Undo' }));
  expect(marks()).toEqual([['archived', true], ['archived', false]]);
  expect(within(chat()).queryByText(/^Archived “/)).toBeNull();

  engine.deliver({ type: 'marks', marks: { sessions: { 'session-1': { pinned: false, muted: true, unimportant: false, archived: false } }, projects: {} } });
  pick('Mute notifications');
  expect(marks().at(-1)).toEqual(['muted', false]);
  expect(within(chat()).getByText(/^Unmuted “/)).toBeTruthy();
});

test('Ctrl+Shift+[ and the button at the left end of the Tab strip hide and show the Sidebar, and the kept state decides', async () => {
  const engine = startApp([]);
  await boxOf();
  expect(screen.getByTestId('sidebar')).toBeTruthy();

  fireEvent.keyDown(document.body, { key: '{', code: 'BracketLeft', ctrlKey: true, shiftKey: true });
  expect(engine.sent).toContainEqual({ type: 'rail', sidebarHidden: true });
  engine.deliver({ type: 'rail', rail: { hidden: false, collapsed: [], width: null, sidebarWidth: null, sidebarHidden: true, statusHidden: false, pageHidden: true, parts: ['info'], partsInLayout: true, columns: [], overlayWidth: null, heights: {} } });
  expect(screen.queryByTestId('sidebar')).toBeNull();

  fireEvent.click(screen.getByRole('button', { name: 'Show the Sidebar' }));
  expect(engine.sent.filter((message) => message.type === 'rail' && 'sidebarHidden' in message).at(-1)).toEqual({ type: 'rail', sidebarHidden: false });
  engine.deliver({ type: 'rail', rail: { hidden: false, collapsed: [], width: null, sidebarWidth: 350, sidebarHidden: false, statusHidden: false, pageHidden: true, parts: ['info'], partsInLayout: true, columns: [], overlayWidth: null, heights: {} } });
  expect(screen.getByTestId('sidebar').style.width).toBe('350px');
  expect(screen.getByRole('button', { name: 'Hide the Sidebar' })).toBeTruthy();
});

test('in a small window, an open pane beside the chat takes the place of the Sidebar, so the chat keeps its least width, and the Sidebar comes back with the end of the pane; next to a second Tab group the Sidebar stays', async () => {
  const width = window.innerWidth;
  const resize = (to: number): void =>
    act(() => {
      window.innerWidth = to;
      window.dispatchEvent(new Event('resize'));
    });
  onTestFinished(() => resize(width));
  const side: UiExtensionEntry = { name: 'side', load: async () => ({ default: { shared: { name: 'side', title: 'Side' }, setup: () => ({ panes: [{ id: 'notes', title: 'Notes', component: () => <p>Notes</p> }] }) } }) };
  const engine = startApp([side]);
  await boxOf();
  resize(940);
  expect(screen.getByTestId('sidebar')).toBeTruthy();

  const pane = (id: string | null, fill = false): void => engine.deliver({ type: 'pane', sessionId: 'session-1', state: { pane: id, width: null, fill, states: {} } });
  pane('side.notes');
  expect(screen.queryByTestId('sidebar')).toBeNull();
  pane('side.notes', true);
  expect(screen.getByTestId('sidebar')).toBeTruthy();
  pane('side.notes');
  resize(1280);
  expect(screen.getByTestId('sidebar')).toBeTruthy();
  resize(940);
  pane(null);
  expect(screen.getByTestId('sidebar')).toBeTruthy();

  resize(1100);
  const two: TabsState = { tabs: [{ id: 't1', sessionId: 'session-1', page: null }, { id: 't2', sessionId: 's2', page: null }], active: 't1', closed: [] };
  engine.deliver({ type: 'tabs', tabs: { ...two, layout: { kind: 'split', id: 'split', dir: 'row', ratio: 0.5, first: { kind: 'group', id: 'left', tabs: ['t1'], active: 't1' }, second: { kind: 'group', id: 'right', tabs: ['t2'], active: 't2' } } } });
  pane('side.notes');
  expect(screen.getByRole('region', { name: 'Notes' })).toBeTruthy();
  expect(screen.getByTestId('sidebar')).toBeTruthy();
});

test('Alt+1 shows a hidden Sidebar with the focus in its list, and a Sidebar that hides gives the focus to the Prompt box', async () => {
  const engine = startApp([]);
  const box = await boxOf();
  const hide = (sidebarHidden: boolean): void => engine.deliver({ type: 'rail', rail: { hidden: false, collapsed: [], width: null, sidebarWidth: null, sidebarHidden, statusHidden: false, pageHidden: true, parts: ['info'], partsInLayout: true, columns: [], overlayWidth: null, heights: {} } });
  hide(true);
  box.focus();
  press(document.body, 'Digit1', { altKey: true });
  expect(engine.sent.filter((message) => message.type === 'rail').at(-1)).toEqual({ type: 'rail', sidebarHidden: false });
  hide(false);
  expect(document.activeElement).toBe(screen.getByTestId('sidebar-list'));
  press(screen.getByTestId('sidebar-list'), 'BracketLeft', { ctrlKey: true, shiftKey: true });
  hide(true);
  expect(document.activeElement).toBe(await boxOf());
});

test('a Prompt that the Session does not take comes back into the Prompt box', async () => {
  const engine = startApp([]);
  const box = await boxOf();
  typeInto(box, 'Half a thought');
  fireEvent.click(screen.getByRole('button', { name: 'Send' }));
  expect(box.textContent).toBe('');
  expect(engine.sent).toContainEqual({ type: 'send-prompt', id: expect.any(String), tab: 't1', draft: { parts: [{ kind: 'text', text: 'Half a thought' }], cursor: 0 } });

  engine.deliver({ type: 'draft', owner: 'session-1', draft: { parts: [{ kind: 'text', text: 'Half a thought' }], cursor: 14 } });

  expect(box.textContent).toBe('Half a thought');
});

test('a switch back to a Tab shows its Draft at once with the focus, and text typed before the engine server answers the Draft load stays', async () => {
  const engine = startApp([], [], { ...threeTabs, active: 't2' });
  typeInto(await boxOf(), 'Kept over the switch');
  engine.deliver({ type: 'tabs', tabs: { ...threeTabs, active: 't1' } });
  await boxOf();

  engine.deliver({ type: 'tabs', tabs: { ...threeTabs, active: 't2' } });
  const box = screen.getByRole('textbox', { name: 'Prompt' });
  expect(box.textContent).toBe('Kept over the switch');
  expect(document.activeElement).toBe(box);
  typeInto(box, 'Kept over the switch and more');
  await boxOf();

  expect(box.textContent).toBe('Kept over the switch and more');
  expect(screen.getByRole('textbox', { name: 'Prompt' })).toBe(box);
});

test('text typed after a switch back to a Tab stays when the engine server answers the Draft loads late, also the load that it answered before it got the save of the switch', async () => {
  const engine = startApp([], [], { ...threeTabs, active: 't3' });
  engine.held = [];
  typeInto(await boxOf(), 'Typed at once into a new Tab');
  engine.deliver({ type: 'tabs', tabs: { ...threeTabs, active: 't1' } });
  await boxOf();

  engine.deliver({ type: 'tabs', tabs: { ...threeTabs, active: 't3' } });
  const box = await boxOf();
  expect(box.textContent).toBe('Typed at once into a new Tab');
  typeInto(box, 'Typed at once into a new Tab and again');
  for (const answer of engine.held.splice(0)) engine.deliver(answer);
  await boxOf();

  expect(screen.getByRole('textbox', { name: 'Prompt' }).textContent).toBe('Typed at once into a new Tab and again');
});

test('Ctrl+Tab and a click on a Tab show the Tab at once, before the engine server answers, so keys typed right after go to its Prompt box', async () => {
  const engine = startApp([], [], threeTabs);
  const box = await boxOf();
  const selected = (): string[] => screen.getAllByTestId('tab').map((tab) => tab.getAttribute('aria-selected') ?? '');

  fireEvent.keyDown(box, { key: 'Tab', code: 'Tab', ctrlKey: true });
  expect(selected()).toEqual(['false', 'true', 'false']);
  expect(screen.getByRole('textbox', { name: 'Prompt' })).not.toBe(box);
  expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Prompt' }));

  fireEvent.mouseDown(screen.getAllByTestId('tab')[2] as HTMLElement);
  expect(selected()).toEqual(['false', 'false', 'true']);
  expect(engine.sent.filter((message) => message.type === 'tab-activate')).toEqual([
    { type: 'tab-activate', tab: 't2' },
    { type: 'tab-activate', tab: 't3' },
  ]);
});

test('a drop that moves the active Tab into another Tab group gives the Prompt box of that group the focus, so keys typed next go to the moved Tab', async () => {
  const twoTabs: TabsState = { tabs: [{ id: 't1', sessionId: 'session-1', page: null }, { id: 't2', sessionId: 's2', page: null }], active: 't1', closed: [] };
  const engine = startApp([], [], twoTabs);
  const box = await boxOf();
  box.focus();

  engine.deliver({ type: 'tabs', tabs: { ...twoTabs, layout: { kind: 'split', id: 'split', dir: 'row', ratio: 0.5, first: { kind: 'group', id: 'left', tabs: ['t2'], active: 't2' }, second: { kind: 'group', id: 'right', tabs: ['t1'], active: 't1' } } } });
  await act(async () => {});

  expect(document.activeElement?.closest('[data-group]')?.getAttribute('data-group')).toBe('right');
});

test('a window whose top bar was merged into the Tab row starts that way, before its Tabs come, so nothing in it moves up', () => {
  onTestFinished(() => localStorage.clear());
  const split: TabsState = { tabs: [{ id: 't1', sessionId: 'session-1', page: null }, { id: 't2', sessionId: 's2', page: null }], active: 't1', closed: [], layout: { kind: 'split', id: 'split', dir: 'row', ratio: 0.5, first: { kind: 'group', id: 'left', tabs: ['t1'], active: 't1' }, second: { kind: 'group', id: 'right', tabs: ['t2'], active: 't2' } } };
  const merged = () => screen.getByTestId('window').dataset['merged'];
  for (const [tabs, kept] of [[split, 'true'], [oneTab, undefined]] as const) {
    startApp([], [], tabs);
    expect(merged()).toBe(kept);
    cleanup();
    render(<App extensions={[]} />);
    expect(merged()).toBe(kept);
    cleanup();
  }
});

test('a quick click on a chip in the Tab group without the focus opens its menu, and the focus of the Prompt box does not close it', async () => {
  const split: TabsState = {
    tabs: [{ id: 't1', sessionId: 'session-1', page: null }, { id: 't2', sessionId: 's2', page: null }],
    active: 't1',
    closed: [],
    layout: { kind: 'split', id: 'split', dir: 'row', ratio: 0.5, first: { kind: 'group', id: 'left', tabs: ['t1'], active: 't1' }, second: { kind: 'group', id: 'right', tabs: ['t2'], active: 't2' } },
  };
  const engine = startApp([], [], split);
  for (const sessionId of ['session-1', 's2']) engine.deliver({ type: 'session-facts', sessionId, launch: { model: 'opus', effort: 'max', permissionMode: 'default', fastMode: false }, context: null });
  await act(async () => {});
  const chip = document.querySelector<HTMLElement>('[data-group="right"] [aria-label="Permission mode: manual"]');

  fireEvent.pointerDown(chip as HTMLElement);
  fireEvent.click(chip as HTMLElement);
  await act(() => new Promise((done) => setTimeout(done, 20)));

  expect(screen.getByRole('listbox', { name: 'Permission modes' }).closest('[data-group]')?.getAttribute('data-group')).toBe('right');
});

test('a Tab state that the engine server sent before it got a Tab switch does not show the old Tab again, so keys typed right after the switch stay in the new Tab', async () => {
  const engine = startApp([], [], threeTabs);
  const box = await boxOf();
  const selected = (): string[] => screen.getAllByTestId('tab').map((tab) => tab.getAttribute('aria-selected') ?? '');

  fireEvent.keyDown(box, { key: 'Tab', code: 'Tab', ctrlKey: true });
  engine.deliver({ type: 'tabs', tabs: { ...threeTabs, active: 't1' } });
  expect(selected()).toEqual(['false', 'true', 'false']);
  const switched = screen.getByRole('textbox', { name: 'Prompt' });
  expect(document.activeElement).toBe(switched);

  await boxOf();
  expect(selected()).toEqual(['false', 'true', 'false']);
  expect(screen.getByRole('textbox', { name: 'Prompt' })).toBe(switched);
  engine.deliver({ type: 'tabs', tabs: { ...threeTabs, active: 't3' } });
  expect(selected()).toEqual(['false', 'false', 'true']);
});

test('the Tab strip shows the Tabs, a Tab that holds a Session shows it in the chat column, and its Prompt box can send, because a Prompt resumes the Session', async () => {
  const engine = startApp([], [], { ...threeTabs, active: 't2' });
  expect(screen.getAllByRole('tab').map((tab) => tab.getAttribute('aria-selected'))).toEqual(['false', 'true', 'false']);
  expect(engine.sent).toContainEqual({ type: 'chat-open', chat: 1, sessionId: 's2' });

  engine.deliver({
    type: 'chat',
    chat: 1,
    header: { project: { path: 'C:\\work\\demo', name: 'demo', folderGone: false }, branch: 'main', origin: 'cli', start: null, version: null },
    rows: [{ kind: 'prompt', id: 'p1', text: 'Find the slow test.', time: null, pastes: [] }],
    order: ['p1'],
    live: null,
    focus: null,
    view: 'normal',
    width: 'text',
  });
  const chat = within(screen.getByTestId('chat-column'));
  expect(chat.getByTestId('prompt-text').textContent).toBe('Find the slow test.');
  typeInto(await boxOf(chat), 'Next');
  expect(chat.getByRole<HTMLButtonElement>('button', { name: 'Send' }).disabled).toBe(false);
  expect(engine.sent).toContainEqual({ type: 'draft-load', owner: 's2', n: expect.any(Number) });

  engine.deliver({ type: 'tabs', tabs: { ...threeTabs, active: 't3' } });
  expect(engine.sent).toContainEqual({ type: 'chat-close', chat: 1 });
  const box = await boxOf();
  expect(engine.sent).toContainEqual({ type: 'draft-load', owner: 'tab:t3', n: expect.any(Number) });
  typeInto(box, 'Start it');
  fireEvent.click(screen.getByRole('button', { name: 'Send' }));
  expect(engine.sent).toContainEqual({ type: 'send-prompt', id: expect.any(String), tab: 't3', draft: { parts: [{ kind: 'text', text: 'Start it' }], cursor: 0 } });
});

test('the Tab label shows the Project and the name from the Session list', () => {
  const engine = startApp([], [], threeTabs);
  engine.deliver({
    type: 'session-added',
    session: { sessionId: 's2', file: 'x.jsonl', name: 'Fix the motor', project: { path: 'C:\\work\\motor', name: 'the-motor', folderGone: false }, folder: null, worktree: null, origin: 'cli', device: null, created: null, lastActivity: null, length: 1, link: null },
  });
  expect(screen.getAllByRole('tab')[1]?.textContent).toBe('the-motorFix the motor');
  expect(screen.getAllByRole('tab')[2]?.textContent).toBe('New Session');
});

test('the Tab label of a New Session page shows the last part of a Windows folder that is not a Project', () => {
  startApp([], [], { tabs: [{ id: 't1', sessionId: null, page: { id: 'new-session', state: { folder: 'C:\\work\\demo' } } }], active: 't1', closed: [] });
  expect(screen.getAllByRole('tab')[0]?.textContent).toBe('demoNew Session');
});

test('the Tab of a new Session with no message yet keeps the label New Session, also after the page loads again', () => {
  const started = { tabs: [{ id: 't1', sessionId: 'f81c8985-new', page: null }], active: 't1', closed: [] };
  const engine = startApp([], [], { ...started, tabs: [{ id: 't1', sessionId: null, page: { id: 'new-session', state: { folder: 'C:\\work\\demo' } } }] });
  engine.deliver({ type: 'tabs', tabs: started });
  expect(screen.getAllByRole('tab')[0]?.textContent).toBe('demoNew Session');
  for (let load = 0; load < 2; load += 1) {
    cleanup();
    startApp([], [], started);
    expect(screen.getAllByRole('tab')[0]?.textContent).toBe('demoNew Session');
  }
});

test('the Tab of an Extension page shows the name of the page from the first draw after the page loads again, never its ID', async () => {
  const one = { tabs: [{ id: 't1', sessionId: null, page: { id: 'sample.main' } }], active: 't1', closed: [] };
  startApp([sample], [], one);
  await vi.waitFor(() => expect(screen.getAllByRole('tab')[0]?.textContent).toBe('Sample'));
  cleanup();
  startApp([sample], [], one);
  expect(screen.getAllByRole('tab')[0]?.textContent).toBe('Sample');
});

test('on the phone, an Extension that opens the page behind the Session list brings that page to the front', async () => {
  vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }));
  vi.stubGlobal('innerWidth', 360);
  window.dispatchEvent(new Event('resize'));
  const again = vi.fn();
  window.addEventListener('harness-phone-again', again);
  onTestFinished(() => {
    window.removeEventListener('harness-phone-again', again);
    vi.unstubAllGlobals();
    window.dispatchEvent(new Event('resize'));
  });
  let open: () => void = () => {};
  const repos: UiExtensionEntry = {
    name: 'repos',
    load: async () => ({
      default: defineUi({}, (api) => {
        open = () => api.openPage('repos.main', { state: { repo: 'two' } });
        return { pages: [{ id: 'main', title: 'Repos', component: () => <p>The Repos</p> }] };
      }),
    }),
  };
  const engine = startApp([repos], [], { tabs: [{ id: 't1', sessionId: null, page: { id: 'repos.main', state: { repo: 'one' } } }], active: 't1', closed: [] });
  await act(async () => {});
  act(() => open());
  expect(engine.sent).toContainEqual({ type: 'tab-page', page: { id: 'repos.main', state: { repo: 'two' } } });
  expect(again).toHaveBeenCalledTimes(1);
});

test('the Tab keys and the strip buttons send the Tab messages', () => {
  const engine = startApp([], [], threeTabs);
  const tabMessages = (): ClientMessage[] => engine.sent.filter((message) => message.type.startsWith('tab-'));
  press(document.body, 'KeyT', { ctrlKey: true });
  press(document.body, 'KeyT', { ctrlKey: true, shiftKey: true });
  press(document.body, 'KeyW', { ctrlKey: true });
  press(document.body, 'F4', { ctrlKey: true });
  press(document.body, 'Tab', { ctrlKey: true });
  press(document.body, 'Tab', { ctrlKey: true, shiftKey: true });
  press(document.body, 'ArrowRight', { ctrlKey: true, altKey: true });
  press(document.body, 'ArrowLeft', { ctrlKey: true, altKey: true });
  press(document.body, 'Digit2', { ctrlKey: true });
  press(document.body, 'Digit9', { ctrlKey: true });
  press(document.body, 'Digit8', { ctrlKey: true });
  fireEvent.click(screen.getByRole('button', { name: 'New Tab' }));
  expect(tabMessages()).toEqual([
    { type: 'tab-new' },
    { type: 'tab-reopen-last' },
    { type: 'tab-close', tab: 't1' },
    { type: 'tab-close', tab: 't1' },
    { type: 'tab-activate', tab: 't2' },
    { type: 'tab-activate', tab: 't1' },
    { type: 'tab-activate', tab: 't2' },
    { type: 'tab-activate', tab: 't1' },
    { type: 'tab-activate', tab: 't2' },
    { type: 'tab-activate', tab: 't3' },
    { type: 'tab-new' },
  ]);
});

test('the Sidebar rows open Sessions, New Session opens the page in the active Tab or a new Tab, Alt+1 focuses the Sidebar, and the Tabs show the state dots', () => {
  const engine = startApp([], [], threeTabs);
  engine.deliver({
    type: 'session-added',
    session: { sessionId: 's2', file: 'x.jsonl', name: 'Fix the motor', project: { path: 'C:/work/motor', name: 'the-motor', folderGone: false }, folder: null, worktree: null, origin: 'cli', device: null, created: null, lastActivity: null, length: 1, link: null },
  });
  engine.deliver({ type: 'session-state', sessionId: 's2', state: { state: 'running', needs: null, tasks: false, busy: true, turnEnd: null } });
  const row = within(screen.getByRole('region', { name: 'the-motor' })).getByRole('option');
  fireEvent.click(row);
  fireEvent.click(row, { ctrlKey: true });
  expect(engine.sent.filter((message) => message.type === 'open-session')).toEqual([
    { type: 'open-session', sessionId: 's2', newTab: false },
    { type: 'open-session', sessionId: 's2', newTab: true },
  ]);
  fireEvent.click(screen.getByRole('button', { name: 'New Session' }));
  fireEvent.click(screen.getByRole('button', { name: 'New Session' }), { ctrlKey: true });
  expect(engine.sent.filter((message) => message.type === 'tab-new-session')).toEqual([
    { type: 'tab-new-session', newTab: false },
    { type: 'tab-new-session', newTab: true },
  ]);
  press(document.body, 'Digit1', { altKey: true });
  expect(document.activeElement).toBe(screen.getByTestId('sidebar-list'));
  expect(within(screen.getAllByRole('tab')[1] as HTMLElement).getByTestId('state-dot').className).toContain('dot-run');
});

test('a page opens in the active Tab with its Tab label, keeps its page state, goes Back with Esc, and a switch of Tabs shows the other Tab and gives the Prompt box the focus', async () => {
  const engine = startApp([sample], [], threeTabs);
  fireEvent.click(await within(screen.getByTestId('top-module')).findByRole('button', { name: /^Sample/ }));
  expect(engine.sent).toContainEqual({ type: 'tab-page', page: { id: 'sample.main' }, newTab: false });
  expect(screen.getByTestId('page')).toBeTruthy();
  expect(screen.getAllByRole('tab')[0]?.textContent).toBe('Sample');
  fireEvent.change(screen.getByRole('searchbox', { name: 'Filter the sample' }), { target: { value: 'made up' } });
  expect(engine.sent).toContainEqual({ type: 'tab-page-state', tab: 't1', page: 'sample.main', state: { filter: 'made up' } });
  expect(screen.getAllByRole('tab')[0]?.textContent).toBe('Samplemade up');
  expect(screen.getByRole<HTMLInputElement>('searchbox', { name: 'Filter the sample' }).value).toBe('made up');
  press(screen.getByRole('searchbox', { name: 'Filter the sample' }), 'Escape');
  expect(engine.sent).toContainEqual({ type: 'history', to: 'back' });
  expect(screen.queryByTestId('page')).toBeNull();
  fireEvent.click(within(screen.getByTestId('top-module')).getByRole('button', { name: /^Sample/ }), { ctrlKey: true });
  expect(engine.sent).toContainEqual({ type: 'tab-page', page: { id: 'sample.main' }, newTab: true });
  engine.deliver({ type: 'tabs', tabs: { ...threeTabs, active: 't3' } });
  expect(screen.queryByRole('heading', { name: 'The sample page' })).toBeNull();
  expect(screen.getByRole('region', { name: 'Launch options' })).toBeTruthy();
  await vi.waitFor(() => expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Prompt' })));
});

test.each([[false, 'true'], [true, 'false']])('with a finger (%s), the Prompt box has the spell check of the page %s: the keyboard of a phone corrects the words', async (touch, spelling) => {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: touch && query === '(pointer: coarse)', media: query, addEventListener: () => {}, removeEventListener: () => {} }));
  onTestFinished(() => {
    vi.unstubAllGlobals();
    window.dispatchEvent(new Event('resize'));
  });
  startApp([], [], { tabs: [{ id: 't1', sessionId: null, page: { id: 'new-session', state: {} } }], active: 't1', closed: [] });
  expect((await boxOf()).getAttribute('spellcheck')).toBe(spelling);
});

test('text typed on the New Session page right before the Tab opens a page goes to the engine server before the page change', async () => {
  const engine = startApp([sample], [], { tabs: [{ id: 't1', sessionId: null, page: { id: 'new-session', state: { folder: 'C:\\work\\demo' } } }], active: 't1', closed: [] });
  typeInto(await boxOf(), 'Fix the build');
  fireEvent.click(await within(screen.getByTestId('top-module')).findByRole('button', { name: /^Sample/ }));

  expect(engine.sent.filter((message) => message.type === 'save-draft' || message.type === 'tab-page').map((message) => (message.type === 'save-draft' ? draftText(message.draft.parts) : message.type))).toEqual(['Fix the build', 'tab-page']);
});

test('letters typed after a click on New Session go to the Prompt box, also when its form shows already', async () => {
  startApp([], [], { tabs: [{ id: 't1', sessionId: null, page: { id: 'new-session', state: { folder: 'C:\\work\\demo' } } }], active: 't1', closed: [] });
  const box = await boxOf();
  const button = within(screen.getByTestId('top-module')).getByRole('button', { name: 'New Session' });
  await new Promise((resolve) => setTimeout(resolve, 20));
  button.focus();
  fireEvent.click(button);
  await vi.waitFor(() => expect(document.activeElement).toBe(box));
});

test('letters typed while a button has the focus go to the Prompt box, and Space stays with the button', async () => {
  startApp();
  const box = await boxOf();
  const button = within(screen.getByTestId('top-module')).getByRole('button', { name: 'New Session' });
  button.focus();
  fireEvent.keyDown(button, { key: ' ', code: 'Space' });
  expect(document.activeElement).toBe(button);
  fireEvent.keyDown(button, { key: 'f', code: 'KeyF' });
  expect(document.activeElement).toBe(box);
});

test('the window opens also when the browser blocks the storage of the page', async () => {
  const blocked = vi.spyOn(window, 'sessionStorage', 'get').mockImplementation(() => {
    throw new DOMException('Access is denied for this document.', 'SecurityError');
  });
  onTestFinished(() => blocked.mockRestore());
  startApp();
  expect(await within(screen.getByTestId('sidebar')).findByRole('region', { name: 'Sample' })).toBeTruthy();
});

test('the Modules of an Extension show in the Sidebar, the Session rail, and the status line, with their named data', async () => {
  startApp();

  const sidebarModule = await within(screen.getByTestId('sidebar')).findByRole('region', { name: 'Sample' });
  const railModule = await within(screen.getByTestId('rail')).findByRole('region', { name: 'Sample greeting' });
  const statusModule = await within(screen.getByTestId('status-line')).findByRole('region', { name: 'Sample count' });

  expect(await within(sidebarModule).findByText('0')).toBeTruthy();
  expect(await within(railModule).findByText('Hello from Session session-1')).toBeTruthy();
  expect(await within(statusModule).findByText('0')).toBeTruthy();
  expect(within(screen.getByTestId('rail')).queryByRole('region', { name: 'Sample count' })).toBeNull();
});

test('a rail part of an Extension is an entry of "Add module" next to the Modules, a part that shows has Remove in its menu, and the rail buttons hide and show the whole rail and the status line', async () => {
  const engine = startApp();
  const rail = await screen.findByTestId('rail');
  expect(screen.queryByRole('group', { name: 'Rail parts' })).toBeNull();

  fireEvent.click(await within(rail).findByRole('button', { name: 'Add module' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Sample tab' }));
  expect(engine.sent).toContainEqual({ type: 'settings-change', key: 'railTree', value: { dir: 'column' as const, items: ['sample.greeting', 'sample.tab'], sizes: [null, null] } });
  engine.deliver({ type: 'settings', settings: { ...pageSettings(defaultSettings), railLayout: [['sample.greeting']], railTree: { dir: 'column' as const, items: ['sample.greeting', 'sample.tab'], sizes: [null, null] } } });

  const part = await within(screen.getByTestId('rail')).findByRole('region', { name: 'Sample tab' });
  expect(await within(part).findByText('Hello from Session session-1')).toBeTruthy();
  expect(within(screen.getByTestId('rail')).getByRole('region', { name: 'Sample greeting' })).toBeTruthy();
  fireEvent.contextMenu(part, { clientX: 3, clientY: 4 });
  fireEvent.click(screen.getByRole('menuitem', { name: 'Remove' }));
  expect(engine.sent.filter((message) => message.type === 'settings-change' && message.key === 'railTree').at(-1)).toEqual({ type: 'settings-change', key: 'railTree', value: 'sample.greeting' });

  fireEvent.click(screen.getByRole('button', { name: 'Hide the Session rail' }));
  expect(engine.sent).toContainEqual({ type: 'rail', hidden: true });
  engine.deliver({ type: 'rail', rail: { hidden: true, collapsed: [], width: null, sidebarWidth: null, sidebarHidden: false, statusHidden: false, pageHidden: true, parts: ['info'], partsInLayout: true, columns: [], overlayWidth: null, heights: {} } });
  await vi.waitFor(() => expect(screen.queryByTestId('rail')).toBeNull());
  expect(screen.getByRole('button', { name: 'Show the Session rail' }).getAttribute('aria-pressed')).toBe('false');

  fireEvent.keyDown(document.body, { key: '|', code: 'Backslash', ctrlKey: true, shiftKey: true });
  expect(engine.sent).toContainEqual({ type: 'rail', statusHidden: true });
  engine.deliver({ type: 'rail', rail: { hidden: true, collapsed: [], width: null, sidebarWidth: null, sidebarHidden: false, statusHidden: true, pageHidden: true, parts: ['info'], partsInLayout: true, columns: [], overlayWidth: null, heights: {} } });
  await vi.waitFor(() => expect(screen.queryByTestId('status-line')).toBeNull());
  fireEvent.click(screen.getByRole('button', { name: 'Show the status line' }));
  expect(engine.sent.at(-1)).toEqual({ type: 'rail', statusHidden: false });
});

test('a part that an Extension shows in the rail shows the rail of the pages while a page is in front, and the rail of the Sessions while a Session is', async () => {
  const chip: UiExtensionEntry = { name: 'chip', load: async () => ({ default: defineUi({}, (api) => ({ commands: [{ name: 'part', title: 'Show the part', keys: { keys: ['Ctrl+Alt+K'], context: 'Whole window' }, run: () => api.showRail('chip.part') }] })) }) };
  const engine = startApp([chip]);
  const settings = await within(await screen.findByTestId('page-buttons')).findByRole('button', { name: 'Settings' });
  const shown = async (): Promise<ClientMessage | undefined> => {
    await act(async () => {});
    press(document.body, 'KeyK', { ctrlKey: true, altKey: true });
    return engine.sent.filter((message) => message.type === 'rail').at(-1);
  };
  expect(await shown()).toEqual({ type: 'rail', hidden: false, collapsed: [] });
  fireEvent.click(settings);
  expect(await shown()).toEqual({ type: 'rail', pageHidden: false, collapsed: [] });
});

test('an older rail with its parts outside the layout changes one time: the layout gets what showed, and the server gets it once', async () => {
  const engine = startApp();
  engine.deliver({ type: 'rail', rail: { hidden: false, collapsed: [], width: null, sidebarWidth: null, sidebarHidden: false, statusHidden: false, pageHidden: true, parts: ['sample.tab'], partsInLayout: false, columns: [], overlayWidth: null, heights: {} } });
  const part = await within(await screen.findByTestId('rail')).findByRole('region', { name: 'Sample tab' });
  expect(part).toBeTruthy();
  expect(within(screen.getByTestId('rail')).queryByRole('region', { name: 'Sample greeting' })).toBeNull();
  await vi.waitFor(() => expect(engine.sent).toContainEqual({ type: 'rail-convert', layout: [['sample.tab']], columns: [] }));
});

test('a page shows in place of the Session view, from its button in the top Module of the Sidebar, and the button shows a live count above 0', async () => {
  const engine = startApp();
  const topModule = await screen.findByTestId('top-module');
  const pageButton = await within(topModule).findByRole('button', { name: /^Sample/ });
  expect(await within(await screen.findByRole('region', { name: 'Sample' })).findByText('0')).toBeTruthy();
  expect(pageButton.querySelector('.count')).toBeNull();

  fireEvent.click(await within(await screen.findByRole('region', { name: 'Sample' })).findByRole('button', { name: 'Bump' }));

  expect(await within(pageButton).findByText('1')).toBeTruthy();
  expect(engine.sent).toContainEqual({ type: 'ext-call', call: expect.any(Number), extension: 'sample', action: 'bump', input: { by: 1 } });

  fireEvent.click(pageButton);

  expect(await within(screen.getByTestId('page')).findByRole('heading', { name: 'The sample page' })).toBeTruthy();
  expect(screen.queryByTestId('chat-column')).toBeNull();
  expect(pageButton.getAttribute('aria-current')).toBe('page');
});

test('a broken Extension shows its error in each of its own places, and the rest of the Harness keeps working', async () => {
  startApp();

  const failed = await within(screen.getByTestId('sidebar')).findByRole('region', { name: 'Broken' });
  expect(within(failed).getByRole('alert').textContent).toBe('The Extension broken has an error: The broken sample fails to render.');
  const state = within(screen.getByTestId('status-line')).getByRole('region', { name: 'Broken state' });
  expect((await within(state).findByRole('alert')).textContent).toBe(
    'The Extension broken has an error: Its server half failed to start: The broken sample fails at start.',
  );
  expect(await within(screen.getByTestId('sidebar')).findByRole('button', { name: 'Bump' })).toBeTruthy();
  expect(screen.getByRole('textbox', { name: 'Prompt' })).toBeTruthy();

  fireEvent.click(within(screen.getByTestId('top-module')).getByRole('button', { name: 'Broken' }));

  expect(within(screen.getByTestId('page')).getByRole('alert').textContent).toBe('The Extension broken has an error: The broken sample fails to render.');
  expect(within(screen.getByTestId('sidebar')).getByRole('region', { name: 'Sample' })).toBeTruthy();
});

test('an Extension that is off shows none of its Modules or pages', async () => {
  startApp([sample, broken], ['sample']);

  expect(await within(screen.getByTestId('sidebar')).findByRole('region', { name: 'Broken' })).toBeTruthy();
  expect(screen.queryByRole('region', { name: /^Sample/ })).toBeNull();
  expect(within(screen.getByTestId('top-module')).queryByRole('button', { name: /^Sample/ })).toBeNull();
});

test('an Extension that fails to load or to set up shows a notice under the Tab strip, and the other Extensions keep working', async () => {
  const missing: UiExtensionEntry = { name: 'missing', load: () => Promise.reject(new Error('No such chunk.')) };
  const failing: UiExtensionEntry = {
    name: 'failing',
    load: async () => ({
      default: {
        shared: {},
        setup: () => {
          throw new Error('No setup today.');
        },
      },
    }),
  };
  startApp([missing, sample, failing]);

  const bars = screen.getByTestId('bars');
  expect((await within(bars).findAllByRole('alert')).map((alert) => alert.textContent)).toEqual([
    'The Extension missing failed to load: No such chunk.',
    'The Extension failing failed to load: No setup today.',
  ]);
  expect(await within(screen.getByTestId('sidebar')).findByRole('region', { name: 'Sample' })).toBeTruthy();
});

const press = (target: Element | null, code: string, held: { ctrlKey?: boolean; altKey?: boolean; shiftKey?: boolean } = {}): boolean =>
  fireEvent.keyDown(target ?? document.body, { code, ...held });

test('the key row of an Extension runs its command, and on its page Ctrl+F focuses the search box that the page registers', async () => {
  startApp();
  await within(screen.getByTestId('sidebar')).findByRole('region', { name: 'Sample' });

  expect(press(document.body, 'KeyK', { ctrlKey: true, altKey: true })).toBe(false);

  const page = screen.getByTestId('page');
  expect(within(page).getByRole('heading', { name: 'The sample page' })).toBeTruthy();
  expect(page.contains(document.activeElement)).toBe(true);
  expect(press(document.activeElement, 'KeyF', { ctrlKey: true })).toBe(false);
  expect(document.activeElement).toBe(within(page).getByRole('searchbox', { name: 'Filter the sample' }));
});

test('on a page that registers no search box, Ctrl+F does nothing', async () => {
  startApp();
  fireEvent.click(within(await screen.findByTestId('top-module')).getByRole('button', { name: 'Broken' }));
  const page = screen.getByTestId('page');

  expect(document.activeElement).toBe(page);
  expect(press(page, 'KeyF', { ctrlKey: true })).toBe(true);
  expect(document.activeElement).toBe(page);
});

test('the key rows of an Extension that is off do nothing', async () => {
  startApp([sample, broken], ['sample']);
  await within(screen.getByTestId('sidebar')).findByRole('region', { name: 'Broken' });

  expect(press(document.body, 'KeyK', { ctrlKey: true, altKey: true })).toBe(true);
  expect(screen.queryByTestId('page')).toBeNull();
});

test('Enter in the Prompt box sends the Prompt through the key map, and Shift+Enter does not', async () => {
  const engine = startApp();
  const box = await boxOf();
  typeInto(box, 'Hello');

  expect(press(box, 'Enter', { shiftKey: true })).toBe(true);
  expect(press(box, 'Enter')).toBe(false);
  expect(engine.sent.filter((message) => message.type === 'send-prompt')).toEqual([{ type: 'send-prompt', id: expect.any(String), tab: 't1', draft: { parts: [{ kind: 'text', text: 'Hello' }], cursor: 0 } }]);
});

test('the zoom keys and Ctrl with the mouse wheel send zoom steps, and Ctrl+- sends none', () => {
  const engine = startApp([]);

  press(document.body, 'Period', { ctrlKey: true, shiftKey: true });
  press(document.body, 'Comma', { ctrlKey: true, shiftKey: true });
  press(document.body, 'Digit0', { altKey: true, shiftKey: true });
  press(document.body, 'Minus', { ctrlKey: true });
  press(document.body, 'Period', { ctrlKey: true });
  fireEvent.wheel(document.body, { deltaY: -100, ctrlKey: true });
  fireEvent.wheel(document.body, { deltaY: 100, ctrlKey: true });
  fireEvent.wheel(document.body, { deltaY: 100 });

  expect(engine.sent.flatMap((message) => (message.type === 'zoom' ? [message.step] : []))).toEqual(['in', 'out', 'reset', 'in', 'out']);
});

test('Ctrl with the wheel over a panel zooms only that panel, writes the panel zooms once after the burst, and the reset key resets the panels and the window', () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  try {
    const engine = startApp([]);
    const sidebar = screen.getByTestId('sidebar-modules');
    const panel = (name: string): HTMLElement | null => document.querySelector<HTMLElement>(`[data-panel="${name}"]`);

    fireEvent.wheel(sidebar, { deltaY: -100, ctrlKey: true });
    vi.advanceTimersByTime(60);
    fireEvent.wheel(sidebar, { deltaY: -100, ctrlKey: true });

    expect(panel('sidebar')?.style.zoom).toBe('1.1');
    expect(panel('statusLine')?.style.zoom).toBe('1');
    expect(screen.getByRole('status', { name: 'Zoom' }).textContent).toBe('110%');
    expect(engine.sent.filter((message) => message.type === 'zoom' || (message.type === 'settings-change' && message.key === 'panelZoom'))).toEqual([]);
    act(() => vi.advanceTimersByTime(400));
    expect(engine.sent.filter((message) => message.type === 'settings-change' && message.key === 'panelZoom')).toEqual([{ type: 'settings-change', key: 'panelZoom', value: { rail: 90, main: 90, sidebar: 110 } }]);

    fireEvent.wheel(screen.getByTestId('tab-strip'), { deltaY: 100, ctrlKey: true });
    press(document.body, 'Digit0', { altKey: true, shiftKey: true });
    expect(panel('sidebar')?.style.zoom).toBe('0.9');
    act(() => vi.advanceTimersByTime(400));
    expect(engine.sent.flatMap((message) => (message.type === 'zoom' ? [message.step] : message.type === 'settings-change' && message.key === 'panelZoom' ? [message.value] : []))).toEqual([{ rail: 90, main: 90, sidebar: 110 }, 'out', 'reset', undefined]);
  } finally {
    vi.useRealTimers();
  }
});

test('the UI applies the zoom of settings.json through the bridge of the window shell', () => {
  const setZoom = vi.fn();
  vi.stubGlobal('harness', { setZoom });
  render(<App extensions={[]} />);

  FakeEngineServer.current.snapshot([], 125);
  FakeEngineServer.current.deliver({ type: 'zoom', zoom: 33 });

  expect(setZoom.mock.calls).toEqual([[1.25], [1 / 3]]);
});

test('the top Module: Ctrl+Enter in the filter runs the search command with its text, the Prompts button, the Fork tree button, and the Settings gear open their pages, and the Back and Forward keys walk the history', async () => {
  const typed: unknown[] = [];
  const search: UiExtensionEntry = { name: 'search', load: async () => ({ default: defineUi({}, () => ({ commands: [{ name: 'open', title: 'Search', run: (input) => void typed.push(input.args) }] })) }) };
  const forkTree: UiExtensionEntry = { name: 'fork-tree', load: async () => ({ default: defineUi({}, () => ({ pages: [{ id: 'main', title: 'Fork tree', component: () => <h1>The Fork tree</h1>, button: {} }] })) }) };
  const prompts: UiExtensionEntry = { name: 'prompts', load: async () => ({ default: defineUi({}, () => ({ pages: [{ id: 'main', title: 'Prompts', component: () => <h1>The Prompts</h1> }] })) }) };
  const engine = startApp([search, forkTree, prompts]);
  await screen.findByRole('button', { name: 'Fork tree' });
  const filter = screen.getByRole('textbox', { name: 'Filter Sessions' });
  fireEvent.change(filter, { target: { value: ' build ' } });
  press(filter, 'Enter', { ctrlKey: true });
  await vi.waitFor(() => expect(typed).toEqual(['build']));
  fireEvent.click(await screen.findByRole('button', { name: 'Prompts' }));
  expect(engine.sent).toContainEqual({ type: 'tab-page', page: { id: 'prompts.main' }, newTab: false });
  fireEvent.click(screen.getByRole('button', { name: 'Prompts' }), { ctrlKey: true });
  expect(engine.sent).toContainEqual({ type: 'tab-page', page: { id: 'prompts.main' }, newTab: true });
  fireEvent.click(screen.getByRole('button', { name: 'Fork tree' }));
  expect(engine.sent).toContainEqual({ type: 'tab-page', page: { id: 'fork-tree.main' }, newTab: false });
  fireEvent.click(within(screen.getByTestId('page-buttons')).getByRole('button', { name: 'Settings' }));
  expect(within(screen.getByTestId('page')).getByRole('heading', { name: 'Settings' })).toBeTruthy();
  expect(screen.getAllByRole('tab')[0]?.textContent).toBe('Settings');
  const history = (): string[] => engine.sent.flatMap((message) => (message.type === 'history' ? [message.to] : []));
  press(document.body, 'ArrowLeft', { altKey: true, shiftKey: true });
  press(document.body, 'ArrowRight', { altKey: true, shiftKey: true });
  press(document.body, 'Minus', { ctrlKey: true });
  press(document.body, 'Minus', { ctrlKey: true, shiftKey: true });
  fireEvent.mouseUp(document.body, { button: 3 });
  fireEvent.mouseUp(document.body, { button: 4 });
  expect(history()).toEqual(['back', 'forward', 'back', 'forward', 'back', 'forward']);
});

test('Ctrl+Alt+S opens the Settings page, which shows the settings of the engine server, sends each change, and keeps its section in the page state of the Tab', async () => {
  const engine = startApp([]);
  await act(async () => {});
  expect(press(document.body, 'KeyS', { ctrlKey: true, altKey: true })).toBe(false);
  expect(engine.sent).toContainEqual({ type: 'tab-page', page: { id: 'settings' }, newTab: false });
  const page = within(screen.getByTestId('page'));
  fireEvent.click(page.getByRole('button', { name: 'Sidebar' }));
  expect(page.getByRole('combobox', { name: 'Sessions per Project' }).getAttribute('data-value')).toBe('5');

  engine.deliver({ type: 'settings', settings: { ...pageSettings(defaultSettings), sessionsPerProject: 20 } });
  expect(page.getByRole('combobox', { name: 'Sessions per Project' }).getAttribute('data-value')).toBe('20');
  fireEvent.click(page.getByRole('combobox', { name: 'Sessions per Project' }));
  fireEvent.click(page.getByRole('option', { name: 'All' }));
  fireEvent.click(page.getByRole('button', { name: 'Reset Sessions per Project' }));
  expect(engine.sent.filter((message) => message.type === 'settings-change')).toEqual([
    { type: 'settings-change', key: 'sessionsPerProject', value: 'all' },
    { type: 'settings-change', key: 'sessionsPerProject' },
  ]);

  fireEvent.click(page.getByRole('button', { name: 'Keys' }));
  expect(engine.sent).toContainEqual({ type: 'tab-page-state', tab: 't1', page: 'settings', state: { section: 'keys' } });
  expect(page.getByRole('table', { name: 'Whole window' })).toBeTruthy();
});

test('the Prompt box asks for its Arrow Up history again when the Prompts of other Devices go off', async () => {
  const engine = startApp([]);
  await act(async () => {});
  const asks = (): number => engine.sent.filter((message) => message.type === 'prompt-history').length;
  await vi.waitFor(() => expect(asks()).toBeGreaterThan(0));
  const before = asks();
  const page = pageSettings(defaultSettings);
  engine.deliver({ type: 'settings', settings: { ...page, devices: { ...page.devices, promptsFromDevices: false } } });
  await vi.waitFor(() => expect(asks()).toBe(before + 1));
});

test('the Builds section shows the Builds list of the engine server, and its Apply and Roll back send the build requests', async () => {
  const engine = startApp([], [], { tabs: [{ id: 't1', sessionId: null, page: { id: 'settings', state: { section: 'builds' } } }], active: 't1', closed: [] });
  await act(async () => {});
  const row = (number: number, current: boolean) => ({ number, time: '2026-11-01T10:00:00.000Z', branch: 'master', commit: 'abc', uncommitted: false, state: 'good' as const, current, lastGood: number === 1 });
  engine.deliver({ type: 'builds', builds: { builds: [row(3, false), row(2, true), row(1, false)], last: null, running: null } });
  const page = within(screen.getByTestId('page'));

  fireEvent.click(page.getByRole('button', { name: 'Apply build 3' }));
  fireEvent.click(page.getByRole('button', { name: 'Roll back to build 1' }));
  expect(engine.sent.filter((message) => message.type.startsWith('build-'))).toEqual([{ type: 'build-apply', build: 3 }, { type: 'build-roll-back' }]);
  engine.deliver({ type: 'builds', builds: { builds: [row(3, false), row(2, true), row(1, false)], last: null, running: 3 } });
  expect(page.getByRole('status').textContent).toBe('Build 3 is being applied.');
});

const motor = { sessionId: 's2', file: 'C:/claude/projects/C--work-motor/s2.jsonl', name: 'Fix the motor', project: { path: 'C:/work/motor', name: 'the-motor', folderGone: false }, folder: 'C:/work/my motor', worktree: null, origin: 'cli' as const, device: null, created: 1, lastActivity: 2, length: 12, link: null };

test('a click on the row of the Session that shows already puts the focus into the Prompt box, also from the filter', async () => {
  const engine = startApp([], [], { tabs: [{ id: 't1', sessionId: motor.sessionId, page: null }], active: 't1', closed: [] });
  engine.deliver({ type: 'session-added', session: motor });
  await act(async () => {});
  screen.getByRole('textbox', { name: 'Filter Sessions' }).focus();

  fireEvent.click(within(screen.getByRole('region', { name: 'the-motor' })).getByRole('option'));

  await vi.waitFor(() => expect(document.activeElement?.getAttribute('aria-label')).toBe('Prompt'));
});

test('F2 right after a click on the row of the Session that shows already keeps the name field: the late focus of the click does not close it', async () => {
  const engine = startApp([], [], { tabs: [{ id: 't1', sessionId: motor.sessionId, page: null }], active: 't1', closed: [] });
  engine.deliver({ type: 'session-added', session: motor });
  await act(async () => {});

  fireEvent.click(within(screen.getByRole('region', { name: 'the-motor' })).getByRole('option'));
  fireEvent.keyDown(document.body, { key: 'F2', code: 'F2' });
  const field = screen.getByRole('textbox', { name: 'Session name' });
  field.focus();
  await act(async () => new Promise((resolve) => setTimeout(resolve, 30)));

  expect(screen.getByRole('textbox', { name: 'Session name' })).toBe(field);
  expect(document.activeElement).toBe(field);
});

test('the Session menu sets and clears the Marks with a check while set, and the Project menu opens the New Session page, sets its Marks, and shows the folder', async () => {
  const engine = startApp([], [], threeTabs);
  engine.deliver({ type: 'session-added', session: motor });
  engine.deliver({ type: 'marks', marks: { sessions: { [motor.sessionId]: { pinned: true, unimportant: false, archived: false, position: 0 } }, projects: {} } });
  const row = within(screen.getByRole('region', { name: 'Pinned' })).getByRole('option');
  fireEvent.contextMenu(row, { clientX: 40, clientY: 50 });
  const menu = await screen.findByRole('menu', { name: 'Session menu' });
  expect(within(menu).getByRole('menuitemcheckbox', { name: /Pin/ }).getAttribute('aria-checked')).toBe('true');
  fireEvent.click(within(menu).getByRole('menuitemcheckbox', { name: /Pin/ }));
  expect(engine.sent).toContainEqual({ type: 'set-mark', target: { session: motor.sessionId }, mark: 'pinned', on: false });
  fireEvent.contextMenu(row, { clientX: 40, clientY: 50 });
  fireEvent.click(within(await screen.findByRole('menu', { name: 'Session menu' })).getByRole('menuitemcheckbox', { name: 'Archive' }));
  expect(engine.sent).toContainEqual({ type: 'set-mark', target: { session: motor.sessionId }, mark: 'archived', on: true });
  expect(screen.getByTestId('list-bar').textContent).toContain('Archived “Fix the motor”');
  fireEvent.click(within(screen.getByTestId('list-bar')).getByRole('button', { name: 'Undo' }));
  expect(engine.sent.at(-1)).toEqual({ type: 'set-mark', target: { session: motor.sessionId }, mark: 'archived', on: false });
  expect(screen.queryByTestId('list-bar')).toBeNull();

  engine.deliver({ type: 'marks', marks: { sessions: {}, projects: {} } });
  const project = motor.project?.path ?? '';
  fireEvent.contextMenu(within(screen.getByRole('region', { name: 'the-motor' })).getByRole('button', { expanded: true }), { clientX: 10, clientY: 10 });
  const projectMenu = await screen.findByRole('menu', { name: 'Project menu' });
  expect([...projectMenu.querySelectorAll('[role^="menuitem"]')].map((item) => item.textContent)).toEqual(['New Session here', 'New Terminal Tab', 'Pin', 'Unimportant', 'Move to group▸', 'Show in Explorer', 'Copy path', 'Project settings…', 'Fold all Projects', 'Scroll bar of the Sidebar▸']);
  expect(engine.sent).toContainEqual({ type: 'project-settings-load', project });
  fireEvent.click(within(projectMenu).getByRole('menuitemcheckbox', { name: 'Unimportant' }));
  expect(engine.sent).toContainEqual({ type: 'set-mark', target: { project }, mark: 'unimportant', on: true });
  fireEvent.contextMenu(within(screen.getByRole('region', { name: 'the-motor' })).getByRole('button', { expanded: true }), { clientX: 10, clientY: 10 });
  fireEvent.click(within(await screen.findByRole('menu', { name: 'Project menu' })).getByRole('menuitem', { name: 'New Session here' }));
  expect(engine.sent).toContainEqual({ type: 'tab-new-session', folder: project });
  fireEvent.contextMenu(within(screen.getByRole('region', { name: 'the-motor' })).getByRole('button', { expanded: true }), { clientX: 10, clientY: 10 });
  fireEvent.click(within(await screen.findByRole('menu', { name: 'Project menu' })).getByRole('menuitem', { name: 'New Terminal Tab' }));
  expect(engine.sent).toContainEqual({ type: 'tab-new-session', folder: project, newTab: true, mode: 'terminal' });
  fireEvent.contextMenu(within(screen.getByRole('region', { name: 'the-motor' })).getByRole('button', { expanded: true }), { clientX: 10, clientY: 10 });
  fireEvent.click(within(await screen.findByRole('menu', { name: 'Project menu' })).getByRole('menuitem', { name: 'Show in Explorer' }));
  expect(engine.sent).toContainEqual(expect.objectContaining({ type: 'project-action', action: 'show-in-explorer', project }));

  const openProjectMenu = async (): Promise<HTMLElement> => {
    fireEvent.contextMenu(within(screen.getByRole('region', { name: 'the-motor' })).getByRole('button', { expanded: true }), { clientX: 10, clientY: 10 });
    return screen.findByRole('menu', { name: 'Project menu' });
  };
  engine.deliver({ type: 'project-settings', project, settings: { startCommand: null, startOnResume: false, defaultModel: null, defaultEffort: null, defaultPermissionMode: null } });
  expect(within(await openProjectMenu()).queryByRole('menuitem', { name: 'Run the Start command' })).toBeNull();
  engine.deliver({ type: 'project-settings', project, settings: { startCommand: 'start-demo', startOnResume: false, defaultModel: null, defaultEffort: null, defaultPermissionMode: null } });
  fireEvent.click(within(screen.getByRole('menu', { name: 'Project menu' })).getByRole('menuitem', { name: 'Run the Start command' }));
  expect(engine.sent).toContainEqual({ type: 'start-command-run', id: expect.any(Number), project });
  engine.deliver({ type: 'start-command-result', id: 1, ok: true, text: 'The Start command ran in motor.' });
  expect(await screen.findByText('The Start command ran in motor.')).toBeTruthy();
  fireEvent.click(within(await openProjectMenu()).getByRole('menuitem', { name: 'Project settings…' }));
  const dialog = await screen.findByRole('dialog', { name: 'Project settings' });
  expect(within(dialog).getByRole<HTMLInputElement>('textbox', { name: 'Start command' }).value).toBe('start-demo');
  fireEvent.change(within(dialog).getByRole('textbox', { name: 'Start command' }), { target: { value: 'powershell -File go.ps1' } });
  fireEvent.click(within(dialog).getByRole('switch', { name: 'Also run it when a Session resumes' }));
  expect(within(dialog).getByRole('combobox', { name: 'Default model' }).textContent).toContain('Global default');
  fireEvent.click(within(dialog).getByRole('combobox', { name: 'Default effort' }));
  fireEvent.click(within(within(dialog).getByRole('listbox', { name: 'Default effort choices' })).getByRole('option', { name: 'Last used in this Project' }));
  fireEvent.click(within(dialog).getByRole('combobox', { name: 'Default permission mode' }));
  fireEvent.click(within(within(dialog).getByRole('listbox', { name: 'Default permission mode choices' })).getByRole('option', { name: 'plan' }));
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
  expect(engine.sent).toContainEqual({ type: 'project-settings-save', project, settings: { startCommand: 'powershell -File go.ps1', startOnResume: true, defaultModel: null, defaultEffort: 'last-used', defaultPermissionMode: 'plan' } });
  expect(screen.queryByRole('dialog', { name: 'Project settings' })).toBeNull();
});

test('the Session menu shows Mark as read while the Session is Unread or an error stopped it, and Mark as completed only while it waits for you; each sends its seen action', async () => {
  const engine = startApp([], [], threeTabs);
  engine.deliver({ type: 'session-added', session: motor });
  engine.deliver({ type: 'session-state', sessionId: motor.sessionId, state: { state: 'needs-you', needs: { kind: 'permission', detail: null }, tasks: false, busy: false, turnEnd: 1, unread: true } });
  const row = within(screen.getByRole('region', { name: 'the-motor' })).getByRole('option');
  fireEvent.contextMenu(row, { clientX: 40, clientY: 50 });
  const menu = await screen.findByRole('menu', { name: 'Session menu' });
  expect(within(menu).getAllByRole('menuitem').map((item) => item.textContent).slice(2, 4)).toEqual(['Mark as readAlt+Shift+R', 'Mark as completed']);
  fireEvent.click(within(menu).getByRole('menuitem', { name: 'Mark as completed' }));
  expect(engine.sent).toContainEqual({ type: 'session-seen', sessionId: motor.sessionId, action: 'completed' });
  fireEvent.contextMenu(row, { clientX: 40, clientY: 50 });
  fireEvent.click(within(await screen.findByRole('menu', { name: 'Session menu' })).getByRole('menuitem', { name: 'Mark as read' }));
  expect(engine.sent).toContainEqual({ type: 'session-seen', sessionId: motor.sessionId, action: 'read' });

  engine.deliver({ type: 'session-state', sessionId: motor.sessionId, state: { state: 'needs-you', needs: { kind: 'error', detail: null }, tasks: false, busy: false, turnEnd: 1, unread: false } });
  fireEvent.contextMenu(row, { clientX: 40, clientY: 50 });
  const items = within(await screen.findByRole('menu', { name: 'Session menu' })).getAllByRole('menuitem').map((item) => item.textContent);
  expect(items).toContain('Mark as readAlt+Shift+R');
  expect(items).not.toContain('Mark as completed');
});

test('a right-click on a Sidebar row opens the Session menu with its items in order and in groups; Copy ID and Copy resume command copy, Info shows the facts, and an Extension item shows in the menu', async () => {
  const copy = vi.fn();
  vi.stubGlobal('harness', { setZoom: () => {}, copy });
  const engine = startApp([sample], [], threeTabs);
  engine.deliver({ type: 'session-added', session: motor });
  const row = within(screen.getByRole('region', { name: 'the-motor' })).getByRole('option');
  fireEvent.contextMenu(row, { clientX: 40, clientY: 50 });
  const menu = await screen.findByRole('menu', { name: 'Session menu' });
  await within(menu).findByRole('menuitem', { name: 'Open the sample page' });
  expect(within(menu).getAllByRole('menuitem').map((item) => item.textContent)).toEqual([
    'Open in new TabCtrl+Enter',
    'RenameF2',
    'Mark as unread',
    'Modes▸',
    'Fork▸',
    'Open in▸',
    'Copy▸',
    'Info',
    'Move to Project…',
    'Open the sample page',
    'DeleteDelete',
  ]);
  expect(within(menu).getAllByRole('separator')).toHaveLength(5);
  expect(within(menu).getAllByRole('menuitemcheckbox').map((item) => [item.textContent, item.getAttribute('aria-checked')])).toEqual([
    ['Pin', 'false'],
    ['Mute notifications', 'false'],
    ['Unimportant', 'false'],
    ['Archive', 'false'],
  ]);
  const inMenu = (parent: RegExp, name: string): HTMLElement => {
    fireEvent.click(within(screen.getByRole('menu', { name: 'Session menu' })).getByRole('menuitem', { name: parent }));
    return within(screen.getByRole('menu', { name: 'Session menu' })).getByRole('menuitem', { name });
  };
  fireEvent.click(inMenu(/^Copy/, 'Session ID'));
  expect(copy).toHaveBeenLastCalledWith('s2');
  expect(screen.queryByRole('menu')).toBeNull();
  fireEvent.contextMenu(row, { clientX: 40, clientY: 50 });
  fireEvent.click(inMenu(/^Copy/, 'Resume command'));
  expect(copy).toHaveBeenLastCalledWith('cmd /c "cd /d C:/work/my motor && claude -r s2"');
  fireEvent.contextMenu(row, { clientX: 40, clientY: 50 });
  fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: 'Info' }));
  const info = screen.getByRole('dialog', { name: 'Session info' });
  expect(within(info).getByText('C:/work/my motor')).toBeTruthy();
  expect(within(info).getByText('12')).toBeTruthy();
  expect(engine.sent).toContainEqual({ type: 'session-words', sessionId: 's2' });
  act(() => engine.deliver({ type: 'session-words', sessionId: 's2', words: { you: { words: 1200, chars: 6400 }, claude: { words: 34000, chars: 190000 } } }));
  expect(within(info).getByText(/^You: 1,200 words, 6,400 characters/).textContent?.replaceAll('\u00a0', ' ')).toBe('You: 1,200 words, 6,400 characters\nClaude: 34,000 words, 190,000 characters\nTotal: 35,200 words, 196,400 characters');
  fireEvent.click(within(info).getByRole('button', { name: 'Close' }));
  fireEvent.contextMenu(row, { clientX: 40, clientY: 50 });
  fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: 'Open in new Tab' }));
  expect(engine.sent).toContainEqual({ type: 'open-session', sessionId: 's2', newTab: true });
  fireEvent.contextMenu(row, { clientX: 40, clientY: 50 });
  fireEvent.click(inMenu(/^Fork/, 'Fork in the same folder'), { ctrlKey: true });
  expect(engine.sent).toContainEqual({ type: 'fork', source: 's2', start: { kind: 'end' }, tab: 'new' });
  expect(engine.sent).toContainEqual({ type: 'folder-facts', folder: 'C:/work/my motor' });
  engine.deliver({ type: 'folder-facts', folder: 'C:/work/my motor', git: false, unity: false, worktrees: null, project: 'C:/work/my motor', start: { startCommand: null, startOnResume: false, defaultModel: null, defaultEffort: null, defaultPermissionMode: null }, defaults: { model: null, effort: null, permissionMode: null } });
  fireEvent.contextMenu(row, { clientX: 40, clientY: 50 });
  expect(inMenu(/^Fork/, 'Fork into a new worktree').getAttribute('title')).toBe('The Project is not a git repository');
});

test('Extension items with one submenu name show as one entry in their slot, which opens the items under it', async () => {
  const runs: unknown[] = [];
  const exporter: UiExtensionEntry = {
    name: 'export-import',
    load: async () => ({
      default: defineUi({}, () => ({
        commands: [
          { name: 'export-markdown', title: 'Export as Markdown', sessionMenu: true, submenu: 'Export', run: (input) => void runs.push(['markdown', input]) },
          { name: 'export-bundle', title: 'Export as bundle', sessionMenu: true, submenu: 'Export', run: (input) => void runs.push(['bundle', input]) },
        ],
      })),
    }),
  };
  const engine = startApp([exporter], [], threeTabs);
  engine.deliver({ type: 'session-added', session: motor });
  const row = within(screen.getByRole('region', { name: 'the-motor' })).getByRole('option');
  fireEvent.contextMenu(row, { clientX: 40, clientY: 50 });
  const menu = await screen.findByRole('menu', { name: 'Session menu' });
  const entry = await within(menu).findByRole('menuitem', { name: /^Export/ });
  const names = within(menu).getAllByRole('menuitem').map((item) => item.textContent);
  expect(names.indexOf(entry.textContent)).toBe(names.indexOf('Copy▸') + 1);
  expect(within(menu).queryByRole('menuitem', { name: 'Export as Markdown' })).toBeNull();
  fireEvent.click(entry);
  expect(entry.getAttribute('aria-expanded')).toBe('true');
  fireEvent.click(within(menu).getByRole('menuitem', { name: 'Export as bundle' }));
  await vi.waitFor(() => expect(runs).toEqual([['bundle', { sessionId: 's2' }]]));
  expect(screen.queryByRole('menu')).toBeNull();
});

test('Open in the Claude app runs on the engine server, and its error shows in the menu', async () => {
  const engine = startApp([], [], threeTabs);
  engine.deliver({ type: 'session-added', session: motor });
  fireEvent.contextMenu(within(screen.getByRole('region', { name: 'the-motor' })).getByRole('option'), { clientX: 40, clientY: 50 });
  fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: 'Open in' }));
  fireEvent.click(within(screen.getByRole('menu', { name: 'Session menu' })).getByRole('menuitem', { name: 'Claude app' }));
  const sent = engine.sent.find((message) => message.type === 'session-action');
  expect(sent).toMatchObject({ type: 'session-action', action: 'open-in-app', sessionId: 's2' });
  engine.deliver({ type: 'session-action-result', id: (sent as { id: number }).id, error: 'claude --desktop ended with code 1: made up' });
  expect(await within(screen.getByRole('menu', { name: 'Session menu' })).findByRole('alert')).toBeTruthy();
  expect(screen.getByRole('alert').textContent).toBe('claude --desktop ended with code 1: made up');
});

test('with the Tab filter, the Tab keys, a close, and Close other Tabs count only the Tabs that show', () => {
  const engine = startApp([], [], { ...threeTabs, tabs: [...threeTabs.tabs, { id: 't4', sessionId: 's4', page: null }, { id: 't5', sessionId: 's5', page: null }], active: 't1' });
  for (const sessionId of ['s4', 's5']) engine.deliver({ type: 'session-state', sessionId, state: { state: 'running', needs: null, tasks: false, busy: true, turnEnd: null } });
  const shown = (): Array<string | null> => screen.getAllByRole('tab').map((tab) => tab.getAttribute('data-tab'));
  expect(shown()).toEqual(['t1', 't2', 't3', 't4', 't5']);
  fireEvent.click(screen.getByRole('button', { name: 'Only Tabs that work or are unread' }));
  expect(engine.sent).toContainEqual({ type: 'settings-change', key: 'filterTabs', value: true });
  engine.deliver({ type: 'settings', settings: { ...pageSettings(defaultSettings), filterTabs: true } });
  expect(shown()).toEqual(['t1', 't4', 't5']);
  expect(screen.getByRole('button', { name: 'Only Tabs that work or are unread' }).title).toBe('Show all Tabs (2 hidden)');

  press(document.body, 'KeyW', { ctrlKey: true });
  expect(engine.sent.at(-1)).toEqual({ type: 'tab-close', tab: 't1', next: 't4' });
  press(document.body, 'Tab', { ctrlKey: true });
  expect(shown()).toEqual(['t4', 't5']);
  expect(engine.sent.filter((message) => message.type === 'tab-activate').at(-1)).toEqual({ type: 'tab-activate', tab: 't4' });
  press(document.body, 'Digit2', { ctrlKey: true });
  expect(engine.sent.filter((message) => message.type === 'tab-activate').at(-1)).toEqual({ type: 'tab-activate', tab: 't5' });

  fireEvent.contextMenu(screen.getAllByRole('tab')[1] as HTMLElement, { clientX: 10, clientY: 10 });
  fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: 'Close other Tabs' }));
  expect(engine.sent.at(-1)).toEqual({ type: 'tab-close', tab: 't4', next: 't5' });
  expect(engine.sent.some((message) => message.type === 'tab-close-others')).toBe(false);
});

test('the Tab menu starts with the items of the Tab, and then come the items of its Session; a Tab with no Session shows only the first ones; Alt+Enter opens the menu of the active Session', () => {
  const engine = startApp([], [], { ...threeTabs, closed: [{ id: 'c1', sessionId: 's9', page: null, closedAt: 1 }] });
  fireEvent.contextMenu(screen.getAllByRole('tab')[2] as HTMLElement, { clientX: 10, clientY: 10 });
  expect(within(screen.getByRole('menu')).getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['CloseCtrl+W', 'Close other Tabs', 'Reopen closed TabCtrl+Shift+T', 'Lock Tab', 'Split and move▸']);
  fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: /^Split and move/ }));
  expect(within(screen.getByRole('menu', { name: 'Split and move' })).getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['Split right', 'Split down', 'Move to new window', 'Save window as shortcut…']);
  fireEvent.click(within(screen.getByRole('menu', { name: 'Session menu' })).getByRole('menuitem', { name: 'Lock Tab' }));
  expect(engine.sent).toContainEqual({ type: 'tab-lock', tab: 't3', locked: true });
  fireEvent.contextMenu(screen.getAllByRole('tab')[2] as HTMLElement, { clientX: 10, clientY: 10 });
  fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: 'Close other Tabs' }));
  expect(engine.sent).toContainEqual({ type: 'tab-close-others', tab: 't3' });
  fireEvent.contextMenu(screen.getAllByRole('tab')[0] as HTMLElement, { clientX: 10, clientY: 10 });
  const items = within(screen.getByRole('menu')).getAllByRole('menuitem').map((item) => item.textContent);
  expect(items).toEqual(['CloseCtrl+W', 'Close other Tabs', 'Reopen closed TabCtrl+Shift+T', 'Lock Tab', 'Split and move▸', 'Chat view▸', 'RenameF2', 'Mark as unread', 'Fork▸', 'Open in▸', 'Copy▸', 'More▸']);
  fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: 'Reopen closed Tab' }));
  expect(engine.sent).toContainEqual({ type: 'tab-reopen-last' });
  press(document.body, 'Enter', { altKey: true });
  expect(within(screen.getByRole('menu')).getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['Open in new Tab', 'RenameF2', 'Mark as unread', 'Modes▸', 'Fork▸', 'Open in▸', 'Copy▸']);
  fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: /^Copy/ }));
  expect(within(screen.getByRole('menu', { name: 'Copy' })).getByRole('menuitem', { name: 'Resume command' }).getAttribute('title')).toBe('The folder of the Session is not known');
});

test('a permission prompt of the Session in the active Tab docks as a card, a number answers it, and text in the box answers it too', async () => {
  const engine = startApp([]);
  const wait = { kind: 'permission' as const, id: 'toolu_1', tool: 'Bash', target: 'git push', input: { command: 'git push' }, reason: null };
  engine.deliver({ type: 'engine', sessionId: 'session-1', engine: { state: 'running', stopReason: null, waits: [wait] } });
  const box = await boxOf();

  expect(screen.getByRole('region', { name: 'Permission prompt' }).textContent).toContain('git push');
  fireEvent.keyDown(box, { code: 'Digit2', key: '2' });
  typeInto(box, 'Use the dry run first.');
  press(box, 'Enter');

  expect(engine.sent.filter((message) => message.type === 'answer')).toEqual([
    { type: 'answer', sessionId: 'session-1', id: 'toolu_1', answer: 'session' },
    { type: 'answer', sessionId: 'session-1', id: 'toolu_1', answer: { text: 'Use the dry run first.' } },
  ]);

  engine.deliver({ type: 'engine', sessionId: 'session-1', engine: { state: 'running', stopReason: null, waits: [] } });
  expect(screen.queryByRole('region', { name: 'Permission prompt' })).toBeNull();
});

test('text in the box goes out as a Prompt while a card waits that takes no text, so it is never lost', async () => {
  const engine = startApp([]);
  engine.deliver({ type: 'engine', sessionId: 'session-1', engine: { state: 'running', stopReason: null, waits: [{ kind: 'goal', id: 'goal-1', goal: 'One clock format' }] } });
  const box = await boxOf();

  typeInto(box, 'Also check the export.');
  press(box, 'Enter');

  expect(screen.getByRole('region', { name: 'Goal proposal' })).toBeTruthy();
  expect(engine.sent).toContainEqual({ type: 'send-prompt', id: expect.any(String), tab: 't1', draft: { parts: [{ kind: 'text', text: 'Also check the export.' }], cursor: 0 } });
});

test('while the engine server is down, the window shows Reconnecting, Send is off with no new line in the Prompt box, a new Tab shows at once and takes the text, and its step goes out after the reconnect, which comes by itself, with no jump back', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout'] });
  try {
    const first = startApp([]);
    await act(async () => {});
    first.drop();

    expect(screen.getByTestId('reconnecting').textContent).toBe('Reconnecting');
    expect(screen.queryByText('Reconnecting', { selector: 'span' })).toBeNull();
    const send = screen.getByRole<HTMLButtonElement>('button', { name: 'Send' });
    expect(send.disabled).toBe(true);
    expect(send.title).toBe('Reconnecting');
    const shownTabs = (): Array<string | null> => screen.getAllByRole('tab').map((tab) => tab.getAttribute('aria-selected'));
    fireEvent.click(screen.getByRole('button', { name: 'New Tab' }));
    expect(shownTabs()).toEqual(['false', 'true']);
    typeInto(screen.getByRole('textbox', { name: 'Prompt' }), 'Write a page.');

    act(() => vi.advanceTimersByTime(250));
    const second = FakeEngineServer.current;
    expect(second).not.toBe(first);
    expect(second.sent).toEqual([]);
    second.snapshot();
    const made = second.sent.find((message) => message.type === 'tab-page');
    expect(made).toMatchObject({ newTab: true, newId: expect.any(String), page: { id: 'new-session' } });
    expect(shownTabs()).toEqual(['false', 'true']);
    expect(screen.queryByTestId('reconnecting')).toBeNull();

    second.deliver({ type: 'tabs', tabs: oneTab });
    expect(shownTabs()).toEqual(['false', 'true']);
    act(() => vi.advanceTimersByTime(1000));
    expect(second.sent).toContainEqual(expect.objectContaining({ type: 'save-draft', owner: `tab:${made?.type === 'tab-page' ? made.newId : ''}`, draft: { parts: [{ kind: 'text', text: 'Write a page.' }], cursor: 0 } }));
    second.deliver({ type: 'tab-activated' });
    expect(shownTabs()).toEqual(['true']);
  } finally {
    vi.useRealTimers();
  }
});

test('a Prompt that the old engine server did not take before a restart goes out again after it and shows "Sending…" until then, and one that it took does not', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout'] });
  try {
    const first = startApp([]);
    const box = await boxOf();
    const send = (text: string): string => {
      typeInto(box, text);
      press(box, 'Enter');
      const sent = first.sent.findLast((message) => message.type === 'send-prompt');
      return sent?.type === 'send-prompt' ? (sent.id ?? '') : '';
    };
    first.deliver({ type: 'got', held: send('Look at the lamp.') });
    const lost = send('Then look at the clock.');
    first.drop();
    act(() => vi.advanceTimersByTime(250));
    const second = FakeEngineServer.current;
    second.snapshot();

    expect(second.sent.filter((message) => message.type === 'send-prompt')).toEqual([{ type: 'send-prompt', id: lost, held: lost, again: true, tab: 't1', draft: { parts: [{ kind: 'text', text: 'Then look at the clock.' }], cursor: 0 } }]);
    expect(screen.getByText('Then look at the clock.')).toBeTruthy();
    expect(screen.queryByText('Look at the lamp.')).toBeNull();
    second.deliver({ type: 'got', held: lost });
    second.drop();
    act(() => vi.advanceTimersByTime(250));
    const third = FakeEngineServer.current;
    third.snapshot();
    expect(third.sent.filter((message) => message.type === 'send-prompt')).toEqual([]);
  } finally {
    vi.useRealTimers();
  }
});

test('an update that loads the page again leaves the text in the filter of the Session list', () => {
  onTestFinished(() => sessionStorage.clear());
  startApp([]);
  const filter = (): HTMLInputElement => screen.getByRole<HTMLInputElement>('textbox', { name: 'Filter Sessions' });
  fireEvent.change(filter(), { target: { value: 'lamp' } });
  window.dispatchEvent(new Event('pagehide'));
  cleanup();
  startApp([]);
  expect(filter().value).toBe('lamp');
});

test('a menu call that waits for the engine server gets an error when the socket closes, and a reconnect keeps the window mounted and watches its data again', async () => {
  const first = startApp([sample], [], threeTabs);
  first.deliver({ type: 'session-added', session: motor });
  await vi.waitFor(() => expect(first.sent.filter((message) => message.type === 'ext-watch').length).toBeGreaterThan(1));
  vi.useFakeTimers({ toFake: ['setTimeout'] });
  try {
    fireEvent.contextMenu(within(screen.getByRole('region', { name: 'the-motor' })).getByRole('option'), { clientX: 40, clientY: 50 });
    fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: 'Open in' }));
    fireEvent.click(within(screen.getByRole('menu', { name: 'Open in' })).getByRole('menuitem', { name: 'Claude app' }));
    const sidebar = screen.getByTestId('sidebar-modules');
    first.drop();
    await act(async () => {});
    expect(within(screen.getByRole('menu', { name: 'Open in' })).getByRole('alert').textContent).toBe('The Harness is reconnecting. Try again in a moment.');

    act(() => vi.advanceTimersByTime(1000));
    const second = FakeEngineServer.current;
    second.snapshot([], 100, threeTabs);
    await act(async () => {});
    expect(screen.getByTestId('sidebar-modules')).toBe(sidebar);
    expect(screen.getByRole('menu', { name: 'Session menu' })).toBeTruthy();
    expect(second.sent.filter((message) => message.type === 'ext-watch').map((message) => message.data)).toEqual(expect.arrayContaining(['count', 'greeting']));
    expect(second.sent.some((message) => message.type === 'draft-load')).toBe(true);
  } finally {
    vi.useRealTimers();
  }
});

test('the window shell gets the tray facts again only when they change', () => {
  const setTray = vi.fn();
  vi.stubGlobal('harness', { setZoom: () => {}, setTray });
  const engine = startApp([]);
  engine.deliver({ type: 'session-added', session: motor });
  const calls = setTray.mock.calls.length;
  engine.deliver({ type: 'session-changed', session: { ...motor, length: 13, lastActivity: 3 } });
  engine.deliver({ type: 'session-state', sessionId: 's2', state: { state: 'idle', needs: null, tasks: false, busy: false, turnEnd: null } });
  expect(setTray).toHaveBeenCalledTimes(calls);
  engine.deliver({ type: 'session-state', sessionId: 's2', state: { state: 'running', needs: null, tasks: false, busy: true, turnEnd: null } });
  expect(setTray).toHaveBeenCalledTimes(calls + 1);
  expect(setTray.mock.calls.at(-1)?.[0]).toMatchObject({ running: 1, needs: 0 });
});

test('a cut-off turn shows the Continue banner in the docked area, Continue sends the continue request, and the Prompt box stays open for a new Prompt', async () => {
  const engine = startApp([]);
  engine.deliver({ type: 'engine', sessionId: 'session-1', engine: { state: 'stopped', stopReason: 'Claude Code stopped during the Turn.', waits: [] } });
  engine.deliver({ type: 'cuts', cuts: { 'session-1': Date.parse('2026-11-01T10:00:00.000Z') } });
  await boxOf();

  const banner = screen.getByRole('region', { name: 'Continue banner' });
  expect(banner.textContent).toContain('The Turn stopped before its end');
  expect(screen.queryByText('Claude Code stopped during the Turn.')).toBeNull();
  fireEvent.click(within(banner).getByRole('button', { name: 'Continue' }));
  expect(engine.sent).toContainEqual({ type: 'continue', sessionId: 'session-1' });

  typeInto(screen.getByRole('textbox', { name: 'Prompt' }), 'Go on another way.');
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Send' }).disabled).toBe(false);
});

test('the trust question shows on the New Session page of its Tab, Trust and Cancel answer it, and the page asks for the git facts of its folder', () => {
  const engine = startApp([], [], { tabs: [{ id: 't1', sessionId: null, page: { id: 'new-session', state: { folder: 'C:/work/mcp' } } }], active: 't1', closed: [] });
  expect(engine.sent).toContainEqual({ type: 'folder-facts', folder: 'C:/work/mcp' });
  engine.deliver({ type: 'ask', tab: 't1', ask: { kind: 'trust', project: 'C:/work/mcp' } });
  const card = screen.getByRole('region', { name: 'Trust this folder?' });
  fireEvent.click(within(card).getByRole('button', { name: 'Cancel' }));
  fireEvent.click(within(card).getByRole('button', { name: 'Trust' }));
  expect(engine.sent.filter((message) => message.type === 'ask-answer')).toEqual([
    { type: 'ask-answer', tab: 't1', yes: false },
    { type: 'ask-answer', tab: 't1', yes: true },
  ]);
  engine.deliver({ type: 'ask', tab: 't1', ask: null });
  expect(screen.queryByRole('region', { name: 'Trust this folder?' })).toBeNull();
});

test('a Session that another program has open shows a lock on its Tab, a banner with the program and its state, Send off with a note, and banner Fork forks at the latest message; it unlocks by itself', async () => {
  const engine = startApp([]);
  await boxOf();
  const banner = (): string => screen.getByTestId('elsewhere-banner').textContent ?? '';

  engine.deliver({ type: 'elsewhere', sessionId: 'session-1', info: { program: 'app', status: 'busy', waitingFor: null } });
  expect(banner()).toBe('Open in the Claude app · it runs a Turn now. This Tab is read-only until the app closes the Session.Open here anywayFork');
  expect(screen.getByTestId('tab-lock').title).toBe('Open in the Claude app');
  expect(screen.getByText('Send is off while the Claude app has this Session open')).toBeDefined();
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Send' }).disabled).toBe(true);

  engine.deliver({ type: 'elsewhere', sessionId: 'session-1', info: { program: 'app', status: 'waiting', waitingFor: 'permission prompt' } });
  expect(banner()).toContain('Open in the Claude app · it waits for an answer.');
  engine.deliver({ type: 'elsewhere', sessionId: 'session-1', info: { program: 'app', status: 'idle', waitingFor: null } });
  expect(banner()).toContain('Open in the Claude app · it is idle.');
  engine.deliver({ type: 'elsewhere', sessionId: 'session-1', info: { program: 'cli', status: 'busy', waitingFor: null } });
  expect(banner()).toContain('Open in a CLI · it runs a Turn now. This Tab is read-only until the CLI closes the Session.');
  expect(screen.getByText('Send is off while a CLI has this Session open')).toBeDefined();

  fireEvent.click(within(screen.getByTestId('elsewhere-banner')).getByRole('button', { name: 'Fork' }));
  expect(engine.sent).toContainEqual({ type: 'fork', source: 'session-1', start: { kind: 'latest' }, tab: 'here' });

  engine.deliver({ type: 'elsewhere', sessionId: 'session-1', info: null });
  expect(screen.queryByTestId('elsewhere-banner')).toBeNull();
  expect(screen.queryByTestId('tab-lock')).toBeNull();
  expect(screen.queryByText('Send is off while a CLI has this Session open')).toBeNull();
});

test('queued Prompts show as Queue rows at the end of the chat view, each row edits, sends now, and removes, Ctrl+Enter sends at once, and Up on the first line takes the Queue back', async () => {
  const engine = startApp([]);
  engine.deliver({ type: 'queue', sessionId: 'session-1', rows: ['First', 'Second', 'Third', 'Fourth'].map((text, at) => ({ uuid: `q${at + 1}`, text, later: false })) });
  const box = await boxOf();

  const queue = screen.getByRole('region', { name: 'Queue' });
  expect(queue.textContent).toContain('Queue · Claude reads these after the tool calls that run now');
  const rows = (): Array<string | null> => within(queue).getAllByTestId('queue-row').map((row) => row.textContent);
  expect(rows().slice(0, 2)).toEqual(['⋮⋮FirstEditSend nowRemove', '⋮⋮SecondEditSend nowRemove']);
  const press = (name: string): void => void fireEvent.click(within(queue).getAllByRole('button', { name })[0] as HTMLElement);
  typeInto(box, 'Half typed');
  press('Edit');
  press('Send now');
  expect(rows()).toEqual(['SecondSending…', '⋮⋮ThirdEditSend nowRemove', '⋮⋮FourthEditSend nowRemove']);
  press('Remove');
  expect(rows()).toEqual(['SecondSending…', '⋮⋮FourthEditSend nowRemove']);
  engine.deliver({ type: 'queue', sessionId: 'session-1', rows: [{ uuid: 'q3', text: 'Third', later: false }, { uuid: 'q4', text: 'Fourth', later: false }, { uuid: 'q5', text: 'Fifth', later: false }] });
  expect(rows()).toEqual(['⋮⋮FourthEditSend nowRemove', '⋮⋮FifthEditSend nowRemove']);
  typeInto(box, 'Typed more');
  fireEvent.keyDown(box, { key: 'ArrowUp', code: 'ArrowUp' });
  typeInto(box, 'Steer now');
  fireEvent.keyDown(box, { key: 'Enter', code: 'Enter', ctrlKey: true });

  expect(engine.sent.filter((message) => message.type.startsWith('queue-') || message.type === 'send-now' || message.type === 'save-draft').map((message) => (message.type === 'save-draft' ? { type: message.type, text: draftText(message.draft.parts) } : message))).toEqual([
    { type: 'save-draft', text: 'Half typed' },
    { type: 'queue-edit', sessionId: 'session-1', uuid: 'q1' },
    { type: 'queue-send-now', sessionId: 'session-1', uuid: 'q2' },
    { type: 'queue-remove', uuid: 'q3' },
    { type: 'save-draft', text: 'Typed more' },
    { type: 'queue-take', sessionId: 'session-1' },
    { type: 'send-now', tab: 't1', draft: { parts: [{ kind: 'text', text: 'Steer now' }], cursor: 0 } },
  ]);
});

test('Open here anyway is off with its reason while the other program runs a turn or waits; for an idle program it asks first, Cancel keeps the lock, and Open here sends the request', async () => {
  const engine = startApp([]);
  await boxOf();
  const banner = (): HTMLElement => screen.getByTestId('elsewhere-banner');
  const button = (): HTMLButtonElement => within(banner()).getByRole<HTMLButtonElement>('button', { name: 'Open here anyway' });

  engine.deliver({ type: 'elsewhere', sessionId: 'session-1', info: { program: 'app', status: 'busy', waitingFor: null } });
  expect(button().disabled).toBe(true);
  expect(button().parentElement?.title).toBe('The Claude app runs a Turn now');
  engine.deliver({ type: 'elsewhere', sessionId: 'session-1', info: { program: 'cli', status: 'waiting', waitingFor: 'permission prompt' } });
  expect(button().parentElement?.title).toBe('The CLI waits for an answer');

  engine.deliver({ type: 'elsewhere', sessionId: 'session-1', info: { program: 'cli', status: 'idle', waitingFor: null } });
  expect(button().disabled).toBe(false);
  fireEvent.click(button());
  expect(banner().textContent).toContain('Open here anyway? Then a CLI must not write to this Session again.');
  fireEvent.click(within(banner()).getByRole('button', { name: 'Cancel' }));
  expect(engine.sent.some((message) => message.type === 'open-anyway')).toBe(false);
  expect(button()).toBeDefined();

  fireEvent.click(button());
  fireEvent.click(within(banner()).getByRole('button', { name: 'Open here' }));
  expect(engine.sent).toContainEqual({ type: 'open-anyway', sessionId: 'session-1' });
});

test('an Extension setting goes to settings.json through the nested extensionSettings key, its section opens from the Extension, and a bad value shows the bad-edit notice', async () => {
  const fees: UiExtensionEntry = {
    name: 'fees',
    load: async () => ({
      default: defineUi({ settings: { fee: z.number().positive().optional() } }, (api) => ({
        settings: { title: 'Fees', names: ['Monthly fee'], component: () => <button type="button" onClick={() => api.setSetting('fee', 5)}>Set the fee</button> },
        commands: [{ name: 'open', title: 'Open the fee settings', run: () => api.openSettings('fees') }],
      })),
    }),
  };
  const engine = startApp([fees]);
  await vi.waitFor(() => expect(within(screen.getByTestId('page-buttons')).getByRole('button', { name: 'Settings' })).toBeTruthy());
  engine.deliver({ type: 'settings', settings: { ...pageSettings(defaultSettings), extensionSettings: { fees: { fee: -1 }, other: { kept: true } } } });
  await vi.waitFor(() => expect(screen.getByText(/settings.json has a bad Extension value/).textContent).toContain('extensionSettings.fees.fee'));

  fireEvent.click(within(screen.getByTestId('page-buttons')).getByRole('button', { name: 'Settings' }));
  fireEvent.click(within(screen.getByTestId('page')).getByRole('button', { name: 'Fees' }));
  fireEvent.click(await within(screen.getByTestId('page')).findByRole('button', { name: 'Set the fee' }));
  expect(engine.sent.filter((message) => message.type === 'settings-change')).toEqual([{ type: 'settings-change', key: 'extensionSettings', value: { fees: { fee: 5 }, other: { kept: true } } }]);
});

test('a Harness command whose target is a command of an Extension runs that command with the Session and the arguments, and the command can show a local notice', async () => {
  const ran: unknown[] = [];
  const stats: UiExtensionEntry = {
    name: 'stats',
    load: async () => ({
      default: defineUi({}, (api) => ({
        commands: [{ name: 'usage', title: 'Show the usage', run: (input) => (ran.push(input), api.notice('Usage of this Session: 12 tokens\nCost at API prices: $0.01')) }],
      })),
    }),
  };
  const engine = startApp([stats]);
  const box = await boxOf();
  typeInto(box, '/usage now');
  fireEvent.keyDown(box, { key: 'Escape', code: 'Escape' });
  fireEvent.keyDown(box, { key: 'Enter', code: 'Enter' });

  await vi.waitFor(() => expect(ran).toEqual([{ sessionId: 'session-1', args: 'now' }]));
  expect(screen.getAllByTestId('local-notice').map((note) => note.textContent)).toEqual(['Usage of this Session: 12 tokens\nCost at API prices: $0.01']);
  expect(screen.getByTestId('local-notice').className).toContain('whitespace-pre-line');
  expect(engine.sent.filter((message) => message.type === 'send-prompt')).toEqual([]);
});

test('a notice of work that runs goes away when the work ends, and the result takes its place', async () => {
  let done = (): void => {};
  const maker: UiExtensionEntry = {
    name: 'stats',
    load: async () => ({
      default: defineUi({}, (api) => ({
        commands: [
          {
            name: 'usage',
            title: 'Make it',
            run: async () => {
              const making = new Promise<void>((resolve) => (done = resolve));
              api.notice('Making it…', undefined, making);
              await making;
              api.notice('Copied it.');
            },
          },
        ],
      })),
    }),
  };
  startApp([maker]);
  const box = await boxOf();
  typeInto(box, '/usage');
  fireEvent.keyDown(box, { key: 'Escape', code: 'Escape' });
  fireEvent.keyDown(box, { key: 'Enter', code: 'Enter' });
  const words = (): Array<string | null> => screen.getAllByTestId('local-notice').map((note) => note.textContent);
  await vi.waitFor(() => expect(words()).toEqual([expect.stringContaining('Making it…')]));

  await act(async () => done());
  expect(words()).toEqual(['Copied it.']);
});

test('a Harness command runs its target by name, a command with no built target shows a local notice and never goes to the Engine, and every other command goes to the Engine', async () => {
  const writeText = vi.fn(async () => {});
  vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
  const engine = startApp([]);
  engine.deliver({
    type: 'chat',
    chat: 1,
    header: { project: { path: 'C:\\work\\demo', name: 'demo', folderGone: false }, branch: 'main', origin: 'cli', start: null, version: null },
    rows: [
      { kind: 'prompt', id: 'p1', text: 'Q1', time: null, pastes: [] },
      { kind: 'turn', id: 't1', work: [], counts: { tools: 0, subagents: 0, thinking: 0, thinkingMs: 0, errors: 0 }, reply: 'First **reply**', end: 'reply', ms: 1, model: null, finished: null, outputTokens: null, started: null },
      { kind: 'prompt', id: 'p2', text: 'Q2', time: null, pastes: [] },
      { kind: 'turn', id: 't2', work: [], counts: { tools: 0, subagents: 0, thinking: 0, thinkingMs: 0, errors: 0 }, reply: 'Second reply', end: 'reply', ms: 1, model: null, finished: null, outputTokens: null, started: null },
    ],
    order: ['p1', 't1', 'p2', 't2'],
    live: null,
    focus: null,
    view: 'normal',
    width: 'text',
  });
  const box = await boxOf();
  const run = (text: string): void => {
    typeInto(box, text);
    fireEvent.keyDown(box, { key: 'Escape', code: 'Escape' });
    fireEvent.keyDown(box, { key: 'Enter', code: 'Enter' });
  };

  run('/copy 2');
  expect(writeText).toHaveBeenCalledWith('First **reply**');
  run('/diff');
  expect(screen.getAllByTestId('local-notice').map((note) => note.textContent)).toEqual(['Copied the Markdown of reply 2.', '/diff does not work in the Harness yet.']);
  run('/compact');
  expect(engine.sent.filter((message) => message.type === 'send-prompt').map((message) => (message.type === 'send-prompt' ? message.draft.parts : null))).toEqual([[{ kind: 'text', text: '/compact' }]]);

  run('/help');
  expect(screen.getByRole('listbox', { name: 'Commands' }).textContent).toContain('/compact');
  fireEvent.click(screen.getByRole('button', { name: 'Show all keys' }));
  expect(engine.sent).toContainEqual({ type: 'tab-page', page: { id: 'settings', state: { section: 'keys' } } });
  vi.unstubAllGlobals();
  vi.stubGlobal('WebSocket', FakeEngineServer);
});

test('/branch and /fork make a Fork at the end of the Session, with a name or a first Prompt, and /add-dir adds a folder to the Session', async () => {
  const engine = startApp([]);
  const box = await boxOf();
  const run = async (text: string): Promise<void> => {
    typeInto(box, text);
    fireEvent.keyDown(box, { key: 'Escape', code: 'Escape' });
    await act(async () => void fireEvent.keyDown(box, { key: 'Enter', code: 'Enter' }));
  };

  await run('/branch Another way');
  await run('/fork Try it with a table.');
  await run('/fork');
  expect(engine.sent.filter((message) => message.type === 'fork')).toEqual([
    { type: 'fork', source: 'session-1', start: { kind: 'end' }, tab: 'here', title: 'Another way' },
    { type: 'fork', source: 'session-1', start: { kind: 'end' }, tab: 'none', prompt: 'Try it with a table.' },
    { type: 'fork', source: 'session-1', start: { kind: 'end' }, tab: 'none' },
  ]);

  await run('/add-dir "C:\\work\\shared parts"');
  await run('/add-dir');
  expect(engine.sent.filter((message) => message.type === 'add-dir')).toEqual([{ type: 'add-dir', sessionId: 'session-1', folder: 'C:\\work\\shared parts' }]);
  expect(screen.getAllByTestId('local-notice').map((note) => note.textContent)).toEqual(['Use /add-dir <folder>.']);
});

test('/stop and /exit during a Turn ask in a local notice, not in a native dialog, and stop only after the click', async () => {
  const confirm = vi.spyOn(window, 'confirm');
  const engine = startApp([]);
  engine.deliver({ type: 'engine', sessionId: 'session-1', engine: { state: 'running', stopReason: null, waits: [] } });
  const box = await boxOf();
  const run = (text: string): void => {
    typeInto(box, text);
    fireEvent.keyDown(box, { key: 'Enter', code: 'Enter' });
  };
  const stops = (): unknown[] => engine.sent.filter((message) => message.type === 'engine-stop' || message.type === 'tab-close');

  run('/stop');
  expect(screen.getByTestId('local-notice').textContent).toContain('A Turn runs. Stop it and the Session?');
  expect(stops()).toEqual([]);
  fireEvent.click(screen.getByRole('button', { name: 'Stop the Session' }));
  expect(stops()).toEqual([{ type: 'engine-stop', sessionId: 'session-1' }]);
  run('/exit');
  expect(screen.getAllByTestId('local-notice').at(-1)?.textContent).toContain('A Turn runs. Stop it and close the Tab?');
  fireEvent.click(screen.getByRole('button', { name: 'Stop and close' }));
  expect(stops()).toEqual([{ type: 'engine-stop', sessionId: 'session-1' }, { type: 'engine-stop', sessionId: 'session-1' }, { type: 'tab-close', tab: expect.any(String) }]);
  expect(confirm).not.toHaveBeenCalled();
  confirm.mockRestore();
});

test('after a Turn, the resume cost warning waits for the new facts: the time of the reply before the Turn says nothing about the cache now', async () => {
  const engine = startApp([]);
  const facts = (lastReplyAt: number): void => engine.deliver({ type: 'session-facts', sessionId: 'session-1', launch: { model: 'opus', effort: null, permissionMode: 'default', fastMode: false }, context: { size: 182_000, lastReplyAt, cacheAt: lastReplyAt } });
  const state = (name: 'running' | 'idle'): void => engine.deliver({ type: 'engine', sessionId: 'session-1', engine: { state: name, stopReason: null, waits: [] } });
  const yesterday = Date.now() - 20 * 60 * 60 * 1000;
  facts(yesterday);
  await boxOf();
  expect(screen.queryByTestId('resume-warning')).not.toBeNull();

  state('running');
  state('idle');
  expect(screen.queryByTestId('resume-warning')).toBeNull();
  state('running');
  facts(yesterday);
  state('idle');
  expect(screen.queryByTestId('resume-warning')).toBeNull();
  facts(Date.now());
  expect(screen.queryByTestId('resume-warning')).toBeNull();
  facts(yesterday);
  expect(screen.queryByTestId('resume-warning')).not.toBeNull();
});

test('the Prompt row shows the mode, model, and effort of the Session, its keys and commands change only this Session, the model menu has the cache note for a large context, and an old last reply shows the resume cost warning', async () => {
  const engine = startApp([]);
  engine.deliver({ type: 'session-facts', sessionId: 'session-1', launch: { model: 'opus', effort: null, permissionMode: 'default', fastMode: false }, context: { size: 182_000, lastReplyAt: Date.now() - 2 * 60 * 60 * 1000, cacheAt: Date.now() - 2 * 60 * 60 * 1000 } });
  const box = await boxOf();

  expect(screen.getByTestId('prompt-row').textContent).toBe('manualOpus 5.5xhigh');
  expect(screen.getByTestId('resume-warning').textContent).toBe('Cache ended · the next Prompt reads 182k tokens');
  fireEvent.keyDown(box, { key: 'Tab', code: 'Tab', shiftKey: true });
  fireEvent.keyDown(box, { key: 'I', code: 'KeyI', ctrlKey: true, shiftKey: true });
  const models = screen.getByRole('listbox', { name: 'Models' });
  expect(models.parentElement?.textContent).toContain('A model switch reads the whole context again (182k tokens), with no cache.');
  fireEvent.click(screen.getByRole('checkbox', { name: 'Fast mode' }));
  fireEvent.click(screen.getByRole('option', { name: 'Haiku 5.5' }));
  typeInto(box, '/effort high');
  fireEvent.keyDown(box, { key: 'Escape', code: 'Escape' });
  fireEvent.keyDown(box, { key: 'Enter', code: 'Enter' });
  typeInto(box, '/plan Fix the parser.');
  fireEvent.keyDown(box, { key: 'Escape', code: 'Escape' });
  fireEvent.keyDown(box, { key: 'Enter', code: 'Enter' });

  expect(engine.sent.filter((message) => message.type === 'launch-change').map((message) => (message.type === 'launch-change' ? message.change : null))).toEqual([
    { permissionMode: 'acceptEdits' },
    { fastMode: true },
    { model: 'claude-haiku-5-5' },
    { effort: 'high' },
    { permissionMode: 'plan' },
  ]);
  expect(engine.sent).toContainEqual({ type: 'send-prompt', id: expect.any(String), tab: 't1', draft: { parts: [{ kind: 'text', text: 'Fix the parser.' }], cursor: 0 } });
  expect(engine.sent).toContainEqual({ type: 'session-facts', sessionId: 'session-1' });
});

test('a model that another window picks shows in the Prompt row, and the context of the Session stays', async () => {
  const engine = startApp([]);
  engine.deliver({ type: 'session-facts', sessionId: 'session-1', launch: { model: 'claude-fable-5-2', effort: 'max', permissionMode: 'default', fastMode: false }, context: { size: 182_000, lastReplyAt: Date.now(), cacheAt: Date.now() } });
  await boxOf();
  expect(screen.getByRole('button', { name: /^Model:/ }).textContent).toBe('Fable 5.2');

  engine.deliver({ type: 'session-launch', sessionId: 'session-1', launch: { model: 'claude-opus-5-5', effort: 'max', permissionMode: 'default', fastMode: false } });

  expect(screen.getByRole('button', { name: /^Model:/ }).textContent).toBe('Opus 5.5');
  fireEvent.click(screen.getByRole('button', { name: /^Model:/ }));
  expect(screen.getByRole('listbox', { name: 'Models' }).parentElement?.textContent).toContain('182k tokens');
});

test('the model menu has the newest model of each family, More models opens the others in place, Other… takes any model ID, and the mark follows an alias and a [1m] value', async () => {
  const engine = startApp([]);
  engine.deliver({ type: 'session-facts', sessionId: 'session-1', launch: { model: 'claude-fable-5-1[1m]', effort: 'max', permissionMode: 'default', fastMode: false }, context: null });
  await boxOf();
  const chip = (): HTMLElement => screen.getByRole('button', { name: /^Model:/ });
  const labels = (): string[] => within(screen.getByRole('listbox', { name: 'Models' })).getAllByRole('option').map((option) => option.getAttribute('aria-label') ?? option.textContent ?? '');
  const changes = (): unknown[] => engine.sent.flatMap((message) => (message.type === 'launch-change' ? [message.change] : []));

  expect(chip().textContent).toBe('Fable 5.1');
  fireEvent.click(chip());
  expect(labels()).toEqual(['Fable 5.2', 'Opus 5.5', 'Sonnet 5.5', 'Haiku 5.5', 'More models▾', 'Fable 5.1', 'Opus 5', 'Other…']);
  expect(screen.getByRole('option', { selected: true }).getAttribute('aria-label')).toBe('Fable 5.1');
  fireEvent.click(screen.getByRole('option', { name: /^More models/ }));
  expect(labels()).toEqual(['Fable 5.2', 'Opus 5.5', 'Sonnet 5.5', 'Haiku 5.5', 'More models▸', 'Other…']);
  expect(screen.getByRole('option', { name: 'Opus 5.5' }).textContent).toBe('Opus 5.5Best for everyday, complex tasks');
  fireEvent.click(screen.getByRole('option', { name: 'Fable 5.2' }));
  expect(screen.queryByRole('listbox', { name: 'Models' })).toBeNull();

  engine.deliver({ type: 'session-facts', sessionId: 'session-1', launch: { model: 'opus', effort: 'max', permissionMode: 'default', fastMode: false }, context: null });
  fireEvent.click(chip());
  expect(labels()).toEqual(['Fable 5.2', 'Opus 5.5', 'Sonnet 5.5', 'Haiku 5.5', 'More models▸', 'Other…']);
  expect(screen.getByRole('option', { selected: true }).getAttribute('aria-label')).toBe('Opus 5.5');
  fireEvent.click(screen.getByRole('option', { name: 'Other…' }));
  const field = screen.getByRole('textbox', { name: 'Model ID' });
  expect(document.activeElement).toBe(field);
  fireEvent.keyDown(field, { key: 'Enter', code: 'Enter' });
  fireEvent.change(field, { target: { value: ' claude-opus-4-1 ' } });
  fireEvent.keyDown(field, { key: 'Enter', code: 'Enter' });
  expect(changes()).toEqual([{ model: 'claude-fable-5-2' }, { model: 'claude-opus-4-1' }]);
  expect(engine.sent.some((message) => message.type === 'send-prompt')).toBe(false);
  expect(screen.queryByRole('listbox', { name: 'Models' })).toBeNull();
});

test('Esc with a chip menu open closes the menu and leaves the running Turn alone; the next Esc asks before it stops the Turn, Esc Esc never stops it, and the question closes when the Turn ends', async () => {
  const engine = startApp([]);
  engine.deliver({ type: 'engine', sessionId: 'session-1', engine: { state: 'running', stopReason: null, waits: [] } });
  engine.deliver({ type: 'session-facts', sessionId: 'session-1', launch: { model: 'opus', effort: 'max', permissionMode: 'default', fastMode: false }, context: null });
  const box = await boxOf();
  const stops = (): number => engine.sent.filter((message) => message.type === 'stop').length;

  for (const [chip, list] of [
    [/^Permission mode:/, 'Permission modes'],
    [/^Model:/, 'Models'],
    [/^Effort:/, 'Effort levels'],
  ] as const) {
    fireEvent.click(screen.getByRole('button', { name: chip }));
    expect(screen.getByRole('listbox', { name: list })).toBeDefined();
    fireEvent.keyDown(box, { key: 'Escape', code: 'Escape' });
    expect(screen.queryByRole('listbox', { name: list })).toBeNull();
  }
  fireEvent.click(screen.getByRole('button', { name: /^Model:/ }));
  fireEvent.click(screen.getByRole('option', { name: 'Other…' }));
  fireEvent.keyDown(screen.getByRole('textbox', { name: 'Model ID' }), { key: 'Escape', code: 'Escape' });
  expect(screen.queryByRole('listbox', { name: 'Models' })).toBeNull();
  expect(stops()).toBe(0);
  fireEvent.keyDown(box, { key: 'Escape', code: 'Escape' });
  expect(screen.getByRole('dialog', { name: 'Stop Claude?' })).toBeDefined();
  fireEvent.keyDown(document.activeElement ?? box, { key: 'Escape', code: 'Escape' });
  expect(screen.queryByRole('dialog', { name: 'Stop Claude?' })).toBeNull();
  expect(stops()).toBe(0);
  fireEvent.keyDown(box, { key: 'Escape', code: 'Escape' });
  fireEvent.click(within(screen.getByRole('dialog', { name: 'Stop Claude?' })).getByRole('button', { name: 'Stop' }));
  expect(stops()).toBe(1);
  expect(screen.queryByRole('dialog', { name: 'Stop Claude?' })).toBeNull();
  fireEvent.keyDown(box, { key: 'Escape', code: 'Escape' });
  expect(screen.getByRole('dialog', { name: 'Stop Claude?' })).toBeDefined();
  act(() => engine.deliver({ type: 'engine', sessionId: 'session-1', engine: { state: 'idle', stopReason: null, waits: [] } }));
  expect(screen.queryByRole('dialog', { name: 'Stop Claude?' })).toBeNull();
  expect(stops()).toBe(1);
});

test('a Session shows no chips until its own model and effort come, so it never shows the Engine defaults first', async () => {
  const engine = startApp([]);
  await boxOf();

  expect(screen.queryByRole('button', { name: /^Model:/ })).toBeNull();
  engine.deliver({ type: 'session-facts', sessionId: 'session-1', launch: { model: 'claude-fable-5-2', effort: 'max', permissionMode: 'default', fastMode: false }, context: null });
  expect(screen.getByRole('button', { name: /^Model:/ }).textContent).toBe('Fable 5.2');
  expect(screen.getByRole('button', { name: /^Effort:/ }).textContent).toBe('max');
});

test('a Session that opens while its Turn runs asks for its model and effort at once', async () => {
  const engine = startApp([], [], threeTabs);
  engine.deliver({ type: 'engine', sessionId: 's2', engine: { state: 'running', stopReason: null, waits: [] } });
  await boxOf();
  expect(engine.sent).not.toContainEqual({ type: 'session-facts', sessionId: 's2' });

  engine.deliver({ type: 'tabs', tabs: { ...threeTabs, active: 't2' } });
  await boxOf();
  expect(engine.sent).toContainEqual({ type: 'session-facts', sessionId: 's2' });
});

test('in a split view, the model of the group behind comes before those of the Tabs that do not show, and until then the group shows no model', async () => {
  const split: TabsState = {
    tabs: [{ id: 't1', sessionId: 'session-1', page: null }, { id: 't2', sessionId: 's2', page: null }, { id: 't3', sessionId: 's3', page: null }],
    active: 't1',
    closed: [],
    layout: { kind: 'split', id: 'split', dir: 'row', ratio: 0.5, first: { kind: 'group', id: 'left', tabs: ['t1', 't2'], active: 't1' }, second: { kind: 'group', id: 'right', tabs: ['t3'], active: 't3' } },
  };
  const launch = { effort: 'max', permissionMode: 'default', fastMode: false } as const;
  const engine = startApp([], [], split);
  for (const id of ['session-1', 's2', 's3']) engine.deliver({ type: 'session-added', session: listed(id, id) });
  engine.deliver({ type: 'session-facts', sessionId: 'session-1', launch: { ...launch, model: 'opus' }, context: null });
  await act(async () => {});
  const behind = within(document.querySelector('[data-group="right"]') as HTMLElement);

  expect(behind.queryByRole('button', { name: /^Model:/ })).toBeNull();
  await vi.waitFor(() => expect(engine.sent.flatMap((message) => (message.type === 'session-facts' && message.ahead === true ? [message.sessionId] : []))).toEqual(['s3']));
  engine.deliver({ type: 'session-facts', sessionId: 's3', launch: { ...launch, model: 'claude-fable-5-2' }, context: null });
  expect(behind.getByRole('button', { name: /^Model:/ }).textContent).toBe('Fable 5.2');
});

test('the New Session page in a Tab that still holds a Session has no cache note in the model menu, and its chip names the model', async () => {
  render(<App extensions={[]} />);
  FakeEngineServer.current.snapshot([], 100, { tabs: [{ id: 't1', sessionId: 'session-1', page: { id: 'new-session', state: {} } }], active: 't1', closed: [] });
  FakeEngineServer.current.deliver({ type: 'session-facts', sessionId: 'session-1', launch: { model: 'opus', effort: null, permissionMode: 'default', fastMode: false }, context: { size: 408_000, lastReplyAt: Date.now(), cacheAt: Date.now() } });
  await boxOf();

  fireEvent.click(screen.getByRole('button', { name: /^Model:/ }));
  expect(screen.getByRole('listbox', { name: 'Models' })).toBeDefined();
  expect(screen.queryByRole('note')).toBeNull();
  expect(screen.getByRole('button', { name: /^Model:/ }).textContent).toBe('Opus 5.5');
});

test('the New Session page shows the defaults that the engine server resolves for its Folder, and an option that you changed on the page keeps your value', async () => {
  render(<App extensions={[]} />);
  FakeEngineServer.current.snapshot([], 100, { tabs: [{ id: 't1', sessionId: null, page: { id: 'new-session', state: { folder: 'C:/work/demo' } } }], active: 't1', closed: [] });
  await boxOf();
  expect(FakeEngineServer.current.sent).toContainEqual({ type: 'folder-facts', folder: 'C:/work/demo' });
  expect(await screen.findByText('Reading the model and the mode…')).toBeTruthy();

  FakeEngineServer.current.deliver({ type: 'folder-facts', folder: 'C:/work/demo', git: false, unity: false, worktrees: null, project: 'C:/work/demo', start: noProjectSettings, defaults: { model: 'claude-sonnet-5-5', effort: 'low', permissionMode: 'plan' } });
  expect(screen.getByRole('button', { name: /^Model:/ }).textContent).toBe('Sonnet 5.5');
  expect(screen.getByRole('button', { name: /^Effort:/ }).textContent).toBe('low');
  expect(screen.getByRole('button', { name: /^Permission mode:/ }).textContent).toBe('plan');

  FakeEngineServer.current.deliver({ type: 'tabs', tabs: { tabs: [{ id: 't1', sessionId: null, page: { id: 'new-session', state: { folder: 'C:/work/demo', effort: 'max' } } }], active: 't1', closed: [] } });
  expect(screen.getByRole('button', { name: /^Effort:/ }).textContent).toBe('max');
  expect(screen.getByRole('button', { name: /^Model:/ }).textContent).toBe('Sonnet 5.5');
});

test('the first letter of a Name keeps the focus in the field, when the empty Tab gets its page state', async () => {
  const engine = startApp([], [], { tabs: [{ id: 't1', sessionId: null, page: null }], active: 't1', closed: [] });
  const box = await boxOf();
  await vi.waitFor(() => expect(document.activeElement).toBe(box));
  fireEvent.click(screen.getByRole('button', { name: '+ Name' }));
  const field = screen.getByRole('textbox', { name: 'Name' });
  expect(document.activeElement).toBe(field);
  fireEvent.change(field, { target: { value: 'F' } });
  await vi.waitFor(() => expect(engine.tabs.tabs[0]?.page).toMatchObject({ id: 'new-session', state: { name: 'F' } }));
  await act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
  expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Name' }));
});

test('the Prompt row of a New Session form has the buttons of an open Session, a click or a slash command sets the choice of the form, a change of its Name keeps the choices, and Admin mode stays out of the page state', async () => {
  const engine = startApp([], [], { tabs: [{ id: 't1', sessionId: null, page: { id: 'new-session', state: { folder: 'C:/work/demo', held: { folder: 'C:/work/demo', model: null, effort: null, permissionMode: null } } } }], active: 't1', closed: [] });
  const state = () => engine.tabs.tabs[0]?.page?.state;
  await boxOf();
  expect([...screen.getByTestId('prompt-row').querySelectorAll('button[data-testid]')].map((button) => button.getAttribute('data-testid'))).toEqual(['compact-chip', 'keep-going-toggle', 'admin-toggle', 'keep-warm-toggle']);
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
  fireEvent.click(screen.getByRole('button', { name: 'New' }));

  fireEvent.click(screen.getByRole('button', { name: 'Keep going' }));
  fireEvent.click(screen.getByRole('button', { name: 'Admin mode' }));
  expect(engine.sent).toContainEqual({ type: 'admin-mode', sessionId: null, tab: 't1', on: true });
  engine.deliver({ type: 'admin-mode', sessions: { 'tab:t1': { state: 'asking', since: 1 } } });
  expect(screen.getByRole('button', { name: 'Admin mode' }).textContent).toBe('Windows asks');
  fireEvent.click(screen.getByRole('button', { name: '+ Name' }));
  fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), { target: { value: 'Fix the build' } });
  expect(screen.getByRole('button', { name: 'Keep going' }).getAttribute('title')).toBe('Keep going starts with this Session: the Harness sends a Prompt after 10 idle minutes.');

  const box = await boxOf();
  for (const text of ['/keep-warm 5h 30m', '/remote-control Night run', '/autocompact 400k', '/admin-mode off']) {
    typeInto(box, text);
    press(box, 'Enter');
  }
  expect(state()).toMatchObject({ name: 'Fix the build', keepGoing: true, keepWarm: { hours: 5, minutes: 30 }, remoteControl: { name: 'Night run' }, compactWindow: 400_000 });
  expect(JSON.stringify(state())).not.toMatch(/admin/i);
  expect(engine.sent).toContainEqual({ type: 'admin-mode', sessionId: null, tab: 't1', on: false });
  expect(screen.getByRole('button', { name: 'Keep warm' }).getAttribute('title')).toBe('Keep warm starts with this Session: a ping each 30 minutes for 5 hours.');
  fireEvent.click(screen.getByRole('button', { name: 'Remote Control' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Turn off' }));
  expect(screen.queryByRole('button', { name: 'Remote Control' })).toBeNull();
  expect(engine.sent.filter((message) => ['send-prompt', 'keep-going', 'keep-warm', 'remote-control', 'compact-window'].includes(message.type))).toEqual([]);
});

test('Rename in the Session menu and /rename with no name open the name edit; /rename with a name renames through session-rename and shows its error; Rename is off with the reason of the guard', async () => {
  const engine = startApp([]);
  const box = await boxOf();
  fireEvent.contextMenu(screen.getAllByRole('tab')[0] as HTMLElement, { clientX: 10, clientY: 10 });
  fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: 'Rename' }));
  fireEvent.keyDown(screen.getByRole('textbox', { name: 'Session name' }), { key: 'Escape', code: 'Escape' });
  typeInto(box, '/rename');
  press(box, 'Enter');
  fireEvent.keyDown(screen.getByRole('textbox', { name: 'Session name' }), { key: 'Escape', code: 'Escape' });

  typeInto(box, '/rename Made-up name');
  press(box, 'Enter');
  expect(engine.sent).toContainEqual({ type: 'session-rename', sessionId: 'session-1', name: 'Made-up name' });
  engine.deliver({ type: 'session-rename-result', sessionId: 'session-1', error: 'The name is bad.' });
  expect(await screen.findByText('The name is bad.')).toBeTruthy();

  engine.deliver({ type: 'elsewhere', sessionId: 'session-1', info: { program: 'cli', status: 'idle', waitingFor: null } });
  fireEvent.contextMenu(screen.getAllByRole('tab')[0] as HTMLElement, { clientX: 10, clientY: 10 });
  expect(within(screen.getByRole('menu')).getByRole('menuitem', { name: 'Rename' }).getAttribute('title')).toBe('A CLI has this Session open');
});

test('F2 and a double-click edit the Session name in the label of the active Tab, Enter keeps it and Esc cancels, the next Needs you key opens the longest wait, and /resume opens a Session by name', async () => {
  const engine = startApp([], [], threeTabs);
  await boxOf();

  fireEvent.keyDown(document.body, { key: 'F2', code: 'F2' });
  const field = screen.getByRole('textbox', { name: 'Session name' });
  fireEvent.change(field, { target: { value: 'Parser work' } });
  fireEvent.keyDown(field, { key: 'Enter', code: 'Enter' });
  expect(engine.sent).toContainEqual({ type: 'session-rename', sessionId: 'session-1', name: 'Parser work' });
  expect(screen.getByRole('textbox', { name: 'Session name' }).getAttribute('aria-busy')).toBe('true');
  await act(async () => engine.deliver({ type: 'session-rename-result', sessionId: 'session-1', error: null }));
  expect(screen.queryByRole('textbox', { name: 'Session name' })).toBeNull();

  fireEvent.doubleClick(screen.getAllByRole('tab')[1] as HTMLElement);
  const second = screen.getByRole('textbox', { name: 'Session name' });
  fireEvent.change(second, { target: { value: 'Dropped' } });
  fireEvent.keyDown(second, { key: 'Escape', code: 'Escape' });
  expect(engine.sent.filter((message) => message.type === 'session-rename')).toHaveLength(1);

  engine.deliver({ type: 'session-state', sessionId: 's2', state: { state: 'needs-you', needs: { kind: 'permission', detail: null }, tasks: false, busy: false, turnEnd: null } });
  fireEvent.keyDown(document.body, { key: 'F12', code: 'F12', ctrlKey: true, shiftKey: true });
  expect(engine.sent).toContainEqual({ type: 'tab-activate', tab: 't2' });
});

test('a Quit wait shows a bar with the busy Sessions and what keeps each busy; Quit now and Cancel go to the engine server, and the bar goes when the wait ends', async () => {
  const engine = startApp([]);
  await boxOf();
  engine.deliver({ type: 'session-added', session: { sessionId: 's-busy', file: 's-busy.jsonl', name: 'Made-up busy work', project: null, folder: null, worktree: null, origin: 'harness', device: null, created: null, lastActivity: null, length: 1, link: null } });
  engine.deliver({ type: 'shutdown', state: { kind: 'quit', busy: [{ sessionId: 's-busy', hold: 'turn' }, { sessionId: 's-other-1', hold: 'task' }] } });
  const bar = screen.getByTestId('shutdown-bar');
  expect(bar.textContent).toContain('Quit waits for 2 busy Sessions: Made-up busy work (a Turn), s-other- (a background task). New Prompts stay in the Queue.');
  fireEvent.click(within(bar).getByRole('button', { name: 'Quit now' }));
  fireEvent.click(within(bar).getByRole('button', { name: 'Cancel' }));
  expect(engine.sent.filter((message) => message.type === 'shutdown-now' || message.type === 'shutdown-cancel')).toEqual([{ type: 'shutdown-now' }, { type: 'shutdown-cancel' }]);
  engine.deliver({ type: 'shutdown', state: { kind: 'restart', busy: [{ sessionId: 's-busy', hold: 'turn' }] } });
  expect(within(screen.getByTestId('shutdown-bar')).getByRole('button', { name: 'Restart now' })).toBeTruthy();
  engine.deliver({ type: 'shutdown', state: null });
  expect(screen.queryByTestId('shutdown-bar')).toBeNull();
});

test('a lost link to the engine server closes the Delete confirm and shows the Reconnecting bar, so no wait stays on', async () => {
  const engine = startApp([], [], threeTabs);
  engine.deliver({ type: 'session-added', session: motor });
  const row = within(screen.getByRole('region', { name: 'the-motor' })).getByRole('option');
  fireEvent.contextMenu(row, { clientX: 40, clientY: 50 });
  fireEvent.click(within(await screen.findByRole('menu', { name: 'Session menu' })).getByRole('menuitem', { name: 'Delete' }));
  expect(await screen.findByRole('dialog', { name: 'Delete' })).toBeTruthy();
  engine.drop();
  expect(screen.queryByRole('dialog', { name: 'Delete' })).toBeNull();
  expect(screen.getByTestId('reconnecting')).toBeTruthy();
});

test('a Delete question that is ready stays over a restart of the engine server and still works after it, and it closes only when the link goes while the files move', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout'] });
  try {
    const first = startApp([], [], threeTabs);
    first.deliver({ type: 'session-added', session: motor });
    fireEvent.contextMenu(within(screen.getByRole('region', { name: 'the-motor' })).getByRole('option'), { clientX: 40, clientY: 50 });
    fireEvent.click(within(screen.getByRole('menu', { name: 'Session menu' })).getByRole('menuitem', { name: 'Delete' }));
    const asked = first.sent.find((message) => message.type === 'delete-plan') as Extract<ClientMessage, { type: 'delete-plan' }>;
    first.deliver({ type: 'delete-plan', id: asked.id, plan: { sessions: [{ sessionId: 's2', name: 'Tune the motor', refused: null, warnings: [], files: [{ path: 'C:\\claude\\s2.jsonl', size: 2048 }], size: 2048 }], count: 1, size: 2048 } });
    first.drop();
    expect(screen.getByRole('dialog', { name: 'Delete' })).toBeTruthy();

    act(() => vi.advanceTimersByTime(250));
    const second = FakeEngineServer.current;
    second.snapshot([], 100, threeTabs);
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Delete' })).getByRole('button', { name: 'Delete' }));
    expect(second.sent).toContainEqual({ type: 'delete-run', id: asked.id, sessionIds: ['s2'] });
    second.drop();
    expect(screen.queryByRole('dialog', { name: 'Delete' })).toBeNull();
  } finally {
    vi.useRealTimers();
  }
});

test('the text that you type in the Project settings stays over a restart of the engine server, and a Save in that time goes out after it', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout'] });
  try {
    const project = motor.project?.path ?? '';
    const first = startApp([], [], threeTabs);
    first.deliver({ type: 'session-added', session: motor });
    fireEvent.contextMenu(within(screen.getByRole('region', { name: 'the-motor' })).getByRole('button', { expanded: true }), { clientX: 10, clientY: 10 });
    fireEvent.click(within(screen.getByRole('menu', { name: 'Project menu' })).getByRole('menuitem', { name: 'Project settings…' }));
    first.drop();
    expect(within(screen.getByRole('dialog', { name: 'Project settings' })).getByRole<HTMLButtonElement>('button', { name: 'Save' }).disabled).toBe(true);

    act(() => vi.advanceTimersByTime(250));
    const second = FakeEngineServer.current;
    second.snapshot([], 100, threeTabs);
    expect(second.sent).toContainEqual({ type: 'project-settings-load', project });
    const settings = { startCommand: null, startOnResume: false, defaultModel: null, defaultEffort: null, defaultPermissionMode: null };
    second.deliver({ type: 'project-settings', project, settings });
    fireEvent.change(screen.getByRole('textbox', { name: 'Start command' }), { target: { value: 'start-demo' } });
    second.drop();
    expect(screen.getByRole<HTMLInputElement>('textbox', { name: 'Start command' }).value).toBe('start-demo');
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Project settings' })).getByRole('button', { name: 'Save' }));
    expect(screen.queryByRole('dialog', { name: 'Project settings' })).toBeNull();

    act(() => vi.advanceTimersByTime(250));
    const third = FakeEngineServer.current;
    third.snapshot([], 100, threeTabs);
    expect(third.sent).toContainEqual({ type: 'project-settings-save', project, settings: { ...settings, startCommand: 'start-demo' } });
  } finally {
    vi.useRealTimers();
  }
});

test('Terminal mode of the New Session page shows the command box with the recent commands of its folder and runs a line; a Terminal Tab shows its Terminal with a two-line label and asks before it closes with a program that runs', async () => {
  const page = { id: 'new-session', state: { folder: 'C:/work/motor', mode: 'terminal' } };
  const run = { id: 'terminal', state: { owner: 'run:1', folder: 'C:/work/motor-worktree-01', project: 'C:/work/motor', command: 'worktree-01', shell: 'powershell' } };
  render(<App extensions={[]} />);
  const engine = FakeEngineServer.current;
  engine.snapshot([], 100, { tabs: [{ id: 't1', sessionId: null, page }, { id: 't2', sessionId: null, page: run }], active: 't1', closed: [] }, { terminals: [{ id: 'x1', sessionId: 'run:1', shell: 'powershell', folder: 'C:/work/motor-worktree-01', name: 'Windows PowerShell', code: null, asleep: false, line: 'worktree-01' }], open: [], height: null, fill: false });
  engine.deliver({ type: 'session-added', session: motor });
  await act(async () => {});
  expect(screen.queryByRole('textbox', { name: 'Prompt' })).toBeNull();
  expect(engine.sent).toContainEqual({ type: 'recent-commands', folder: 'C:/work/motor' });
  engine.deliver({ type: 'recent-commands', folder: 'C:/work/motor', commands: ['worktree-01', 'npm test'] });
  fireEvent.click(screen.getByRole('button', { name: 'npm test' }));
  expect(engine.sent).toContainEqual({ type: 'terminal-run', tab: 't1', command: 'npm test' });
  fireEvent.click(screen.getByRole('button', { name: 'Remove worktree-01' }));
  expect(engine.sent).toContainEqual({ type: 'recent-command-remove', folder: 'C:/work/motor', command: 'worktree-01' });

  const terminalTab = screen.getAllByRole('tab')[1] as HTMLElement;
  expect(terminalTab.textContent).toContain('the-motor');
  expect(terminalTab.textContent).toContain('worktree-01');
  expect(within(terminalTab).getByTestId('tab-terminal')).toBeTruthy();
  fireEvent.mouseDown(terminalTab, { button: 0 });
  await act(async () => {});
  expect(screen.getByTestId('terminal').getAttribute('data-terminal')).toBe('x1');

  fireEvent.contextMenu(terminalTab, { clientX: 10, clientY: 10 });
  fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: 'Close' }));
  const asked = engine.sent.find((message) => message.type === 'terminal-busy');
  expect(asked).toMatchObject({ type: 'terminal-busy', owners: ['run:1'] });
  engine.deliver({ type: 'terminal-busy', id: (asked as { id: number }).id, busy: true });
  expect(engine.sent.some((message) => message.type === 'tab-close')).toBe(false);
  fireEvent.click(within(screen.getByRole('dialog', { name: 'Close the Terminal Tab' })).getByRole('button', { name: 'Close the Tab' }));
  expect(engine.sent).toContainEqual({ type: 'tab-close', tab: 't2' });
});

test('a new UI reports no input until the user gives one, so a reload does not count as a look at the Session in view for its Alert sound', () => {
  const engine = startApp([]);
  act(() => (engine as unknown as { onopen?: () => void }).onopen?.());
  const views = () => engine.sent.filter((message) => message.type === 'window-view');
  expect(views().at(-1)).toMatchObject({ input: 0 });
  fireEvent.keyDown(document.body, { key: 'Shift', code: 'ShiftLeft' });
  expect(views().at(-1)?.input).toBeGreaterThan(0);
});

test('typing in a Tab of another PC counts as input of this window, so a Full restart of this PC waits for it too', () => {
  const engine = startApp([]);
  act(() => (engine as unknown as { onopen?: () => void }).onopen?.());
  const input = () => engine.sent.findLast((message) => message.type === 'window-view')?.input;
  expect(input()).toBe(0);
  fireEvent(window, new Event(frameHeld));
  expect(input()).toBe(0);
  fireEvent(window, new Event(frameInput));
  expect(input()).toBeGreaterThan(0);
});

test('a page in the background, or behind the Session list of the phone, looks at no Session, so a Turn that ends there leaves its Session Unread', () => {
  const engine = startApp([]);
  act(() => (engine as unknown as { onopen?: () => void }).onopen?.());
  const looks = () => engine.sent.findLast((message) => message.type === 'window-view')?.focused;
  fireEvent.focus(window);
  expect(looks()).toBe(true);
  const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
  fireEvent(document, new Event('visibilitychange'));
  expect(looks()).toBe(false);
  visibility.mockRestore();
  fireEvent(document, new Event('visibilitychange'));
  expect(looks()).toBe(true);
  act(() => hostBar.set({ tabs: 1, lead: 'none', list: true }));
  expect(looks()).toBe(false);
  act(() => hostBar.set(null));
  expect(looks()).toBe(true);
});

test('a name field that opens in the Sidebar while the last rename of the Session still runs stays open when its answer comes, and a second double-click on the saving Tab label closes with it', async () => {
  const engine = startApp([], [], threeTabs);
  await boxOf();
  engine.deliver({ type: 'session-added', session: motor });
  const label = screen.getAllByRole('tab')[1] as HTMLElement;
  const rename = (name: string): void => {
    fireEvent.doubleClick(label);
    const field = within(label).getByRole('textbox', { name: 'Session name' });
    fireEvent.change(field, { target: { value: name } });
    fireEvent.keyDown(field, { key: 'Enter', code: 'Enter' });
  };
  const answer = () => act(async () => engine.deliver({ type: 'session-rename-result', sessionId: 's2', error: null }));

  rename('Parser work');
  fireEvent.doubleClick(label);
  await answer();
  expect(screen.queryByRole('textbox', { name: 'Session name' })).toBeNull();

  rename('Parser tests');
  const row = within(screen.getByRole('region', { name: 'the-motor' })).getByRole('option');
  fireEvent.contextMenu(row, { clientX: 40, clientY: 50 });
  fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: 'Rename' }));
  await answer();
  const second = within(row).getByRole('textbox', { name: 'Session name' });
  fireEvent.keyDown(second, { key: 'Escape', code: 'Escape' });
  expect(screen.queryByRole('textbox', { name: 'Session name' })).toBeNull();
});

test('Rename in the menu of the active Session (Alt+Enter) opens the name edit in the Tab label while the Sidebar shows no row of the Session', async () => {
  const engine = startApp([]);
  await boxOf();
  press(document.body, 'Enter', { altKey: true });
  fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: 'Rename' }));
  const field = screen.getByRole('textbox', { name: 'Session name' });
  expect(within(screen.getAllByRole('tab')[0] as HTMLElement).queryByRole('textbox', { name: 'Session name' })).toBe(field);
  fireEvent.change(field, { target: { value: 'Parser work' } });
  fireEvent.keyDown(field, { key: 'Enter', code: 'Enter' });
  expect(engine.sent).toContainEqual({ type: 'session-rename', sessionId: 'session-1', name: 'Parser work' });
});

test('Rename in the Session menu of a Session with no Tab and no Sidebar row opens a name dialog that renames it', async () => {
  let api: UiApi | null = null;
  const opener: UiExtensionEntry = { name: 'opener', load: async () => ({ default: defineUi({}, (given) => ((api = given), {})) }) };
  const engine = startApp([opener]);
  await boxOf();
  engine.deliver({ type: 'session-added', session: motor });
  engine.deliver({ type: 'project-views', views: { 'C:/work/motor': { collapsed: true, more: false, fold: true } } });
  await vi.waitFor(() => expect(api).not.toBeNull());
  act(() => (api as unknown as UiApi).openSessionMenu('s2', { x: 10, y: 10 }));
  fireEvent.click(within(await screen.findByRole('menu', { name: 'Session menu' })).getByRole('menuitem', { name: 'Rename' }));
  const dialog = screen.getByRole('dialog', { name: 'Rename Session' });
  const field = within(dialog).getByRole('textbox', { name: 'Session name' });
  expect((field as HTMLInputElement).value).toBe('Fix the motor');
  fireEvent.change(field, { target: { value: 'Parser work' } });
  fireEvent.keyDown(field, { key: 'Enter', code: 'Enter' });
  expect(engine.sent).toContainEqual({ type: 'session-rename', sessionId: 's2', name: 'Parser work' });
  await act(async () => engine.deliver({ type: 'session-rename-result', sessionId: 's2', error: null }));
  expect(screen.queryByRole('dialog', { name: 'Rename Session' })).toBeNull();
});

test('the Move to Project dialog closes when its Session is deleted, and it does not come back when a Session with that ID shows again', async () => {
  const engine = startApp([], [], threeTabs);
  engine.deliver({ type: 'session-added', session: motor });
  fireEvent.contextMenu(within(screen.getByRole('region', { name: 'the-motor' })).getByRole('option'), { clientX: 40, clientY: 50 });
  fireEvent.click(within(await screen.findByRole('menu', { name: 'Session menu' })).getByRole('menuitem', { name: 'Move to Project…' }));
  expect(screen.getByRole('dialog', { name: 'Move to Project' })).toBeTruthy();
  engine.deliver({ type: 'session-removed', sessionId: 's2' });
  expect(screen.queryByRole('dialog', { name: 'Move to Project' })).toBeNull();
  engine.deliver({ type: 'session-added', session: motor });
  expect(screen.queryByRole('dialog', { name: 'Move to Project' })).toBeNull();
});

test('two fast clicks on the lock button of a Tab lock it and unlock it, also before the engine server answers', () => {
  const engine = startApp([], [], threeTabs);
  const tab = screen.getAllByRole('tab')[1] as HTMLElement;
  fireEvent.click(within(tab).getByTestId('tab-lock-button'));
  fireEvent.click(within(tab).getByTestId('tab-lock-button'));
  expect(engine.sent.filter((message) => message.type === 'tab-lock')).toEqual([
    { type: 'tab-lock', tab: 't2', locked: true },
    { type: 'tab-lock', tab: 't2', locked: false },
  ]);
});

test('two Tab groups that each show a Terminal Tab with no Terminal, as after a restart, each start the Terminal of their own Tab', async () => {
  const runOf = (owner: string, folder: string) => ({ id: 'terminal', state: { owner, folder, project: folder, command: '', shell: 'powershell' } });
  const tabs: TabsState = {
    tabs: [
      { id: 't1', sessionId: null, page: runOf('run:1', 'C:/work/demo') },
      { id: 't2', sessionId: null, page: runOf('run:2', 'C:/work/demo-game') },
    ],
    active: 't1',
    closed: [],
    layout: { kind: 'split', id: 'split', dir: 'row', ratio: 0.5, first: { kind: 'group', id: 'left', tabs: ['t1'], active: 't1' }, second: { kind: 'group', id: 'right', tabs: ['t2'], active: 't2' } },
  };
  const engine = startApp([], [], tabs);
  await act(async () => {});
  const opened = engine.sent.filter((message) => message.type === 'terminal-tab').map((message) => (message as { tab: string }).tab);
  expect([...new Set(opened)].sort()).toEqual(['t1', 't2']);
});

test('Ctrl+` in the Session of one Tab group focuses its own terminal pane and does not move the focus to the Terminal Tab of another group', async () => {
  const tabs: TabsState = {
    tabs: [
      { id: 't1', sessionId: 'session-1', page: null },
      { id: 't2', sessionId: null, page: { id: 'terminal', state: { owner: 'run:2', folder: 'C:/work/demo', project: 'C:/work/demo', command: '', shell: 'powershell' } } },
    ],
    active: 't1',
    closed: [],
    layout: { kind: 'split', id: 'split', dir: 'row', ratio: 0.5, first: { kind: 'group', id: 'left', tabs: ['t1'], active: 't1' }, second: { kind: 'group', id: 'right', tabs: ['t2'], active: 't2' } },
  };
  const terminal = (id: string, sessionId: string) => ({ id, sessionId, shell: 'powershell' as const, folder: 'C:/work/demo', name: 'Windows PowerShell', code: null, asleep: false });
  render(<App extensions={[]} />);
  const engine = FakeEngineServer.current;
  engine.snapshot([], 100, tabs, { terminals: [terminal('x1', 'session-1'), terminal('x2', 'run:2')], open: [], height: null, fill: false });
  await act(async () => {});
  const focusOf = (id: string): string | undefined => screen.getAllByTestId('terminal').find((element) => element.dataset.terminal === id)?.dataset.focus;
  const before = focusOf('x2');

  fireEvent.keyDown(screen.getByRole('textbox', { name: 'Prompt' }), { key: '`', code: 'Backquote', ctrlKey: true });
  engine.deliver({ type: 'terminals', terminals: { terminals: [terminal('x1', 'session-1'), terminal('x2', 'run:2')], open: ['session-1'], height: null, fill: false } });
  await act(async () => {});

  expect(focusOf('x1')).toBeDefined();
  expect(focusOf('x2')).toBe(before);
});

const laptop = '0b000000-0000-4000-8000-0000000000aa';

const peerMotor: PeerSession = { sessionId: 'p2', name: 'Tune the motor', project: { path: 'D:\\code\\motor', name: 'far-motor' }, folder: 'D:\\code\\motor', created: 1, lastActivity: 5, origin: 'cli', length: 2, marks: {}, file: 'D:\\claude\\p2.jsonl' };

function deliverLaptop(engine: FakeEngineServer, sessions: PeerSession[], online = true, gives: { admin?: boolean; terminals?: boolean } = { admin: true }): void {
  const summary = { deviceId: laptop, name: 'travel-laptop', icon: 'laptop', color: '#5b8def', kind: 'pc' as const };
  const device = { ...summary, origin: 'http://127.0.0.1:1', state: 'trusted' as const, online, lastSeen: null, version: null, addedAt: 1, addedBy: null, shares: sharesFor('pc', {}, null), custom: {}, sessions: sessions.length, trustsThis: true, ...gives };
  engine.deliver({ type: 'devices', self: { deviceId: 'desk', name: 'desk-pc', icon: 'tower', color: '#5b8def', kind: 'pc', origin: null }, devices: [device], link: { enabled: true, state: 'on', error: null, origin: null }, offer: null, tailnet: { installed: true, running: true, https: true, self: null, peers: [], problem: null } });
  engine.deliver({ type: 'peer-sessions', device: laptop, online, sessions, states: {} });
}

test('the menu of a Session of another PC has the entries of a local Session in the same order, sends its commands to that PC, and keeps only the Copy entries while the PC is off', async () => {
  const command = (name: string, title: string, submenu?: string) => ({ name, title, sessionMenu: true, ...(submenu === undefined ? {} : { submenu }), run: () => {} });
  const menus: UiExtensionEntry[] = [
    { name: 'git', load: async () => ({ default: defineUi({}, () => ({ commands: [command('open-session', 'Open in Git')] })) }) },
    { name: 'fork-tree', load: async () => ({ default: defineUi({}, () => ({ commands: [command('show-in-fork-tree', 'Show in Fork tree')] })) }) },
    { name: 'export-import', load: async () => ({ default: defineUi({}, () => ({ commands: [command('export-markdown', 'Export as Markdown', 'Export')] })) }) },
  ];
  const engine = startApp(menus, [], threeTabs);
  engine.deliver({ type: 'session-added', session: motor });
  deliverLaptop(engine, [peerMotor]);
  await vi.waitFor(() => expect(engine.sent.length).toBeGreaterThan(0));
  await act(async () => {});
  const openMenu = async (project: string): Promise<HTMLElement> => {
    fireEvent.contextMenu(within(screen.getByRole('region', { name: project })).getByRole('option'), { clientX: 40, clientY: 50 });
    return screen.findByRole('menu', { name: 'Session menu' });
  };
  const entries = (menu: HTMLElement): Array<{ id: string; off: string | null }> => {
    const read = (list: Element): Array<{ id: string; off: string | null }> =>
      [...list.querySelectorAll<HTMLElement>('[data-item]')].filter((item) => item.closest('[role="menu"]') === list).flatMap((item) => {
        const own = { id: item.dataset['item'] ?? '', off: item.getAttribute('aria-disabled') === 'true' ? item.title : null };
        if (item.getAttribute('aria-haspopup') !== 'menu' || own.off !== null) return [own];
        fireEvent.click(item);
        return [own, ...read(within(menu).getByRole('menu', { name: item.textContent?.replace('▸', '') ?? '' }))];
      });
    return read(menu);
  };
  const local = entries(await openMenu('the-motor')).map((item) => item.id);
  fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape', code: 'Escape' });
  fireEvent.mouseDown(document.body);
  const far = entries(await openMenu('far-motor'));
  expect(local).toContain('fork-tree.show-in-fork-tree');
  expect(far.map((item) => item.id)).toEqual(local.flatMap((id) => (id === 'copy-menu' ? ['new-session-on', 'open-device', id] : [id])));
  expect(far.filter((item) => item.off !== null)).toEqual(['show-in-explorer', 'open-in-app'].map((id) => ({ id, off: 'Only on travel-laptop itself' })));

  fireEvent.click(within(screen.getByRole('menu', { name: 'Session menu' })).getByRole('menuitemcheckbox', { name: 'Pin' }));
  expect(engine.sent).toContainEqual({ type: 'peer-send', device: laptop, message: { type: 'set-mark', target: { session: 'p2' }, mark: 'pinned', on: true } });
  expect(within(screen.getByRole('region', { name: 'Pinned' })).getByText('Tune the motor')).toBeTruthy();
  engine.deliver({ type: 'settings', settings: { ...pageSettings(defaultSettings), showArchived: true } });
  deliverLaptop(engine, [{ ...peerMotor, marks: { archived: true } }], false);
  expect(within(screen.getByRole('region', { name: 'Archived' })).getByText('Tune the motor')).toBeTruthy();
  const off = entries(await openMenu('Archived'));
  expect(off.filter((item) => item.off === null).map((item) => item.id)).toEqual(['copy-menu', 'copy-id', 'copy-resume', 'copy-path']);
  expect(off.find((item) => item.id === 'rename')?.off).toBe('travel-laptop is offline');
});

test('Admin mode for another PC: the shield of a form that runs there and the menu of its Session send it there and say on which screen to approve, and a PC that does not share Terminal has neither', async () => {
  const away = { device: laptop, folder: peerMotor.project.path, worktreeFolder: null, extraFolders: [] };
  const engine = startApp([], [], { tabs: [{ id: 't1', sessionId: null, page: { id: 'new-session', state: { away } } }], active: 't1', closed: [] });
  deliverLaptop(engine, [peerMotor]);
  const inMenu = async (): Promise<HTMLElement> => {
    fireEvent.contextMenu(within(screen.getByRole('region', { name: 'far-motor' })).getByRole('option'), { clientX: 40, clientY: 50 });
    fireEvent.click(within(await screen.findByRole('menu', { name: 'Session menu' })).getByText('Modes'));
    return screen.findByRole('menuitemcheckbox', { name: 'Admin mode' });
  };
  const shield = await screen.findByRole('button', { name: 'Admin mode' });
  expect(shield.title).toContain('Windows asks one time on the screen of travel-laptop');
  fireEvent.click(shield);
  expect(engine.sent).toContainEqual({ type: 'admin-mode', sessionId: null, tab: 't1', on: true });
  engine.deliver({ type: 'admin-mode', sessions: { 'tab:t1': { state: 'planned', since: 1 } } });
  expect(screen.getByTestId('admin-line').textContent).toContain('you approve it on the screen of travel-laptop');
  expect(shield.getAttribute('aria-pressed')).toBe('true');
  deliverLaptop(engine, [{ ...peerMotor, admin: { state: 'on', since: 3, by: 'desk-pc' } }]);
  expect(screen.queryByTestId('admin-line')).toBeNull();
  expect((await inMenu()).getAttribute('aria-checked')).toBe('true');
  fireEvent.mouseDown(document.body);
  deliverLaptop(engine, [peerMotor]);
  fireEvent.click(await inMenu());
  expect(engine.sent).toContainEqual({ type: 'peer-send', device: laptop, message: { type: 'admin-mode', sessionId: 'p2', on: true } });
  const asks = /Windows asks for administrator rights. Approve it on the screen of travel-laptop/;
  expect(screen.queryByText(asks)).toBeNull();
  deliverLaptop(engine, [{ ...peerMotor, admin: { state: 'asking', since: 4, by: 'desk-pc' } }]);
  expect(await screen.findByText(asks)).toBeTruthy();
  engine.deliver({ type: 'admin-mode', sessions: {} });
  deliverLaptop(engine, [peerMotor], true, { terminals: false });
  expect(screen.queryByRole('button', { name: 'Admin mode' })).toBeNull();
  expect((await inMenu()).title).toBe('travel-laptop does not share Terminal with this PC');
  fireEvent.mouseDown(document.body);
  deliverLaptop(engine, [peerMotor], true, {});
  expect((await inMenu()).title).toBe('travel-laptop runs an older Harness. Update it there.');
});

test('the form for another PC that was off asks for the folder again when that PC is back', () => {
  const away = { device: laptop, folder: peerMotor.project.path, worktreeFolder: null, extraFolders: [] };
  const engine = startApp([], [], { tabs: [{ id: 't1', sessionId: null, page: { id: 'new-session', state: { away } } }], active: 't1', closed: [] });
  const asks = (): number => engine.sent.filter((message) => message.type === 'peer-send' && (message.message as ClientMessage).type === 'folder-facts').length;
  deliverLaptop(engine, [peerMotor], false);
  const before = asks();
  deliverLaptop(engine, [peerMotor]);
  expect(asks()).toBe(before + 1);
});

test('the Tab of a new Session on another PC keeps the name of its form until that PC names the Session, and the Tab of a Fork there has its name at once', async () => {
  const away = { device: laptop, folder: peerMotor.project?.path, worktreeFolder: null, extraFolders: [] };
  const engine = startApp([], [], { tabs: [{ id: 't1', sessionId: null, page: { id: 'new-session', state: { away } } }], active: 't1', closed: [] });
  deliverLaptop(engine, [peerMotor]);
  const words = (): string | null => screen.getByRole('tab').textContent;
  const shows = (state: Record<string, unknown>): void => engine.deliver({ type: 'tabs', tabs: { tabs: [{ id: 't1', sessionId: null, page: { id: 'remote', state: { device: laptop, view: 'session', ...state } } }], active: 't1', closed: [] } });
  const form = words();
  expect(form).toContain('New Session');
  shows({ sessionId: 'p3' });
  expect(words()).toBe(form);
  shows({ sessionId: 'p3', title: 'Session' });
  expect(words()).toBe(form);
  deliverLaptop(engine, [peerMotor, { ...peerMotor, sessionId: 'p3', name: 'Fix the build of the demo' }]);
  expect(words()).toBe('far-motorFix the build of the demo');

  fireEvent.contextMenu(within(screen.getByRole('region', { name: 'far-motor' })).getByRole('option', { name: /Tune the motor/ }), { clientX: 40, clientY: 50 });
  fireEvent.click(within(await screen.findByRole('menu', { name: 'Session menu' })).getByText('Fork'));
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Fork in the same folder' }));
  const asked = engine.sent.find((message) => message.type === 'peer-send' && (message.message as ClientMessage).type === 'fork') as { message: { id: number } };
  engine.deliver({ type: 'peer-message', device: laptop, message: { type: 'fork-result', id: asked.message.id, sessionId: 'p4', error: null } });
  expect(engine.sent).toContainEqual({ type: 'open-remote', device: laptop, view: 'session', session: 'p4', newTab: false });
  shows({ sessionId: 'p4' });
  expect(words()).toBe('far-motorTune the motor (fork)');
});

test('the Session page button is the current one while the active Tab shows a Session of another PC', async () => {
  const engine = startApp([], [], { tabs: [{ id: 't1', sessionId: null, page: { id: 'remote', state: { device: laptop, view: 'session', sessionId: 'p2' } } }], active: 't1', closed: [] });
  deliverLaptop(engine, [peerMotor]);
  expect(within(screen.getByTestId('page-buttons')).getByRole('button', { name: 'Session' }).getAttribute('aria-current')).toBe('page');
});

test('Delete of a Session of another PC shows the plan of that PC and names its Recycle Bin, and a link to it opens its remote Tab', async () => {
  const engine = startApp([], [], threeTabs);
  deliverLaptop(engine, [peerMotor]);
  const row = within(screen.getByRole('region', { name: 'far-motor' })).getByRole('option');
  fireEvent.click(row);
  expect(engine.sent).toContainEqual({ type: 'open-remote', device: laptop, view: 'session', session: 'p2', newTab: false });
  engine.sent.length = 0;
  engine.deliver({ type: 'peer-states', device: laptop, online: true, states: { p2: { state: 'needs-you', needs: { kind: 'question', detail: null }, tasks: false, busy: true, turnEnd: null, waits: true } }, activity: {} });
  fireEvent.keyDown(document.body, { key: 'F12', code: 'F12', ctrlKey: true, shiftKey: true });
  expect(engine.sent).toContainEqual({ type: 'open-remote', device: laptop, view: 'session', session: 'p2', newTab: false });
  engine.deliver({ type: 'peer-states', device: laptop, online: true, states: { p2: { state: 'idle', needs: null, tasks: false, busy: false, turnEnd: null } }, activity: {} });
  fireEvent.contextMenu(row, { clientX: 40, clientY: 50 });
  fireEvent.click(within(await screen.findByRole('menu', { name: 'Session menu' })).getByRole('menuitem', { name: 'Delete' }));
  const asked = engine.sent.find((message) => message.type === 'peer-send' && (message.message as ClientMessage).type === 'delete-plan') as { message: { id: number } };
  engine.deliver({ type: 'peer-message', device: laptop, message: { type: 'delete-plan', id: asked.message.id, plan: { sessions: [{ sessionId: 'p2', name: 'Tune the motor', refused: null, warnings: [], files: [{ path: 'D:\\claude\\p2.jsonl', size: 2048 }], size: 2048 }], count: 1, size: 2048 } } });
  const dialog = await screen.findByRole('dialog', { name: 'Delete' });
  expect(within(dialog).getByRole('heading').textContent).toBe('Delete “Tune the motor” on travel-laptop?');
  expect(dialog.textContent).toContain('(2.0 KB) goes to the Recycle Bin of travel-laptop. You can restore it from there.');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
  expect(engine.sent).toContainEqual({ type: 'peer-send', device: laptop, message: { type: 'delete-run', id: asked.message.id, sessionIds: ['p2'] } });
  engine.deliver({ type: 'peer-message', device: laptop, message: { type: 'delete-result', id: asked.message.id, result: { moved: ['p2'], kept: [], size: 2048 } } });
  expect(screen.queryByRole('dialog', { name: 'Delete' })).toBeNull();
  expect(screen.queryByText('Tune the motor')).toBeNull();
  expect(await screen.findByText('Moved 1 Session (2.0 KB) to the Recycle Bin of travel-laptop.')).toBeTruthy();
});
