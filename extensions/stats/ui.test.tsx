import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import { afterEach, expect, test, vi } from 'vitest';
import { fullTime, pickedPcs, stamp, type ListSort, type Pc, type PeerAnswer, type PageProps, type SortHeaderProps, type UiApi, type SelectProps, type SelectValue, type SegmentsProps, type DateFieldProps, type BusyButtonProps, type DeviceLinesProps } from '@harness/extension-api';
import { defaultChoices, shared, type Choices, type Stats, type Sums } from './shared.ts';
import definition from './ui.tsx';
import { projectNames, whenText } from './format.ts';
import { Heatmap, shadeLimits, shadeOf } from './heatmap.tsx';

afterEach(cleanup);

function FakeSelect<V extends SelectValue>({ label, value, options, onChange, disabled }: SelectProps<V>) {
  return (
    <select
      aria-label={label}
      value={String(value)}
      disabled={disabled}
      onChange={(event) => {
        const option = options.find((item) => String(item.value) === event.target.value);
        if (option !== undefined) onChange(option.value);
      }}
    >
      {options.map((option) => (
        <option key={String(option.value)} value={String(option.value)}>
          {option.label}
        </option>
      ))}
    </select>
  );
}

const FakeDateField = ({ label, value, onChange }: DateFieldProps) => <input type="date" aria-label={label} value={value} onChange={(event) => onChange(event.target.value)} />;

const FakeRow = ({ name, label = name, changed, onReset, note, children }: { name: string; label?: string; changed?: boolean; onReset?(): void; note?: ReactNode; children?: ReactNode }) => (
  <div role="group" aria-label={name}>
    <span>{label}</span>
    <span>{note}</span>
    {children}
    {changed && (
      <button type="button" aria-label={`Reset ${name}`} onClick={onReset}>
        Reset
      </button>
    )}
  </div>
);

const FakeSegments = ({ label, value, options, onChange }: SegmentsProps<SelectValue>) => (
  <div role="group" aria-label={label}>
    {options.map((option) => (
      <button key={String(option.value)} type="button" aria-pressed={option.value === value} onClick={() => onChange(option.value)}>
        {option.label}
      </button>
    ))}
  </div>
);

const controls = { SettingRow: FakeRow, Select: FakeSelect, Segments: FakeSegments, DateField: FakeDateField };

const hour = 3_600_000;
const soon = Date.now() + hour + 5 * 60_000;
const asOf = Date.parse('2026-11-01T10:00:00Z');

const fiveHour = { limit: 'five_hour', name: '5-hour limit', percent: 60, resetsAt: asOf + 2 * hour, asOf, source: 'usage-run' as const, forecast: { percentAtReset: 150, reachesAt: soon } };
const fiveHourNow = { ...fiveHour, asOf: Date.now() };
const weekly = { limit: 'seven_day', name: 'Weekly limit', percent: 22, resetsAt: asOf + 72 * hour, asOf, source: 'usage-run' as const, forecast: { percentAtReset: 44, reachesAt: null } };
const credits = { limit: 'overage', name: 'Usage credits', percent: 25, resetsAt: null, asOf, source: 'usage-run' as const, forecast: null };

const day = (date: string): number => new Date(`${date}T00:00:00`).getTime();
const daysAgo = (count: number): number => {
  const date = new Date();
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() - count).getTime();
};

const sums: Sums = {
  buckets: [
    { start: day('2026-09-27'), stack: 'claude-opus-5-5', tokens: 1000, cost: 0.02 },
    { start: day('2026-10-26'), stack: 'claude-opus-5-5', tokens: 3000, cost: 0.06 },
    { start: day('2026-10-26'), stack: 'claude-haiku-5-5', tokens: 2000, cost: 0.001 },
  ],
  projects: [
    { project: 'C:\\work\\alpha', tokens: 900, cost: 0.5, last: day('2026-10-01') },
    { project: 'C:\\work\\demo', tokens: 6000, cost: 0.081, last: day('2026-10-26') },
    { project: 'C:\\work\\zeta', tokens: 3000, cost: 0.2, last: day('2026-09-27') },
  ],
  sessions: [
    { sessionId: 'kept', name: 'Kept Session', project: 'C:\\work\\demo', tokens: 4000, cost: 0.08, deleted: false, last: day('2026-10-26') },
    { sessionId: 'gone', name: 'Gone Session', project: 'C:\\work\\demo', tokens: 2000, cost: 0.001, deleted: true, last: day('2026-09-27') },
  ],
  noPrice: [],
};

const empty: Stats = {
  heatmap: [],
  streaks: { current: 0, longest: 0, activeDays: 0 },
  sessionsByOrigin: {},
  promptsByOrigin: {},
  workMs: 0,
  peakHour: null,
  linesByProject: [],
  models: [],
  favoriteModel: null,
  efforts: [],
  fastShare: 0,
  cacheShare: 0,
  averageContext: 0,
  tools: [],
  subagents: 0,
  webSearches: 0,
  webFetches: 0,
  compactions: { manual: 0, auto: 0 },
  apiErrors: [],
  limitHits: 0,
  records: { biggestDay: null, longestSession: null, costliestSession: null },
  limitHistory: [],
};

const stats: Stats = {
  heatmap: [{ day: daysAgo(12), tokens: 5000, cost: 1.25 }, { day: daysAgo(11), tokens: 3000, cost: 0.5 }],
  streaks: { current: 2, longest: 5, activeDays: 40 },
  sessionsByOrigin: { app: 3, cli: 2 },
  promptsByOrigin: { app: 10, cli: 4 },
  workMs: 8 * hour + 20 * 60_000,
  peakHour: 14,
  linesByProject: [{ project: 'C:\\work\\demo', added: 120, removed: 7 }],
  models: [{ model: 'claude-opus-5-5', tokens: 5000, share: 0.625 }, { model: 'claude-sonnet-5-5', tokens: 3000, share: 0.375 }],
  favoriteModel: 'claude-opus-5-5',
  efforts: [{ effort: 'max', share: 0.625 }, { effort: 'high', share: 0.375 }],
  fastShare: 0.125,
  cacheShare: 0.75,
  averageContext: 41_500,
  tools: [{ name: 'Edit', calls: 12 }, { name: 'mcp__made_up__list_items', calls: 3 }],
  subagents: 2,
  webSearches: 3,
  webFetches: 1,
  compactions: { manual: 1, auto: 4 },
  apiErrors: [{ error: 'rate_limit', count: 2 }],
  limitHits: 2,
  records: {
    biggestDay: { day: day('2026-10-20'), tokens: 5000 },
    longestSession: { sessionId: 'kept', name: 'Kept Session', workMs: 3 * hour },
    costliestSession: { sessionId: 'gone', name: 'Gone Session', cost: 12.5 },
  },
  limitHistory: [{ limit: 'five_hour', name: '5-hour limit', end: asOf, percent: 40 }],
};

