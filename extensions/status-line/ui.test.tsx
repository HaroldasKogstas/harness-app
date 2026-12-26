import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { pickedPcs, stamp, type FitPcsProps, type ModuleProps, type Pc, type PcBase, type UiApi } from '@harness/extension-api';
import type { shared } from './shared.ts';
import definition from './ui.tsx';

afterEach(cleanup);

const gib = 1024 ** 3;

const pc = (deviceId: string, here = false): Pc => ({ deviceId, name: deviceId, online: true, here, color: '#5b8def' });

function setup(data: Record<string, unknown>, commandFound: boolean | ((name: string) => boolean) = true, guard: { on: true } | { on: false; reason: string } = { on: true }, pcs: readonly Pc[] = [pc('desk', true)], settings: Record<string, unknown> = {}) {
  const runCommand = vi.fn(async (name: string, _input?: unknown) => (typeof commandFound === 'function' ? commandFound(name) : commandFound));
  const openSession = vi.fn();
  const openPathMenu = vi.fn();
  const renameSession = vi.fn(async (_sessionId: string, name: string) => (name === 'Bad' ? 'The name is bad.' : null));
  const api = {
    Wait: ({ text }: { text: string }) => <span role="status">{text}</span>,
    FitRow: ({ label, forms }: { label: React.ReactNode; forms: readonly string[] }) => (
      <span>
        {label}
        <span>{forms[0]?.trim()}</span>
      </span>
    ),
    FitText: ({ forms }: { forms: readonly string[] }) => <span>{forms[0]?.trim()}</span>,
    name: 'status-line',
    useData: (name: string, sessionId?: string | null) => (sessionId === null ? undefined : data[name]),
    call: vi.fn(),
    runCommand,
    openPage: vi.fn(),
    openSession,
    openSessionMenu: vi.fn(),
    openPathMenu,
    renameSession,
    useGuard: () => () => guard,
    useSetting: (name: string) => settings[name],
    usePcPick: (value: readonly string[] | undefined, base?: PcBase) => pickedPcs(pcs, value, base === undefined ? {} : { base }),
    usePeerData: (name: string, peers: readonly Pc[]) => peers.map((peer) => ({ device: peer.deviceId, name: peer.name, ...(data[`${peer.deviceId} ${name}`] === undefined ? { state: 'missing', off: true, text: `${peer.name} is offline` } : { state: 'ok', value: data[`${peer.deviceId} ${name}`], late: false }) })),
    FitPcs: ({ items }: FitPcsProps) => <span>{items.map((item) => `${item.pc.name} ${item.forms[0]?.trim()}`).join(', ')}</span>,
    useSearchBox: () => () => {},
  } as unknown as UiApi<typeof shared>;
  const half = definition.setup(api);
  const show = (id: string, sessionId: string | null = 's1', options?: Record<string, string>) => {
    const Module = half.modules?.find((module) => module.id === id)?.component as (props: ModuleProps) => React.JSX.Element;
    render(<Module sessionId={sessionId} {...(options === undefined ? {} : { options })} />);
  };
  return { half, show, runCommand, openSession, renameSession, openPathMenu };
}

test('the Usage part has one line while no Limit has a reading, and a row for each view from the first reading on', () => {
  const part = (data: Record<string, unknown>): string => {
    const Part = setup(data).half.railParts?.[0]?.component as (props: { sessionId: string | null }) => React.JSX.Element;
    const { container, unmount } = render(<Part sessionId={null} />);
    const text = container.textContent ?? '';
    unmount();
    return text;
  };
  expect(part({ limits: [] })).toBe('No Limits yet. Claude Code gives them after you sign in.');
  expect(part({ limits: [], usageRun: { failedAt: Date.now() } })).toMatch(/^No Limits yet\. The last try failed at .+, and the Harness tries again\.$/);
  expect(part({ limits: [{ limit: 'seven_day', percent: 12, asOf: Date.now(), resetsAt: null, forecast: null }] })).toMatch(/Weekly.*12%/);
  expect(part({ limits: [{ limit: 'seven_day', percent: 12, asOf: Date.now(), resetsAt: null, forecast: null }] })).toContain('5-hourNot known yet');
});

test('the Extension gives its Modules in the status line, each one cell by default', () => {
  const { half } = setup({});

  expect(half.modules?.map((module) => [module.id, module.place, module.slots ?? 1])).toEqual([
    ['session', 'status-line', 1],
    ['git', 'status-line', 1],
    ['memory', 'status-line', 1],
    ['cost', 'status-line', 1],
    ['session-clock', 'status-line', 1],
    ['5-hour', 'status-line', 1],
    ['weekly', 'status-line', 1],
    ['fable', 'status-line', 1],
    ['tokens', 'status-line', 1],
    ['words', 'status-line', 1],
    ['characters', 'status-line', 1],
    ['model', 'status-line', 1],
    ['context', 'status-line', 1],
  ]);
});

