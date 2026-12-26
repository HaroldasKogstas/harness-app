import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { pickedPcs, type FitPcsProps, type FitRowProps, type FitTextProps, type ModuleProps, type ModuleSpec, type Pc, type PcBase, type PeerAnswer, type RailPartSpec, type UiApi } from '@harness/extension-api';
import type { PulseView, shared } from './shared.ts';
import definition from './ui.tsx';

afterEach(cleanup);

const pc = (deviceId: string, here = false): Pc => ({ deviceId, name: deviceId, online: true, here, color: '#5b8def' });

const pulse = (rate: number, busy: number, label?: string): PulseView => ({ step: 250, end: Date.now(), rates: Array.from({ length: 120 }, () => rate), marks: [], spans: label === undefined ? [] : [{ from: 0, to: null, label }], busy });

const ok = (device: string, rate: number, busy: number, late = false): PeerAnswer<PulseView> => ({ device, name: device, state: 'ok', late, value: pulse(rate, busy), at: Date.now() });

const missing = (device: string, text: string): PeerAnswer<PulseView> => ({ device, name: device, state: 'missing', off: text.endsWith('offline'), text });

function part(pcs: readonly Pc[]) {
  const now: { data: Record<string, PulseView>; answers: Array<PeerAnswer<PulseView>>; settings: Record<string, unknown> } = { data: { pulse: pulse(10, 1, 'Bash'), all: pulse(30, 2) }, answers: [], settings: {} };
  const asked = vi.fn();
  const api = {
    name: 'pulse-line',
    useData: (data: string, key?: string | null) => (key === null ? undefined : now.data[data]),
    usePcPick: (value: readonly string[] | undefined, base?: PcBase) => pickedPcs(pcs, value, base === undefined ? {} : { base }),
    usePeerData(_data: string, peers: readonly Pc[]) {
      asked(peers.map((peer) => peer.deviceId));
      return now.answers.filter((answer) => peers.some((peer) => peer.deviceId === answer.device));
    },
    useSetting: (name: string) => now.settings[name],
    getSetting: (name: string) => now.settings[name],
    setSetting: (name: string, value: unknown) => (now.settings = { ...now.settings, [name]: value }),
    openSettings: () => undefined,
    DeviceIcon: ({ device }: { device: string }) => <i data-icon={device} />,
    FitText: ({ forms }: FitTextProps) => <span>{forms[0]}</span>,
    FitRow: ({ label, forms }: FitRowProps) => <span>{[label, ` ${forms[0]?.trim()}`]}</span>,
    FitPcs: ({ label, items }: FitPcsProps) => <span>{[label, ` ${items.map((item) => `${item.pc.name} ${item.forms[0]?.trim()}`).join(', ')}`]}</span>,
  } as unknown as UiApi<typeof shared>;
  const half = definition.setup(api);
  const spec = half.railParts?.[0] as RailPartSpec;
  const line = half.modules?.find((module) => module.id === 'pulse-all') as ModuleSpec;
  const Part = spec.component as (props: ModuleProps) => React.JSX.Element;
  const { container, rerender } = render(<Part sessionId="s1" />);
  const shows = () => {
    rerender(<Part sessionId="s1" />);
    const legend = container.firstElementChild?.firstElementChild as HTMLElement;
    return { rows: [...legend.children].map((row) => `${row.querySelector('[data-icon]') === null ? '' : '* '}${row.textContent}`), asked: asked.mock.calls.at(-1)?.[0] as string[] };
  };
  const item = (id: string) => spec.menu?.({ sessionId: 's1' }).find((entry) => entry.id === id);
  return { now, pcs: spec.pcs, shows, item, line };
}