type Limit = typeof fiveHour | typeof weekly | typeof credits;
function sortApi(start: Record<string, ListSort> = {}) {
  let sorts = start;
  const listeners = new Set<() => void>();
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };
  const set = (list: string, sort: ListSort): void => {
    sorts = { ...sorts, [list]: sort };
    for (const listener of listeners) listener();
  };
  function SortHeader({ list, column, first = 'asc', children }: SortHeaderProps) {
    const sort = useSyncExternalStore(subscribe, () => sorts[list]);
    const on = sort?.by === column;
    return (
      <th aria-sort={on ? (sort.direction === 'asc' ? 'ascending' : 'descending') : undefined}>
        <button type="button" onClick={() => set(list, { by: column, direction: on ? (sort.direction === 'asc' ? 'desc' : 'asc') : first })}>
          {children}
        </button>
      </th>
    );
  }
  return { SortHeader, useListSort: (list: string) => useSyncExternalStore(subscribe, () => sorts[list] ?? null) };
}

const wordSums = { buckets: [{ start: daysAgo(0), you: { words: 1200, chars: 6400, messages: 12 }, claude: { words: 34000, chars: 190000, messages: 40 } }] };

type Peers = { pcs: Pc[]; picked?: string[]; turn?(): number; answer(device: string, action: string, input: unknown): PeerAnswer<unknown> | null };

type Setup = { peers?: Peers; state?: Choices | null; lastChoices?: Choices | null; filling?: boolean; limits?: Limit[]; other?: Stats; fee?: number; colors?: Array<string | null>; sumsOf?: (input: { from: number; stackBy: string }) => Sums; sorts?: Record<string, ListSort>; summary?: unknown; initial?: Record<string, unknown> };

const ranks = { models: ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'], projects: ['C:\\work\\demo', 'C:\\work\\other'] };

const text = (element: Element | null | undefined): string => element?.textContent ?? '';
const usage = () => within(screen.getByRole('region', { name: 'Usage and Cost' }));
const valueOf = (name: string): string => (usage().getByRole('combobox', { name }) as HTMLSelectElement).value;
const checked = (name: string): boolean => usage().getByRole('button', { name }).getAttribute('aria-pressed') === 'true';

const noPeers: never[] = [];
const desk: Pc = { deviceId: 'desk', name: 'desk-pc', online: true, here: true, color: '#5b8def' };
const onlyDesk = [desk];
const deskPick = pickedPcs(onlyDesk, undefined);
const ownProjects = { home: (_device: string, project: { path: string; name: string }) => ({ ...project, here: false }), folders: () => [], list: () => [] };

const waitParts = {
  usePcs: () => onlyDesk,
  usePcPick: () => deskPick,
  useThisPc: () => 'this PC',
  usePeerProjects: () => ownProjects,
  usePeerData: () => noPeers,
  usePeerCall: () => noPeers,
  PcFilter: () => null,
  usePhone: () => false,
  DeviceLines: () => null,
  Wait: ({ text }: { text: string }) => <p role="status">{text}</p>,
  BusyButton: ({ busy, busyText, children, onClick }: BusyButtonProps) => (
    <button type="button" disabled={busy} onClick={(event) => void onClick?.(event)}>
      {busy ? busyText : children}
    </button>
  ),
};

function setup({ state = null, lastChoices = null, filling = false, limits = [fiveHour, weekly], other = stats, fee, colors, sumsOf = () => sums, sorts, summary, initial = {}, peers }: Setup = {}) {
  const openSettings = vi.fn();
  const pick = pickedPcs(peers?.pcs ?? onlyDesk, peers?.picked);
  const answersOf = (name: string, asked: ReadonlyArray<{ deviceId: string }>, input: (device: string) => unknown = () => null) => asked.flatMap(({ deviceId }) => peers?.answer(deviceId, name, input(deviceId)) ?? []);
  const peerParts =
    peers === undefined
      ? {}
      : {
          usePcs: () => peers.pcs,
          usePcPick: () => pick,
          usePeerData: (name: string, asked: Pc[]) => useMemo(() => answersOf(name, asked), [name, asked, peers.turn?.()]),
          usePeerCall: (name: string, asked: Pc[], input: (device: string) => unknown, roundOf: (device: string) => number) => {
            const sign = JSON.stringify([input(''), roundOf('')]);
            return useMemo(() => answersOf(name, asked, input), [name, asked, sign]);
          },
          DeviceIcon: ({ device, color }: { device: string; color?: string }) => <span data-icon={device} style={{ color }} />,
          DeviceLines: ({ answers, missing }: DeviceLinesProps) => <>{[...new Map(answers.flatMap((answer) => (answer.state === 'missing' ? [[answer.device, `${answer.text}: ${missing} ${answer.last == null ? 'missing' : 'known'}`]] : []))).values()].map((line) => <p key={line} data-testid="line">{line}</p>)}</>,
        };
  const calls: Array<[string, unknown]> = [];
  const setState = vi.fn();
  const openSession = vi.fn();
  const data: Record<string, unknown> = {
    limits,
    fill: { filling, done: 120, total: 560, partialBefore: day('2026-09-29'), version: 1 },
    lastChoices,
    ranks,
    summary,
    ...initial,
  };
  const listeners = new Set<() => void>();
  const setData = (name: string, value: unknown): void => {
    data[name] = value;
    for (const listener of listeners) listener();
  };
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };
  const api = {
    ...waitParts,
    name: 'stats',
    useData: (name: string) => useSyncExternalStore(subscribe, () => data[name]),
    call: async (action: string, input: unknown) => {
      calls.push([action, input]);
      return action === 'sums' ? sumsOf(input as { from: number; stackBy: string }) : action === 'stats' ? other : action === 'wordSums' ? wordSums : {};
    },
    runCommand: async () => true,
    openPage: vi.fn(),
    openSession,
    openSessionMenu: vi.fn(),
    useSearchBox: () => () => {},
    useSetting: (name: string) => (name === 'monthlyPlanFee' ? fee : colors),
    setSetting: vi.fn(),
    openSettings,
    ...sortApi(sorts),
    ...controls,
    ...peerParts,
  } as unknown as UiApi<typeof shared>;
  const half = definition.setup(api);
  const Page = half.pages?.[0]?.component as (props: PageProps) => React.JSX.Element;
  function Host() {
    const [current, setCurrent] = useState<unknown>(state);
    return (
      <Page
        state={current}
        setState={(next) => {
          setState(next);
          setCurrent(next);
        }}
      />
    );
  }
  render(<Host />);
  return { calls, setState, openSession, openSettings, setData };
}