const minute = 60_000;
const hour = 60 * minute;
const now = Date.parse('2026-11-01T10:00:00Z');
const totals = { input: 1200, output: 976_400, cached: 257_100_000, total: 258_077_600, cost: 36.214, noPrice: [], workMs: 8 * hour + 20 * minute, running: false, at: now, words: { you: { words: 1200, chars: 6400 }, claude: { words: 34000, chars: 190000 } } };
const reading = (limit: string, name: string, percent: number, resetsAt: number | null, forecast: { percentAtReset: number; reachesAt: number | null } | null = null) => ({
  limit,
  name,
  percent,
  resetsAt,
  asOf: now - 4 * minute,
  source: 'usage-run' as const,
  forecast,
});
const limits = [reading('five_hour', '5-hour limit', 29.6, now + 2 * hour + 56 * minute + 30_000, { percentAtReset: 140, reachesAt: now + hour }), reading('seven_day', 'Weekly limit', 55.4, now + 2 * 24 * hour + 6 * hour + 26 * minute + 10_000)];

function inTime(run: () => void): void {
  vi.useFakeTimers({ now, toFake: ['Date', 'setInterval', 'clearInterval'] });
  try {
    run();
  } finally {
    vi.useRealTimers();
  }
}

test('Cost shows the Cost of the Session at API prices, and Tokens shows the total with in, out, and cached in the label', () => {
  const { show } = setup({ totals });
  show('cost');
  show('tokens');

  expect(screen.getByText('$36.21').closest('[data-hover]')?.getAttribute('data-hover')).toContain('at API prices');
  expect(screen.getByText('258.1M total')).toBeTruthy();
  expect(screen.getByText('Tokens · in 1.2k · out 976.4k · cached 257.1M')).toBeTruthy();
});

test("Words shows mine, Claude's, and the total words of the Session by default, and its hover gives You, Claude, and Total in words and characters", () => {
  const { show } = setup({ totals });
  show('words');
  show('characters');
  expect(screen.getByText('Words · Me/Claude/All')).toBeTruthy();
  expect(screen.getByText('Chars · Me/Claude/All')).toBeTruthy();
  const value = screen.getByText('1.2k · 34.0k · 35.2k');
  expect(value.closest('[data-hover]')?.getAttribute('data-hover')).toBe('Words · Me/Claude/All\nYou: 1,200 words, 6,400 characters\nClaude: 34,000 words, 190,000 characters\nTotal: 35,200 words, 196,400 characters');
});

test("Words and Characters declare the Count toggles, Mine, Claude's, and Total, and show each count that is on, with its name in the label when only one is on", () => {
  const { half, show } = setup({ totals });
  expect(['words', 'characters'].map((id) => half.modules?.find((module) => module.id === id)?.options)).toEqual(
    Array.from({ length: 2 }, () => [{ id: 'count', title: 'Count', multi: true, default: 'mine,all', values: [{ id: 'mine', title: 'Mine' }, { id: 'claude', title: "Claude's" }, { id: 'all', title: 'Total' }] }]),
  );
  show('characters', 's1', { count: 'all' });
  show('words', 's1', { count: 'mine' });
  show('characters', 's1', { count: 'claude' });
  show('words', 's1', { count: 'claude,all' });

  expect(screen.getByText('196.4k characters')).toBeTruthy();
  expect(screen.getByText('Words · Claude/All')).toBeTruthy();
  expect(screen.getByText('34.0k · 35.2k')).toBeTruthy();
  expect(screen.getByText('Words · Mine')).toBeTruthy();
  expect(screen.getByText('1.2k words')).toBeTruthy();
  expect(screen.getByText("Characters · Claude's")).toBeTruthy();
  expect(screen.getByText('190.0k characters')).toBeTruthy();
});

test('a Session with no reply shows zero, and a Tab that holds no Session shows dashes in Cost, Tokens, and Session clock', () => {
  const { show } = setup({ totals: { ...totals, input: 0, output: 0, cached: 0, total: 0, cost: 0, workMs: 0 } });
  show('cost');
  show('tokens');
  show('session-clock');
  expect(screen.getByText('$0.00')).toBeTruthy();
  expect(screen.getByText('0 total')).toBeTruthy();
  expect(screen.getByText('0s')).toBeTruthy();
  cleanup();

  const empty = setup({ totals });
  empty.show('cost', null);
  empty.show('tokens', null);
  empty.show('session-clock', null);
  expect(screen.getAllByText('—')).toHaveLength(3);
});