test('the Pulse rail part with three PCs: all, two, one, one that is off, one that comes back, and one with an older Harness', () => {
  const { now, pcs, shows, item } = part([pc('desk', true), pc('laptop'), pc('tower')]);
  now.answers = [{ device: 'laptop', name: 'laptop', state: 'asking' }, ok('tower', 56, 0)];
  expect(shows()).toEqual({ rows: ['This Session · Bash10 tok/s', '* desk · 2 busy30 tok/s', '* laptop…', '* tower56 tok/s'], asked: ['laptop', 'tower'] });
  expect(item('allColor')?.off).toBe('Each line has the color of its Device');

  now.answers = [ok('laptop', 34, 1), ok('tower', 56, 0, true)];
  expect(shows().rows.slice(1)).toEqual(['* desk · 2 busy30 tok/s', '* laptop · 1 busy34 tok/s', '* tower…']);

  pcs?.onChange(['desk', 'tower']);
  now.answers = [ok('laptop', 34, 1), ok('tower', 56, 0)];
  expect(shows()).toEqual({ rows: ['This Session · Bash10 tok/s', '* desk · 2 busy30 tok/s', '* tower56 tok/s'], asked: ['tower'] });

  pcs?.onChange(['laptop']);
  expect(shows()).toEqual({ rows: ['This Session · Bash10 tok/s', 'All Sessions · 1 busy34 tok/s'], asked: ['laptop'] });
  expect(item('allColor')?.off).toBeUndefined();

  now.answers = [missing('laptop', 'laptop is offline'), ok('tower', 56, 0)];
  expect(shows().rows).toEqual(['This Session · Bash10 tok/s', 'laptop is offline']);

  pcs?.onChange(undefined);
  expect(shows().rows).toEqual(['This Session · Bash10 tok/s', '* desk · 2 busy30 tok/s', '* tower56 tok/s', 'laptop is offline']);

  now.answers = [missing('laptop', 'laptop is offline'), missing('tower', 'tower runs an older Harness. Update it there.')];
  expect(shows().rows).toEqual(['This Session · Bash10 tok/s', 'All Sessions · 2 busy30 tok/s', 'laptop is offline', 'tower runs an older Harness. Update it there.']);

  now.answers = [ok('laptop', 78, 3), missing('tower', 'tower is offline')];
  expect(shows().rows).toEqual(['This Session · Bash10 tok/s', '* desk · 2 busy30 tok/s', '* laptop · 3 busy78 tok/s', 'tower is offline']);
});

test('the Pulse rail part asks another PC for nothing while All Sessions is off, and then the Devices entry says why it is off', () => {
  const { now, pcs, shows } = part([pc('desk', true), pc('laptop')]);
  now.answers = [ok('laptop', 34, 1)];
  expect(shows().asked).toEqual(['laptop']);
  expect(pcs?.off?.()).toBeUndefined();
  now.settings = { lines: 'session' };
  expect(shows()).toEqual({ rows: ['This Session · Bash10 tok/s'], asked: [] });
  expect(pcs?.off?.()).toBe('Show All Sessions first');
  now.settings = { lines: 'all' };
  expect(shows()).toEqual({ rows: ['* desk · 2 busy30 tok/s', '* laptop · 1 busy34 tok/s'], asked: ['laptop'] });
  expect(within(document.body).queryByText('This Session')).toBeNull();
  expect(screen.getByTestId('pulse-chart')).toBeTruthy();
});

test('the Pulse line of all Sessions shows the PC of the Session first, and one line for each PC that you pick', () => {
  const { now, line } = part([pc('desk', true), pc('laptop')]);
  cleanup();
  const Line = line.component as (props: ModuleProps) => React.JSX.Element;
  const { container, rerender } = render(<Line sessionId="s1" />);
  const text = (): string | null | undefined => {
    rerender(<Line sessionId="s1" />);
    return container.querySelector('[data-hover]')?.firstElementChild?.textContent;
  };
  now.answers = [ok('laptop', 34, 1)];
  expect(text()).toBe('Pulse · all · 2 busy 30 tok/s');
  line.pcs?.onChange(['all']);
  expect(text()).toBe('Pulse · all · 3 busy desk 30 tok/s, laptop 34 tok/s');
  line.pcs?.onChange(['laptop']);
  expect(text()).toBe('Pulse · all · 1 busy laptop 34 tok/s');
  now.answers = [missing('laptop', 'laptop is offline')];
  expect(text()).toBe('Pulse · all laptop —');
  expect(container.querySelector('[data-hover]')?.getAttribute('data-hover')).toContain('laptop is offline');
  expect(now.settings['pcs']).toBeUndefined();
});