test('the page loads one time: a change of the usage record does not change it, and Refresh loads it again', async () => {
  const { calls, setData } = setup();
  await waitFor(() => expect(calls.filter(([action]) => action === 'stats')).toHaveLength(1));
  act(() => {
    setData('fill', { filling: false, done: 560, total: 560, partialBefore: null, version: 2 });
    setData('limits', []);
  });
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(calls.filter(([action]) => action === 'stats')).toHaveLength(1);
  expect(within(screen.getByRole('region', { name: 'Limits' })).getAllByRole('group')).toHaveLength(2);

  fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));

  await waitFor(() => expect(calls.filter(([action]) => action === 'stats')).toHaveLength(2));
  expect(within(screen.getByRole('region', { name: 'Limits' })).queryAllByRole('group')).toHaveLength(0);
});

test('the page shows the Limits first, each with its percent, reset time, and burn forecast, with the time of the Limit above 100%, and an old reading shows its "as of" time in place of the forecast', async () => {
  setup({ limits: [fiveHourNow, weekly, credits] });

  const limits = screen.getByRole('region', { name: 'Limits' });
  const five = text(within(limits).getByRole('group', { name: '5-hour limit' }));
  expect(five).toContain('60%');
  expect(five).toContain(`Resets ${whenText(fiveHour.resetsAt, Date.now())}`);
  expect(five).toContain(`Reaches the limit ${whenText(soon, Date.now())}`);
  expect(five).not.toContain('As of');
  const week = text(within(limits).getByRole('group', { name: 'Weekly limit' }));
  expect(week).toContain(`As of ${stamp(asOf)}`);
  expect(week).not.toContain('at the reset');
  expect(text(within(limits).getByRole('group', { name: 'Usage credits' }))).toContain('25%No reset time');
  expect(text(limits)).toContain('claude.ai, the phone app, and other PCs');
  expect(text(screen.getByRole('region', { name: 'Usage and Cost' }))).toContain('come from the transcripts on this PC');
  expect(screen.getAllByRole('region').map((region) => region.getAttribute('aria-label'))).toEqual(['Limits', 'Activity', 'Usage and Cost', 'Words', 'Totals', 'Other stats']);
  expect(screen.getByRole('button', { name: 'Open the Storage page' })).toBeTruthy();
  await waitFor(() => expect(screen.getAllByTestId('bar')).toHaveLength(2));
});

test('the first time, the graph shows 30 days, per day, stacked by model, in tokens, and later it opens with the last choices', async () => {
  const first = setup();
  expect([valueOf('Range'), valueOf('Per'), valueOf('Stack by'), checked('Tokens')]).toEqual(['30d', 'day', 'model', true]);
  await waitFor(() => expect(first.calls.find(([action]) => action === 'sums')).toEqual(['sums', expect.objectContaining({ per: 'day', stackBy: 'model' })]));
  cleanup();

  setup({ lastChoices: { ...defaultChoices, per: 'week', stackBy: 'project', measure: 'cost' } });
  expect([valueOf('Per'), valueOf('Stack by'), checked('Cost')]).toEqual(['week', 'project', true]);
});

test('a new choice keeps the state of the Tab and the last choices, and asks for the sums of that stack', async () => {
  const { calls, setState } = setup();

  fireEvent.change(screen.getByRole('combobox', { name: 'Stack by' }), { target: { value: 'token-type' } });

  const chosen = { ...defaultChoices, stackBy: 'token-type' };
  expect(setState).toHaveBeenCalledWith(chosen);
  await waitFor(() => expect(calls).toContainEqual(['remember', chosen]));
  await waitFor(() => expect(calls).toContainEqual(['sums', expect.objectContaining({ stackBy: 'token-type' })]));
});

test('each stack has a legend, the Cost switch shows Cost "at API prices", and the CLI data before the partial date shows as partial', async () => {
  setup({ state: { ...defaultChoices, measure: 'cost' } });

  const graph = screen.getByRole('region', { name: 'Usage and Cost' });
  await waitFor(() => expect(text(within(graph).getByRole('list', { name: 'Legend' }))).toContain('Haiku 5.5'));
  expect(text(within(graph).getByRole('list', { name: 'Legend' }))).toContain('Opus 5.5');
  expect(text(graph)).toContain('at API prices');
  const bars = within(graph).getAllByTestId('bar');
  expect(bars[1]?.getAttribute('aria-label')).toMatch(/\$0\.06/);
  expect(text(graph)).toContain('CLI data before 29 Sep is partial');
  expect(within(graph).getAllByRole('definition').map(text)).toEqual(['6K', '$0.08']);
  expect(bars.map((bar) => bar.getAttribute('data-partial'))).toEqual(['true', 'false']);
});

const swatches = (): Record<string, string> =>
  Object.fromEntries(within(usage().getByRole('list', { name: 'Legend' })).getAllByRole('listitem').map((item) => [text(item), (item.querySelector('[data-testid="swatch"]') as HTMLElement).style.backgroundColor]));

test('a model has the color of its rank by all-time use in every range, also where another model leads the range: rank 1 and 2 are the two oranges of the theme', async () => {
  const bucket = (stack: string, tokens: number) => ({ start: daysAgo(0), stack, tokens, cost: 0 });
  const leaders: Record<string, Sums['buckets']> = {
    today: [bucket('claude-haiku-5-5', 900), bucket('claude-sonnet-5-5', 10)],
    '7d': [bucket('claude-sonnet-5-5', 900), bucket('claude-haiku-5-5', 500), bucket('claude-opus-5-5', 10)],
    '30d': [bucket('claude-haiku-5-5', 900), bucket('claude-opus-5-5', 500)],
    all: [bucket('claude-opus-5-5', 9000), bucket('claude-sonnet-5-5', 500), bucket('claude-haiku-5-5', 400)],
  };
  let range = 'today';
  setup({ state: { ...defaultChoices, range: 'today' }, sumsOf: () => ({ ...sums, buckets: leaders[range] ?? [] }) });
  const titles: Record<string, string> = { 'claude-opus-5-5': 'Opus 5.5', 'claude-sonnet-5-5': 'Sonnet 5.5', 'claude-haiku-5-5': 'Haiku 5.5' };
  const expected = { 'Opus 5.5': 'var(--model-1)', 'Sonnet 5.5': 'var(--model-2)', 'Haiku 5.5': 'var(--model-3)' };

  for (const next of ['today', '7d', '30d', 'all']) {
    range = next;
    fireEvent.change(usage().getByRole('combobox', { name: 'Range' }), { target: { value: next } });
    const names = leaders[next]?.map((item) => titles[item.stack] ?? item.stack) ?? [];
    await waitFor(() => expect(Object.keys(swatches()).sort()).toEqual([...names].sort()));
    expect(swatches()).toEqual(Object.fromEntries(names.map((name) => [name, expected[name as keyof typeof expected]])));
  }
});