test('the Session clock shows the work time, and it counts up while a turn runs', async () => {
  inTime(() => {
    setup({ totals: { ...totals, workMs: 59 * minute, running: true, at: now - 30_000 } }).show('session-clock');
    expect(screen.getByText('59m')).toBeTruthy();
    vi.advanceTimersByTime(31_000);
  });
  await waitFor(() => expect(screen.getByText('1h')).toBeTruthy());
});

test('5-hour and Weekly show a meter and the whole percent of the newest reading, with the time to the reset in the label and the reading in the hover', () => {
  inTime(() => {
    const { show } = setup({ limits });
    show('5-hour');
    show('weekly');
  });

  expect(screen.getByText('30%')).toBeTruthy();
  expect(screen.getByText('5-hour · resets in 2h 56m')).toBeTruthy();
  expect(screen.getByText('55%')).toBeTruthy();
  expect(screen.getByText('Weekly · resets in 2d 6h')).toBeTruthy();
  expect(screen.queryByText(/Session/)).toBeNull();
  const meters = screen.getAllByRole('meter');
  expect(meters.map((meter) => meter.getAttribute('aria-valuenow'))).toEqual(['29.6', '55.4']);
  const hover = screen.getByText('30%').closest('[data-hover]')?.getAttribute('data-hover') ?? '';
  expect(hover).toContain(`As of ${stamp(now - 4 * minute, now)}`);
  expect(hover).toContain(`Resets ${stamp(limits[0]?.resetsAt ?? 0, now)}`);
  expect(hover).toContain(`Reaches the limit at ${stamp(now + hour, now)}`);
});

test('5-hour and Weekly show in a Tab that holds no Session, show a dash with no reading, and a click opens the Stats page through the command of stats', async () => {
  const { show, runCommand } = setup({ limits: [limits[0]] });
  show('5-hour', null);
  show('weekly', null);

  expect(screen.getByText('30%')).toBeTruthy();
  expect(screen.getByText('—')).toBeTruthy();
  expect(screen.getByText('Weekly')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: /5-hour/ }));
  await waitFor(() => expect(runCommand).toHaveBeenCalledWith('stats.open'));
});

test('with no reading, the hover of 5-hour and Weekly tells that no reading came yet, or the time of the last failed try of the /usage run', () => {
  const failedAt = Date.parse('2026-11-01T09:55:00Z');
  setup({ limits: [] }).show('5-hour', null);
  setup({ limits: [], usageRun: { failedAt } }).show('weekly', null);

  expect(screen.getByText('5-hour').closest('[data-hover]')?.getAttribute('data-hover')).toBe('5-hour\nNo reading yet');
  expect(screen.getByText('Weekly').closest('[data-hover]')?.getAttribute('data-hover')).toBe(`Weekly\nThe last try failed at ${stamp(failedAt)}`);
});

test('the Session Module shows the name, the rename pen, and the label with the folder, the hover shows the full name and path, and a long name stays on one line', () => {
  const long = Array.from({ length: 8 }, () => 'A very long Session name').join(' ');
  setup({ session: { name: long, folder: 'C:\\work\\demo' } }).show('session');

  expect(document.querySelector('.type-status-label')?.textContent).toBe('Session · C:\\work\\demo');
  expect(screen.getByText('C:\\work\\demo').parentElement?.className).toContain('normal-case');
  const name = screen.getByText(long);
  expect(name.className).toContain('truncate');
  expect(name.closest('[data-hover]')?.getAttribute('data-hover')).toBe(`${long}\nC:\\work\\demo`);
  expect(screen.getByRole('button', { name: 'Rename' })).toBeTruthy();
});

test('a click on the folder of the Session Module opens the Path menu of the folder for the Session, at the click', () => {
  const { show, openPathMenu } = setup({ session: { name: 'Demo', folder: 'C:\work\demo' } });
  show('session');

  fireEvent.click(screen.getByRole('button', { name: 'Path menu of the Session folder' }), { clientX: 40, clientY: 900 });

  expect(openPathMenu).toHaveBeenCalledWith('C:\work\demo', { sessionId: 's1', at: { x: 40, y: 900 } });
});

test('the Session Modules show a dash in a Tab that holds no Session, and for a Session with no data', () => {
  const { show } = setup({ session: null, git: null });
  show('session', null);
  show('git', null);
  show('git');

  expect(screen.getAllByText('—')).toHaveLength(3);
  expect(screen.getByText('Session')).toBeTruthy();
});

