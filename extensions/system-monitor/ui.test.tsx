import { act, cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { pickedPcs, type FitPcsProps, type FitRowProps, type ModuleProps, type ModuleSpec, type Pc, type PcBase, type PeerAnswer, type SystemState, type UiApi } from '@harness/extension-api';
import type { shared } from './shared.ts';
import definition from './ui.tsx';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const gib = 1024 ** 3;

const pc = (deviceId: string, here = false): Pc => ({ deviceId, name: deviceId, online: true, here, color: '#5b8def' });

const cpu = (t: number, use: number): SystemState => ({ error: null, sample: { t, interval: 1000, cpu: { use, logical: 2 } } });

function monitor(part: string, pcs: readonly Pc[] = [pc('desk', true)], place: 'rail' | 'bottom' = 'rail') {
  const now: { home: unknown; answers: Array<PeerAnswer<SystemState>>; settings: Record<string, unknown>; session: string | null } = { home: undefined, answers: [], settings: {}, session: null };
  const call = vi.fn(() => new Promise(() => {}));
  const api = {
    name: 'system-monitor',
    useData: (_data: string, key: string | null) => (key === null ? undefined : now.home),
    usePcPick: (value: readonly string[] | undefined, base?: PcBase) => pickedPcs(pcs, value, { ...(base === undefined ? {} : { base }), session: now.session }),
    usePeerData: (_data: string, peers: readonly Pc[]) => now.answers.filter((answer) => peers.some((peer) => peer.deviceId === answer.device)),
    useSetting: (name: string) => now.settings[name],
    getSetting: (name: string) => now.settings[name],
    setSetting: (name: string, value: unknown) => (now.settings = { ...now.settings, [name]: value }),
    call,
    Wait: ({ text }: { text: string }) => <p role="status">{text}</p>,
    DeviceIcon: ({ device }: { device: string }) => <i data-icon={device} />,
    FitRow: ({ label, forms }: FitRowProps) => <span>{place === 'rail' ? label : `${label} ${forms[0]?.trim()}`}</span>,
    FitPcs: ({ label, items }: FitPcsProps) => <span>{`${label} ${items.map((item) => `${item.pc.name} ${item.forms[0]?.trim()}`).join(', ')}`}</span>,
    openSettings: () => undefined,
  } as unknown as UiApi<typeof shared>;
  const module = definition.setup(api).modules?.find((item) => item.id === (place === 'rail' ? `${part}-panel` : part)) as ModuleSpec;
  const Panel = module.component as (props: ModuleProps) => React.JSX.Element;
  const Header = (module.header ?? (() => null)) as (props: ModuleProps) => React.JSX.Element;
  const both = () => (
    <>
      <header>
        <Header sessionId={null} open={false} />
      </header>
      <Panel sessionId={null} />
    </>
  );
  const { rerender } = render(both());
  return { now, call, module, again: () => rerender(both()) };
}

test('a system Module keeps its last numbers while the engine server starts again, and shows the error when the sampler fails', () => {
  const { now, again } = monitor('memory');
  expect(screen.getByRole('status').textContent).toBe('Reading the PC…');

  now.home = { error: null, sample: { t: 1000, memory: { used: 12 * gib, total: 32 * gib, available: 20 * gib } } };
  again();
  expect(screen.getByText('12.0 / 32.0 GB')).toBeTruthy();

  for (const gap of [undefined, { error: null, sample: null }]) {
    now.home = gap;
    again();
    expect(screen.getByText('12.0 / 32.0 GB')).toBeTruthy();
  }

  now.home = { error: 'The sampler ended', sample: null };
  again();
  expect(screen.getByText('The sampler ended')).toBeTruthy();
});

test('a system Module with three PCs: all, two, one, one that is off, one that comes back, and one with an older Harness', () => {
  const { now, module, again } = monitor('cpu', [pc('desk', true), pc('laptop'), pc('tower')]);
  const ok = (device: string, use: number, at = Date.now()): PeerAnswer<SystemState> => ({ device, name: device, state: 'ok', late: false, value: cpu(at, use), at });
  const missing = (device: string, text: string): PeerAnswer<SystemState> => ({ device, name: device, state: 'missing', off: text.endsWith('offline'), text });
  const shows = () => {
    again();
    const panel = screen.getByTestId('system-cpu-panel');
    return {
      values: [...panel.querySelectorAll('[data-pc]')].map((item) => [...item.children].slice(0, 2).map((line) => line.textContent).join(' ')),
      charts: within(panel).queryAllByRole('img').map((item) => item.getAttribute('aria-label')),
      open: within(panel).queryAllByRole('button', { expanded: true }).length,
      lines: [...panel.querySelectorAll('p')].map((item) => item.textContent),
      folded: screen.getByRole('banner').textContent,
    };
  };
  now.home = cpu(1000, 12);
  now.answers = [{ device: 'laptop', name: 'laptop', state: 'asking' }, ok('tower', 56)];
  expect(shows()).toEqual({ values: ['desk 12%', 'laptop …', 'tower 56%'], charts: ['CPU history of each PC'], open: 1, lines: [], folded: '12%56%' });

  now.answers = [ok('laptop', 34), ok('tower', 56)];
  expect(shows().values).toEqual(['desk 12%', 'laptop 34%', 'tower 56%']);

  module.pcs?.onChange(['desk', 'tower']);
  expect(shows()).toMatchObject({ values: ['desk 12%', 'tower 56%'], charts: ['CPU history of each PC'], folded: '12%56%' });

  module.pcs?.onChange(['laptop']);
  expect(shows()).toMatchObject({ values: [], charts: ['CPU history'], folded: '34%' });
  expect(screen.queryByText('12%')).toBeNull();

  now.answers = [missing('laptop', 'laptop is offline'), ok('tower', 56)];
  expect(shows()).toEqual({ values: [], charts: [], open: 0, lines: ['laptop is offline'], folded: '' });

  module.pcs?.onChange(undefined);
  expect(now.settings['rail']).toBeUndefined();
  expect(shows()).toMatchObject({ values: ['desk 12%', 'tower 56%'], lines: ['laptop is offline'], folded: '12%56%' });

  now.answers = [missing('laptop', 'laptop is offline'), missing('tower', 'tower runs an older Harness. Update it there.')];
  expect(shows()).toMatchObject({ values: [], charts: ['CPU history'], lines: ['laptop is offline', 'tower runs an older Harness. Update it there.'], folded: '12%' });

  now.answers = [ok('laptop', 78, Date.now() + 1), missing('tower', 'tower is offline')];
  expect(shows()).toMatchObject({ values: ['desk 12%', 'laptop 78%'], lines: ['tower is offline'], folded: '12%78%' });
});

test('a Module asks each PC one time for its history, and again only after a hole in its samples', async () => {
  vi.useFakeTimers({ now: 1_000_000 });
  const { now, call, again } = monitor('cpu', [pc('desk', true), pc('laptop')]);
  const step = async (ms: number, t: number): Promise<number> => {
    await act(() => vi.advanceTimersByTimeAsync(ms));
    now.home = cpu(t, 10);
    now.answers = [{ device: 'laptop', name: 'laptop', state: 'ok', late: false, value: cpu(t + 7000, 20), at: Date.now() }];
    again();
    return call.mock.calls.length;
  };
  expect(await step(0, 1_000_000)).toBe(2);
  expect(call.mock.calls).toEqual([
    ['history', { keys: ['cpu'], range: 60_000, points: 300 }, {}],
    ['history', { keys: ['cpu'], range: 60_000, points: 300 }, { device: 'laptop' }],
  ]);
  for (let second = 1; second <= 8; second++) expect(await step(1000, 1_000_000 + second * 1000)).toBe(2);
  expect(await step(20_000, 1_028_000)).toBe(4);
  expect(await step(1000, 1_029_000)).toBe(4);
});

test('a status line Module shows the PC of the Session, one PC, or all PCs, and says which PC gives a number', () => {
  const { now, module, again } = monitor('cpu', [pc('desk', true), pc('laptop')], 'bottom');
  now.home = cpu(1000, 12);
  now.answers = [{ device: 'laptop', name: 'laptop', state: 'ok', late: false, value: cpu(1000, 34), at: Date.now() }];
  const tile = () => {
    again();
    const box = screen.getByTestId('system-cpu');
    return [box.firstElementChild?.textContent, box.dataset['hover']?.split('\n')];
  };
  const entry = (id: string) => module.menu?.({ sessionId: null }).find((item) => item.id === id);
  expect(tile()).toEqual(['CPU 12%', ['CPU', 'Use 12%', 'Processes — · Threads — · Handles —', 'Up time —']]);

  now.session = 'laptop';
  expect(tile()[0]).toBe('CPU laptop 34%');
  module.pcs?.onChange(['desk']);
  expect(tile()[0]).toBe('CPU desk 12%');
  now.session = 'desk';
  expect(tile()[0]).toBe('CPU 12%');

  module.pcs?.onChange(['all']);
  expect(tile()).toEqual(['CPU desk 12%, laptop 34%', ['CPU', 'desk: 12%', 'laptop: 34%']]);
  expect(entry('color')).toMatchObject({ off: 'Each line has the color of its Device' });

  now.answers = [{ device: 'laptop', name: 'laptop', state: 'missing', off: true, text: 'laptop is offline' }];
  expect(tile()).toMatchObject(['CPU desk 12%', { 0: 'desk', 5: 'laptop is offline' }]);
  module.pcs?.onChange(['laptop']);
  expect(tile()).toEqual(['CPU laptop —', ['CPU', 'laptop is offline']]);
  expect(entry('color')).not.toHaveProperty('off');
});