test('a model color from the settings replaces the theme color of its rank, and the models past rank 8 share the color of "Other"', async () => {
  const models = Array.from({ length: 10 }, (_, index) => `model-${index + 1}`);
  const ranked = { models, projects: [] };
  setup({ colors: ['#123456', null, '#abcdef'], initial: { ranks: ranked }, sumsOf: () => ({ ...sums, buckets: models.map((stack) => ({ start: daysAgo(0), stack, tokens: 5, cost: 0 })) }) });

  await waitFor(() => expect(Object.keys(swatches())).toHaveLength(9));
  expect(swatches()).toEqual({
    'model-1': 'rgb(18, 52, 86)',
    'model-2': 'var(--model-2)',
    'model-3': 'rgb(171, 205, 239)',
    'model-4': 'var(--model-4)',
    'model-5': 'var(--model-5)',
    'model-6': 'var(--model-6)',
    'model-7': 'var(--model-7)',
    'model-8': 'var(--model-8)',
    Other: 'var(--model-other)',
  });
});

test('a Project keeps the color of its rank by all-time use, and Origin, token type, and Subagents keep one fixed color each', async () => {
  const bucket = (stack: string) => ({ start: daysAgo(0), stack, tokens: 5, cost: 0 });
  setup({
    state: { ...defaultChoices, stackBy: 'project' },
    sumsOf: ({ stackBy }) => ({ ...sums, buckets: (stackBy === 'project' ? ['C:\\work\\other'] : stackBy === 'origin' ? ['harness', 'cli'] : stackBy === 'token-type' ? ['output', 'cache-reads'] : ['subagents']).map(bucket) }),
  });

  await waitFor(() => expect(swatches()).toEqual({ other: 'var(--chart-2)' }));
  fireEvent.change(screen.getByRole('combobox', { name: 'Stack by' }), { target: { value: 'origin' } });
  await waitFor(() => expect(swatches()).toEqual({ CLI: 'var(--chart-2)', Harness: 'var(--chart-4)' }));
  fireEvent.change(screen.getByRole('combobox', { name: 'Stack by' }), { target: { value: 'token-type' } });
  await waitFor(() => expect(swatches()).toEqual({ Output: 'var(--chart-2)', 'Cache reads': 'var(--chart-3)' }));
  fireEvent.change(screen.getByRole('combobox', { name: 'Stack by' }), { target: { value: 'subagent' } });
  await waitFor(() => expect(swatches()).toEqual({ Subagents: 'var(--chart-2)' }));
});

test('the totals list each Project and each Session, a Session row opens its Session, and a deleted Session shows its name with "deleted" and no link', async () => {
  const { openSession } = setup();

  const totals = screen.getByRole('region', { name: 'Totals' });
  await waitFor(() => expect(within(totals).getByRole('button', { name: 'Kept Session' })).toBeTruthy());
  expect(within(totals).getAllByTitle('C:\\work\\demo')[0]?.textContent).toBe('demo');
  expect(within(totals).queryByRole('button', { name: /Gone Session/ })).toBeNull();
  expect(text(within(totals).getByText('Gone Session').closest('tr'))).toContain('deleted');

  fireEvent.click(within(totals).getByRole('button', { name: 'Kept Session' }));
  expect(openSession).toHaveBeenCalledWith('kept', { newTab: false, device: null });
});

test('while the first-start backfill runs, the page shows its progress', () => {
  setup({ filling: true });

  expect(text(screen.getAllByRole('status')[0] as HTMLElement)).toContain('Reading the usage: 120 of 560 Sessions');
});

test('the Words block shows the totals of You, Claude, and All for the picked count, stacks You and Claude with All, and shows the progress while the backfill runs', async () => {
  setup({ filling: true });
  const block = screen.getByRole('region', { name: 'Words' });

  expect(text(within(block).getByRole('status'))).toBe('Counting: 120 of 560 Sessions');
  const totals = (): string[] => within(block).getAllByRole('definition').map(text);
  await waitFor(() => expect(totals()).toEqual(['1,200', '34,000', '35,200']));
  expect(within(block).getAllByTestId('swatch')).toHaveLength(2);
  fireEvent.change(within(block).getByRole('combobox', { name: 'Count' }), { target: { value: 'messages' } });
  fireEvent.change(within(block).getByRole('combobox', { name: 'Texts of' }), { target: { value: 'claude' } });
  expect(totals()).toEqual(['12', '40', '52']);
  expect(within(block).getAllByTestId('swatch')).toHaveLength(1);
});

test('the command opens the Stats page, and the page button shows in the top Module of the Sidebar', () => {
  const openPage = vi.fn();
  const api = { ...waitParts, name: 'stats', useData: () => undefined, call: vi.fn(), runCommand: vi.fn(), openPage, openSession: vi.fn(), openSessionMenu: vi.fn(), useSearchBox: () => () => {}, ...controls } as unknown as UiApi<typeof shared>;
  const half = definition.setup(api);

  void half.commands?.[0]?.run({});

  expect(half.commands?.[0]?.name).toBe('open');
  expect(openPage).toHaveBeenCalledWith('stats.main');
  expect(half.pages?.[0]).toMatchObject({ id: 'main', title: 'Stats', button: {} });
});

const statText = (name: string): string => text(screen.getByRole('group', { name }));

const tableRows = (name: string): string[] =>
  within(screen.getByRole('table', { name }))
    .getAllByRole('row')
    .slice(1)
    .map((row) => [...row.querySelectorAll('td')].map((cell) => cell.textContent).join(' '));

const activitySummary = { today: { tokens: 40_000, cost: 0.4 }, week: { tokens: 1_250_000, cost: 12.5 }, month: { tokens: 3_000_000, cost: 30 }, year: { tokens: 40_000_000, cost: 400 }, total: { tokens: 2_000_000_000, cost: 12_345.5 }, heatmap: [{ day: daysAgo(1), tokens: 900, cost: 2.5 }] };