test('the Git Module shows the branch or the short commit with the line counts, and the label shows main or the worktree name', () => {
  const first = setup({ git: { branch: 'feature/start-screen', commit: null, worktree: null, added: 146, removed: 18 } });
  first.show('git');
  expect(screen.getByRole('button', { name: 'Git feature/start-screen +146 −18' })).toBeTruthy();
  expect(screen.getByText('+146 −18')).toBeTruthy();
  expect(screen.getByText('Git · worktree main')).toBeTruthy();
  cleanup();

  setup({ git: { branch: null, commit: 'abc1234', worktree: 'wt-feature', added: 0, removed: 0 } }).show('git');
  expect(screen.getByRole('button', { name: 'Git abc1234 +0 −0' })).toBeTruthy();
  expect(screen.getByText('Git · worktree wt-feature')).toBeTruthy();
});

test('a click on the Git Module opens the Git page in the Local Changes view; with the git Extension off, it runs the Uncommitted command of diff-review and shows the Session view; with neither, it does nothing', async () => {
  const git = { branch: 'main', commit: null, worktree: null, added: 1, removed: 0 };
  const page = setup({ git });
  page.show('git');
  fireEvent.click(screen.getByRole('button', { name: /Git/ }));
  await waitFor(() => expect(page.runCommand).toHaveBeenCalledWith('git.local-changes', { sessionId: 's1' }));
  expect(page.runCommand).toHaveBeenCalledTimes(1);
  expect(page.openSession).not.toHaveBeenCalled();
  cleanup();

  const found = setup({ git }, (name) => name !== 'git.local-changes');
  found.show('git');
  fireEvent.click(screen.getByRole('button', { name: /Git/ }));
  await waitFor(() => expect(found.openSession).toHaveBeenCalledWith('s1'));
  expect(found.runCommand).toHaveBeenCalledWith('diff-review.uncommitted', { sessionId: 's1' });
  cleanup();

  const missing = setup({ git }, false);
  missing.show('git');
  fireEvent.click(screen.getByRole('button', { name: /Git/ }));
  await waitFor(() => expect(missing.runCommand).toHaveBeenCalled());
  expect(missing.openSession).not.toHaveBeenCalled();
});

test('the Memory Module shows used of total memory in G with one decimal, also in a Tab that holds no Session', () => {
  const { show } = setup({ memory: { used: 27.34 * gib, total: 31.9 * gib } });
  show('memory', null);

  expect(screen.getByText('27.3G / 31.9G')).toBeTruthy();
  expect(screen.getByText('Memory')).toBeTruthy();
});

test('the Memory Module shows each PC that you pick, and leaves out a PC that does not answer', () => {
  const memory = { used: 8 * gib, total: 16 * gib };
  const pcs = [pc('desk', true), pc('laptop'), pc('tower')];
  setup({ memory, 'laptop memory': { ...memory, used: 4 * gib } }, true, { on: true }, pcs, { memoryPcs: ['all'] }).show('memory');
  const text = screen.getByText('desk 8.0G / 16.0G, laptop 4.0G / 16.0G');
  expect(text.closest('[data-hover]')?.getAttribute('data-hover')).toBe('Memory\ndesk: 8.0G / 16.0G\nlaptop: 4.0G / 16.0G\ntower is offline');
});

test('the rename pen edits the name in place: Enter renames through the core rename action, an error stays in the field, and Esc cancels', async () => {
  const { show, renameSession } = setup({ session: { name: 'Old name', folder: 'C:\work\demo' } });
  show('session');
  fireEvent.click(screen.getByRole('button', { name: 'Rename' }));
  const field = screen.getByRole<HTMLInputElement>('textbox', { name: 'Session name' });
  expect(field.value).toBe('Old name');
  fireEvent.change(field, { target: { value: 'Bad' } });
  fireEvent.keyDown(field, { key: 'Enter' });
  await waitFor(() => expect(field.title).toBe('The name is bad.'));
  fireEvent.change(field, { target: { value: 'New name' } });
  fireEvent.keyDown(field, { key: 'Enter' });
  await waitFor(() => expect(screen.queryByRole('textbox', { name: 'Session name' })).toBeNull());
  expect(renameSession.mock.calls).toEqual([['s1', 'Bad'], ['s1', 'New name']]);

  fireEvent.click(screen.getByRole('button', { name: 'Rename' }));
  fireEvent.keyDown(screen.getByRole('textbox', { name: 'Session name' }), { key: 'Escape' });
  expect(screen.queryByRole('textbox', { name: 'Session name' })).toBeNull();
  expect(renameSession).toHaveBeenCalledTimes(2);
});