test('the other stats show each stat of the range, the records, and the Limit history, and each list with more than one column is a table', async () => {
  const { calls } = setup();

  await waitFor(() => expect(tableRows('Sessions and Prompts per Origin')).toEqual(['App 3 10', 'CLI 2 4']));
  expect(calls).toContainEqual(['stats', expect.objectContaining({ from: expect.any(Number), to: expect.any(Number) })]);
  expect(within(screen.getByRole('region', { name: 'Other stats' })).queryByRole('group', { name: 'Activity' })).toBeNull();
  expect(statText('Hours Claude worked')).toContain('8h 20m');
  expect(statText('Hours Claude worked')).toContain('Peak hour 14:00');
  expect(tableRows('Lines per Project')).toEqual(['demo +120 −7']);
  expect(tableRows('Share per model')).toEqual(['Opus 5.5 63%', 'Sonnet 5.5 38%']);
  expect(tableRows('Share per effort')).toEqual(['max 63%', 'high 38%']);
  expect(statText('Models')).toContain('In fast mode13%');
  expect(statText('From the cache')).toBe('From the cache75%of the input tokens');
  expect(statText('Average context')).toBe('Average context41.5Ktokens for each reply');
  expect(tableRows('Tool calls per tool')).toEqual(['Edit 12', 'mcp__made_up__list_items 3']);
  expect(statText('Subagents started')).toBe('Subagents started2');
  expect(statText('Web searches')).toBe('Web searches3and 1 page read');
  expect(statText('Compactions')).toBe('Compactions51 by hand, 4 automatic');
  expect(tableRows('API errors')).toEqual(['Rate limit 2']);
  expect(statText('Limit hits')).toBe('Limit hits2');
  expect(statText('Biggest day')).toBe('Biggest day5K tokens20 Oct 2026');
  expect(statText('Longest Session')).toBe('Longest Session3h 0mKept Session');
  expect(statText('Costliest Session')).toBe('Costliest Session$12.50Gone Session');
  expect(tableRows('Limit history')).toEqual([`5-hour limit ${stamp(asOf)} 40%`]);
});

test('the other stats show no data with an empty usage record', async () => {
  setup({ other: empty });

  await waitFor(() => expect(statText('Hours Claude worked')).toContain('0m'));
  expect(statText('Biggest day')).toContain('No data');
  expect(statText('Limit history')).toContain('No data');
  expect(statText('Models')).toContain('No data');
});

test('the Activity block under the Limits shows today, this week, the heatmap of the Stats summary, and the streaks, and a hover on a cell shows its day, its tokens, and its cost', async () => {
  setup({ summary: activitySummary });

  const activity = screen.getByRole('region', { name: 'Activity' });
  expect(text(within(activity).getByRole('group', { name: 'Today' }))).toBe('Today40K tokens$0.40');
  expect(text(within(activity).getByRole('group', { name: 'This week' }))).toBe('This week1.3M tokens$12.50');
  expect(['This month', 'This year', 'Total'].map((name) => text(within(activity).getByRole('group', { name })))).toEqual(['This month3M tokens$30.00', 'This year40M tokens$400.00', 'Total2B tokens$12,345.50']);
  expect(text(activity)).toContain('Cost at API prices');
  await waitFor(() => expect(text(activity)).toContain('Current streak 2 days · Longest streak 5 days · 40 active days'));
  expect(within(activity).queryByRole('group', { name: '5-hour limit' })).toBeNull();
  const cells = within(activity).getAllByTestId('heat-cell').filter((cell) => cell.getAttribute('data-tokens') !== '0');
  expect(cells).toHaveLength(1);

  fireEvent.mouseEnter(cells[0] as HTMLElement);
  expect(text(within(activity).getByRole('tooltip'))).toBe(`${fullTime(daysAgo(1)).slice(0, -9)}: 900 tokens · $2.50`);
});

test('a click on a header of the Totals sorts by that column, a second click inverts it, and Last used shows the newest use in the range; the default order stays', async () => {
  setup();
  await waitFor(() => expect(tableRows('Projects')).toHaveLength(4));
  expect(tableRows('Projects').at(-1)).toBe('Total 9.9K $0.78 ');
  const projects = (): string[] => tableRows('Projects').slice(0, -1).map((row) => row.split(' ')[0] ?? '');
  expect(projects()).toEqual(['demo', 'zeta', 'alpha']);
  expect(tableRows('Projects')[0]).toBe('demo 6K $0.08 26 Oct');
  const table = within(screen.getByRole('table', { name: 'Projects' }));

  fireEvent.click(table.getByRole('button', { name: 'Cost' }));
  expect(projects()).toEqual(['alpha', 'zeta', 'demo']);
  fireEvent.click(table.getByRole('button', { name: 'Cost' }));
  expect(projects()).toEqual(['demo', 'zeta', 'alpha']);
  fireEvent.click(table.getByRole('button', { name: 'Last used' }));
  expect(projects()).toEqual(['demo', 'alpha', 'zeta']);
  fireEvent.click(table.getByRole('button', { name: 'Project' }));
  expect(projects()).toEqual(['alpha', 'demo', 'zeta']);
  expect(within(screen.getByRole('table', { name: 'Sessions' })).getAllByRole('columnheader').map(text)).toEqual(['Session', 'Project', 'Tokens', 'Cost', 'Last used']);
});

test('a saved sort of a list shows at once when the page opens', async () => {
  setup({ sorts: { 'stats.sessions': { by: 'tokens', direction: 'asc' } } });

  await waitFor(() => expect(tableRows('Sessions').map((row) => row.split(' ')[0])).toEqual(['Gone', 'Kept']));
});

test('the chart has a slot for each day of the range, and a hover on a slot shows the full date, each value, and the total', async () => {
  const today = daysAgo(0);
  setup({ state: { ...defaultChoices, range: '7d' }, sumsOf: () => ({ ...sums, buckets: [{ start: today, stack: 'claude-opus-5-5', tokens: 3000, cost: 0.06 }, { start: today, stack: 'claude-haiku-5-5', tokens: 2000, cost: 0.001 }] }) });

  const graph = screen.getByRole('region', { name: 'Usage and Cost' });
  await waitFor(() => expect(within(graph).getAllByTestId('bar')).toHaveLength(1));
  expect(within(graph).getAllByTestId('slot')).toHaveLength(7);
  fireEvent.mouseEnter(within(graph).getAllByTestId('slot')[6] as HTMLElement);
  const tip = text(within(graph).getByRole('tooltip'));
  expect(tip).toContain(fullTime(today).slice(0, -9));
  expect(tip).toContain('Opus 5.53K');
  expect(tip).toContain('Haiku 5.52K');
  expect(tip).toContain('Total5K');

  const chart = within(graph).getByRole('group', { name: 'Tokens over time' });
  fireEvent.keyDown(chart, { key: 'ArrowLeft' });
  expect(text(within(graph).getByRole('tooltip'))).toContain('No use');
  fireEvent.keyDown(chart, { key: 'End' });
  expect(text(within(graph).getByRole('tooltip'))).toContain('Total5K');
});

function setupHalf(fee?: number, setSetting = vi.fn(), summary: unknown = { today: { tokens: 40_000, cost: 0.4 }, week: { tokens: 1_250_000, cost: 12.5 }, month: { tokens: 3_000_000, cost: 30 }, year: { tokens: 40_000_000, cost: 400 }, total: { tokens: 2_000_000_000, cost: 12_345.5 }, heatmap: [{ day: daysAgo(1), tokens: 900, cost: 2.5 }] }, colors?: Array<string | null>) {
  const openPage = vi.fn();
  const notice = vi.fn();
  const calls: Array<[string, unknown]> = [];
  const totals = { input: 10_000, output: 5_000, cached: 85_000, total: 100_000, cost: 0.25, noPrice: [], workMs: 3 * hour + 5 * 60_000, linesAdded: 120, linesRemoved: 7, limits: [fiveHour, credits] };
  const api = {
    ...waitParts,
    name: 'stats',
    useData: (name: string) => ({ limits: [fiveHourNow, { ...weekly, asOf: fiveHourNow.asOf }], summary, ranks })[name],
    call: async (action: string, input: unknown) => {
      calls.push([action, input]);
      return action === 'session' ? totals : {};
    },
    runCommand: async () => true,
    openPage,
    notice,
    setSetting,
    useSetting: (name: string) => (name === 'monthlyPlanFee' ? fee : colors),
    useSearchBox: () => () => {},
    ...controls,
  } as unknown as UiApi<typeof shared>;
  return { half: definition.setup(api), openPage, notice, calls };
}

test('the Stats summary is a Module of the summary area of the New Session page: each Limit, today and this week, and the heatmap, and a click opens the Stats page', () => {
  const { half, openPage } = setupHalf();
  const module = half.modules?.find((item) => item.place === 'new-session');
  expect([module?.id, module?.title]).toEqual(['summary', 'Stats']);
  const Summary = module?.component as (props: { sessionId: string | null }) => React.JSX.Element;
  render(<Summary sessionId={null} />);

  const five = screen.getByRole('group', { name: '5-hour limit' });
  expect(text(five)).toContain('60%');
  expect(text(five)).toContain(`Resets ${whenText(fiveHour.resetsAt, Date.now())}`);
  expect(text(five)).toContain(`Reaches the limit ${whenText(soon, Date.now())}`);
  expect(five.getAttribute('title')).toBe(`As of ${fullTime(fiveHourNow.asOf)}`);
  expect(text(screen.getByRole('group', { name: 'Weekly limit' }))).toContain('Forecast: 44% at the reset');
  expect(text(screen.getByRole('group', { name: 'Today' }))).toBe('Today40K tokens$0.40');
  expect(text(screen.getByRole('group', { name: 'This week' }))).toBe('This week1.3M tokens$12.50');
  expect(screen.getAllByTestId('heat-cell').filter((cell) => cell.getAttribute('data-tokens') !== '0')).toHaveLength(1);

  fireEvent.click(screen.getByRole('button', { name: 'Open the Stats page' }));
  expect(openPage).toHaveBeenCalledWith('stats.main');
});

test('/stats opens the Stats page, and /usage and /cost show a local notice with the Usage by token type, the Cost, the work time, the lines, and the Limit bars', async () => {
  const { half, openPage, notice, calls } = setupHalf();
  const run = (name: string, input = {}) => half.commands?.find((command) => command.name === name)?.run(input);

  await run('page');
  expect(openPage).toHaveBeenCalledWith('stats.main');

  await run('usage', { sessionId: 's-1' });
  await run('cost', { sessionId: 's-1' });
  expect(calls).toEqual([
    ['session', { sessionId: 's-1' }],
    ['session', { sessionId: 's-1' }],
  ]);
  const expected = [
    'Usage of this Session: 100K tokens (input 10K, output 5K, cache 85K)',
    'Cost at API prices: $0.25',
    'Work time: 3h 5m',
    'Lines: +120 −7',
    `5-hour limit: ██████░░░░ 60% (as of ${stamp(asOf)})`,
    `Usage credits: ███░░░░░░░ 25% (as of ${stamp(asOf)})`,
  ].join('\n');
  expect(notice.mock.calls).toEqual([[expected], [expected]]);

  await run('usage', {});
  expect(notice).toHaveBeenLastCalledWith('This Tab has no Session yet, so it has no usage.');
});

test('the Stats section of the Settings page has the Monthly plan fee in USD, empty by default, and a change or a clear writes the setting', () => {
  const setSetting = vi.fn();
  const { half } = setupHalf(undefined, setSetting);
  expect([half.settings?.title, half.settings?.names]).toEqual(['Stats', ['Monthly plan fee', ...Array.from({ length: 8 }, (_, index) => `Color of Model ${index + 1}`), 'Color of Other models']]);
  const Section = half.settings?.component as () => React.JSX.Element;
  render(<Section />);
  const box = screen.getByRole('textbox', { name: 'Monthly plan fee (USD)' }) as HTMLInputElement;
  expect(box.value).toBe('');

  fireEvent.change(box, { target: { value: '20' } });
  fireEvent.change(box, { target: { value: '-3' } });
  fireEvent.change(box, { target: { value: '' } });
  expect(setSetting.mock.calls).toEqual([
    ['monthlyPlanFee', 20],
    ['monthlyPlanFee', undefined],
  ]);
});

test('the Stats section has one color per model rank, with the model of that rank and "Other models"; a change writes the color of its rank, and Reset brings back the theme color', () => {
  const setSetting = vi.fn();
  const { half } = setupHalf(undefined, setSetting, undefined, ['#123456']);
  const Section = half.settings?.component as () => React.JSX.Element;
  render(<Section />);
  const colors = screen;
  expect([...document.querySelectorAll('input[type=color]')].map((input) => input.getAttribute('aria-label'))).toEqual([...Array.from({ length: 8 }, (_, index) => `Color of Model ${index + 1}`), 'Color of Other models']);
  expect(within(colors.getByRole('group', { name: 'Color of Model 2' })).getByText('Sonnet 5.5')).toBeTruthy();
  const input = (name: string): HTMLInputElement => within(colors.getByRole('group', { name })).getAllByLabelText(name).find((element) => element instanceof HTMLInputElement) as HTMLInputElement;
  expect(input('Color of Model 1').value).toBe('#123456');
  expect(colors.getAllByRole('button', { name: /^Reset/ }).map((button) => button.getAttribute('aria-label'))).toEqual(['Reset Color of Model 1']);

  fireEvent.change(input('Color of Model 3'), { target: { value: '#00ff00' } });
  fireEvent.click(colors.getByRole('button', { name: 'Reset Color of Model 1' }));
  expect(setSetting.mock.calls).toEqual([
    ['modelColors', ['#123456', null, '#00ff00']],
    ['modelColors', undefined],
  ]);
});