test('the pen is off with the reason of the guard', () => {
  setup({ session: { name: 'Old name', folder: null } }, true, { on: false, reason: 'The Claude app has this Session open' }).show('session');
  const pen = screen.getByRole<HTMLButtonElement>('button', { name: 'Rename' });
  expect(pen.disabled).toBe(true);
  expect(pen.title).toBe('The Claude app has this Session open');
});

const contextOf = (change: Record<string, unknown> = {}) => ({ model: 'claude-opus-5-5', modelName: 'Opus 5.5', effort: 'max', fast: false, length: 92_940, window: 1_000_000, point: 800_000, percent: 9.294, usable: 11.6175, ...change });

test('the Model Module shows the display name of the model and the effort, with fast while fast mode is on, and the hover shows the full text', () => {
  setup({ context: contextOf() }).show('model');
  expect(screen.getByText('Opus 5.5 max').closest('[data-hover]')?.getAttribute('data-hover')).toBe('Model\nOpus 5.5 max');
  cleanup();

  setup({ context: contextOf({ fast: true }) }).show('model');
  expect(screen.getByText('Opus 5.5 max fast')).toBeTruthy();
  cleanup();

  setup({ context: contextOf({ model: null, modelName: null, effort: null }) }).show('model');
  expect(screen.getAllByText('—')).toHaveLength(1);
  cleanup();

  setup({ context: contextOf() }).show('model', null);
  expect(screen.getAllByText('—')).toHaveLength(1);
});

test('the Context Module shows a meter and the percent with one decimal, the length and the window with no decimal on k, and the label shows the usable part', () => {
  setup({ context: contextOf() }).show('context');
  expect(screen.getByText('9.3% 93k / 1M')).toBeTruthy();
  expect(screen.getByText('Context · 11.6% of 800k usable')).toBeTruthy();
  expect(screen.getByRole('meter', { name: 'Context' }).getAttribute('aria-valuenow')).toBe('9.294');
  expect(screen.getByRole('button', { name: /Context/ }).getAttribute('data-hover')).toBe('Context: 92.9k of 1M tokens (9.3%)\n11.6% of 800k usable: the Session compacts at 800k');
  cleanup();

  setup({ context: contextOf({ point: null, usable: null, length: 150_400, window: 200_000, percent: 75.2 }) }).show('context');
  expect(screen.getByText('75.2% 150k / 200k')).toBeTruthy();
  expect(screen.getByText('Context')).toBeTruthy();
  cleanup();

  setup({ context: contextOf({ length: null, percent: null, usable: null }) }).show('context');
  expect(screen.getAllByText('—')).toHaveLength(1);
});

test('in the low status line, the Context of a Session with no reply yet keeps its place with a dash, and a Tab with no Session does not show it', () => {
  const { half } = setup({ context: contextOf({ length: null, percent: null, usable: null }) });
  const Context = half.modules?.find((module) => module.id === 'context')?.component as (props: ModuleProps) => React.JSX.Element;
  const low = { width: 1, height: 1, low: true } as const;
  const { container, rerender } = render(<Context sessionId="s1" size={low} />);
  expect([container.textContent, container.querySelector('[data-none]')]).toEqual(['Context—', null]);
  rerender(<Context sessionId={null} size={low} />);
  expect(container.querySelector('[data-none]')).not.toBeNull();
});

test('a click on the Context Module runs the Context command of session-rail and shows the Session view, and it does nothing while that command does not exist', async () => {
  const found = setup({ context: contextOf() });
  found.show('context');
  fireEvent.click(screen.getByRole('button', { name: /Context/ }));
  await waitFor(() => expect(found.openSession).toHaveBeenCalledWith('s1'));
  expect(found.runCommand).toHaveBeenCalledWith('session-rail.context', { sessionId: 's1' });
  cleanup();

  const missing = setup({ context: contextOf() }, false);
  missing.show('context');
  fireEvent.click(screen.getByRole('button', { name: /Context/ }));
  await waitFor(() => expect(missing.runCommand).toHaveBeenCalled());
  expect(missing.openSession).not.toHaveBeenCalled();
});

test('each Module of the status line shows a wait while its data loads, and a dash with no Session', () => {
  const { show } = setup({});
  for (const id of ['session', 'git', 'memory', 'cost', 'session-clock', '5-hour', 'weekly', 'tokens', 'words', 'characters', 'model', 'context']) {
    show(id);
    expect(screen.getByRole('status').textContent).toBe('Reading…');
    cleanup();
  }
  show('cost', null);
  expect(screen.queryByRole('status')).toBeNull();
  expect(screen.getByText('—')).toBeTruthy();
});