test('the settings schema takes only hex colors for the model colors', () => {
  const schema = shared.settings.modelColors;
  expect(schema.safeParse(['#f5733b', null, '#ABCDEF']).success).toBe(true);
  expect([schema.safeParse(['red']).success, schema.safeParse(['#12345']).success, schema.safeParse(['var(--model-1)']).success]).toEqual([false, false, false]);
});

test('the plan value shows the Cost of the month next to the monthly plan fee, and asks you to set the fee while it is empty', async () => {
  setup({ fee: 20 });
  await waitFor(() => expect(statText('Plan value')).toBe('Plan value$0.08this month at API prices. Plan fee $20.00'));
  cleanup();

  const { openSettings } = setup();
  await waitFor(() => expect(statText('Plan value')).toContain('Set the monthly plan fee'));
  fireEvent.click(within(screen.getByRole('group', { name: 'Plan value' })).getByRole('button', { name: 'Set the monthly plan fee' }));
  expect(openSettings).toHaveBeenCalledWith('stats');
});

test('each block of the Stats page shows a wait while its data loads and never "No data" before it, and a change of the range shows the wait over the old chart', async () => {
  let answer: (value: Sums) => void = () => {};
  const { setData } = setup({ fee: 20, sumsOf: () => new Promise<Sums>((resolve) => (answer = resolve)) as unknown as Sums, other: new Promise(() => {}) as unknown as Stats, initial: { limits: undefined, fill: undefined } });
  const waits = (region: string): string[] => within(screen.getByRole('region', { name: region })).queryAllByRole('status').map(text);
  expect(waits('Limits')).toEqual(['Reading the Limit readings…']);
  expect(text(screen.getByRole('region', { name: 'Limits' }))).not.toContain('No Limit reading yet.');
  expect(waits('Activity')).toEqual(['Reading…']);
  expect(waits('Usage and Cost')).toEqual(['Reading the usage…']);
  expect(waits('Totals')).toEqual(['Reading the totals…']);
  expect(text(screen.getByRole('region', { name: 'Totals' }))).not.toContain('No data');
  expect(waits('Words')).toEqual(['Counting the words…']);
  expect(waits('Other stats')).toEqual(['Reading the stats…']);
  await act(async () => answer(sums));
  expect(waits('Usage and Cost')).toEqual([]);
  expect(waits('Totals')).toEqual([]);
  fireEvent.change(usage().getByRole('combobox', { name: 'Range' }), { target: { value: 'all' } });
  expect(waits('Usage and Cost')).toEqual(['Reading the usage…']);
  expect(screen.getAllByTestId('bar').length).toBeGreaterThan(0);
  act(() => setData('limits', []));
  expect(waits('Limits')).toEqual([]);
  expect(text(screen.getByRole('region', { name: 'Limits' }))).toContain('No Limit reading yet.');
});

test('a failed read of the usage or the stats shows its error and ends the waits of its blocks', async () => {
  setup({ sumsOf: () => Promise.reject(new Error('made-up sums error')) as unknown as Sums, other: Promise.reject(new Error('made-up stats error')) as unknown as Stats });
  await act(async () => {});
  const alerts = screen.getAllByRole('alert').map(text);
  expect(alerts.some((item) => item.startsWith('The usage could not be read') || item.startsWith('The stats could not be read'))).toBe(true);
  for (const region of ['Usage and Cost', 'Totals', 'Other stats', 'Words']) expect(within(screen.getByRole('region', { name: region })).queryAllByRole('status')).toEqual([]);
});

test('the heatmap has one cell for each day of the last year, a column for each week from Monday, and a hover text with no use for an empty day', () => {
  render(<Heatmap days={[{ day: daysAgo(1), tokens: 900, cost: 2.5 }]} now={Date.now()} />);
  const cells = screen.getAllByTestId('heat-cell');
  expect(cells.length).toBeGreaterThan(364);
  expect(cells[0]?.getAttribute('aria-label')).toMatch(/^Mon .*: no use$/);
  expect(cells.at(-2)?.getAttribute('aria-label')).toBe(`${fullTime(daysAgo(1)).slice(0, -9)}: 900 tokens · $2.50`);
});

test('the shades of the heatmap split the days with use into four equal groups, so one huge day does not make each other day pale', () => {
  const tokens = [0, 0, 1, 2, 3, 4, 5, 6, 7, 1_000_000];
  const limits = shadeLimits(tokens);
  expect(tokens.map((value) => shadeOf(value, limits))).toEqual([-1, -1, 0, 0, 1, 1, 2, 2, 3, 3]);
  expect(shadeOf(5, shadeLimits([5]))).toBe(3);
});

test('a time of a Limit names its day and how far away it is', () => {
  const now = new Date(2026, 11, 22, 3, 0).getTime();
  const at = (date: number, hours: number, minutes = 0, seconds = 0): number => new Date(2026, 11, date, hours, minutes, seconds).getTime();
  expect(whenText(at(22, 3, 20), now)).toBe('today 03:20, in 20 min');
  expect(whenText(at(22, 8), now)).toBe('today 08:00, in 5 hours');
  expect(whenText(at(23, 2), now)).toBe('tomorrow 02:00, in 23 hours');
  expect(whenText(at(27, 1, 59, 59), now)).toBe('Sun 27 Dec 02:00, in 4 days');
});

test('two Projects with the same folder name also show the folder above it', () => {
  const nameOf = projectNames(['C:\\work\\demo', 'D:\\old\\demo', 'C:\\work\\notes', 'C:/work/other']);
  expect(['C:\\work\\demo', 'D:\\old\\demo', 'C:\\work\\notes', 'C:/work/other'].map(nameOf)).toEqual(['work\\demo', 'old\\demo', 'notes', 'other']);
});

test('the page waits for the last choices and then asks one time, for their range', async () => {
  const { calls, setData } = setup({ initial: { lastChoices: undefined } });
  expect(calls).toEqual([]);
  act(() => setData('lastChoices', { ...defaultChoices, range: 'all' }));
  await waitFor(() => expect(screen.getAllByTestId('bar').length).toBeGreaterThan(0));
  expect(calls.filter(([action]) => action === 'sums')).toEqual([['sums', expect.objectContaining({ from: 0 })]]);
});

const laptop: Pc = { deviceId: 'laptop', name: 'travel-laptop', online: true, here: false, color: '#3fb68b' };
const tower: Pc = { deviceId: 'tower', name: 'old-tower', online: false, here: false, color: '#e0a43a' };

const sumsOfPc = (tokens: number): Sums => ({ buckets: [{ start: daysAgo(0), stack: 'claude-opus-5-5', tokens, cost: tokens / 1000 }], projects: [], sessions: [], noPrice: [] });

const ok = (device: Pc, value: unknown): PeerAnswer<unknown> => ({ device: device.deviceId, name: device.name, state: 'ok', value, late: false, at: Date.now() });
const off = (device: Pc, last: { value: unknown; at: number } | null): PeerAnswer<unknown> => ({ device: device.deviceId, name: device.name, state: 'missing', off: true, text: `${device.name} is offline`, last });

const peersOf = (picked: string[] | undefined, lastOfTower: Sums | null): Peers => ({
  pcs: [desk, laptop, tower],
  ...(picked === undefined ? {} : { picked }),
  answer: (device, action) => (action !== 'sums' ? null : device === 'laptop' ? ok(laptop, sumsOfPc(200)) : off(tower, lastOfTower === null ? null : { value: lastOfTower, at: daysAgo(0) - hour })),
});

const tokensShown = (): string => text(usage().getByText('Tokens', { selector: 'dt' }).nextElementSibling);
const linesShown = (): string[] => screen.queryAllByTestId('line').map(text);
const sourceShown = (): string => text(usage().getByText(/^Usage and Cost come from/));

test('one, two, and all of three PCs: the sums follow the picked Devices, and a PC that is off adds its last known numbers and a line', async () => {
  const own = () => sumsOfPc(100);
  setup({ sumsOf: own, peers: peersOf(undefined, sumsOfPc(4000)) });
  await waitFor(() => expect(tokensShown()).toBe('4.3K'));
  expect(sourceShown()).toBe('Usage and Cost come from the transcripts on all your PCs.');
  expect(linesShown()).toEqual(['old-tower is offline: numbers known']);
  cleanup();
  setup({ sumsOf: own, peers: peersOf(['desk', 'laptop'], sumsOfPc(4000)) });
  await waitFor(() => expect(tokensShown()).toBe('300'));
  expect(sourceShown()).toBe('Usage and Cost come from the transcripts on this PC and travel-laptop.');
  expect(linesShown()).toEqual([]);
  cleanup();
  const { calls } = setup({ sumsOf: own, peers: peersOf(['laptop'], null) });
  await waitFor(() => expect(tokensShown()).toBe('200'));
  expect(calls.filter(([action]) => action === 'sums')).toEqual([]);
});

test('a phone in another time zone asks the PC for the days of the PC, and the chart shows them', async () => {
  const gap = -10 * hour;
  const there = new Date(Date.now() - gap);
  const midnight = (back: number): number => new Date(there.getFullYear(), there.getMonth(), there.getDate() - back).getTime();
  const use = { tokens: 100, cost: 1 };
  const { calls } = setup({ state: { ...defaultChoices, range: '7d' }, summary: { today: use, week: use, month: use, year: use, total: use, heatmap: [{ day: midnight(0) + gap, ...use }] }, sumsOf: () => ({ buckets: [2, 1, 0].map((back) => ({ start: midnight(back) + gap, stack: 'claude-opus-5-5', tokens: 100, cost: 1 })), projects: [], sessions: [], noPrice: [] }) });
  await waitFor(() => expect(usage().getAllByTestId('bar')).toHaveLength(3));
  expect(calls.filter(([action]) => action !== 'remember').map(([, input]) => (input as { to: number }).to)).toEqual(Array.from({ length: 3 }, () => midnight(-1) + gap));
  expect(usage().getAllByTestId('slot')).toHaveLength(7);
});

test('a picked PC that is off with no last known numbers has a line, and alone it shows no numbers in place of no use', async () => {
  setup({ sumsOf: () => sumsOfPc(100), peers: peersOf(undefined, null) });
  await waitFor(() => expect(tokensShown()).toBe('300'));
  expect(linesShown()).toEqual(['old-tower is offline: numbers missing']);
  cleanup();
  setup({ peers: peersOf(['tower'], null) });
  await waitFor(() => expect(tokensShown()).toBe('–'));
  expect(usage().getByText('No numbers')).toBeTruthy();
  expect(usage().queryByText('No use in this range')).toBeNull();
});

test('a PC that stops the share of its stats, or gives it again, changes the sums at once', async () => {
  let shares = true;
  const refused: PeerAnswer<unknown> = { device: 'laptop', name: 'travel-laptop', state: 'missing', off: false, text: 'travel-laptop does not share Stats with this Device.', last: null };
  const { setData } = setup({ sumsOf: () => sumsOfPc(100), peers: { pcs: [desk, laptop], turn: () => Number(shares), answer: (_device, action) => (!shares ? refused : action === 'sums' ? ok(laptop, sumsOfPc(200)) : null) } });
  await waitFor(() => expect(tokensShown()).toBe('300'));
  for (const [now, tokens] of [[false, '100'], [true, '300']] as const) {
    shares = now;
    act(() => setData('limits', now ? [weekly] : [fiveHour]));
    await waitFor(() => expect(tokensShown()).toBe(tokens));
  }
});

test('By Device gives each picked PC its own part of the bar in its color, and it shows only with more than one PC', async () => {
  const { calls } = setup({ sumsOf: () => sumsOfPc(100), peers: peersOf(undefined, sumsOfPc(4000)) });
  await waitFor(() => expect(tokensShown()).toBe('4.3K'));
  fireEvent.change(usage().getByRole('combobox', { name: 'Stack by' }), { target: { value: 'device' } });
  await waitFor(() => expect([...document.querySelectorAll('[aria-label="Legend"] li')].map(text)).toEqual(['desk-pc', 'travel-laptop', 'old-tower']));
  expect([...(usage().getAllByTestId('bar').at(-1)?.children ?? [])].map((part) => [(part as HTMLElement).style.flexGrow, (part as HTMLElement).style.backgroundColor])).toEqual([
    ['100', 'rgb(91, 141, 239)'],
    ['200', 'rgb(63, 182, 139)'],
    ['4000', 'rgb(224, 164, 58)'],
  ]);
  expect(calls.filter(([action]) => action === 'sums').map(([, input]) => (input as { stackBy: string }).stackBy)).toEqual(['model']);
  cleanup();
  setup({ state: { ...defaultChoices, stackBy: 'device' } });
  await waitFor(() => expect(valueOf('Stack by')).toBe('model'));
  expect(usage().queryByRole('option', { name: 'By Device' })).toBeNull();
});
