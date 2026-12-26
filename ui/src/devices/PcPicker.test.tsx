import { useState } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { keyMap } from '@harness/protocol/keys';
import type { DevicesView, DeviceView } from '@harness/protocol/devices';
import type { PcChoice } from '@harness/extension-api';
import { KeyMap } from '../keys.tsx';
import { DevicesProvider, PanelPcs, pcsOf } from './DeviceMark.tsx';
import { PcChoiceRows, PcFilter } from './PcPicker.tsx';

afterEach(cleanup);

const id = (end: string): string => `0b000000-0000-4000-8000-0000000000${end}`;

const device = (end: string, name: string, color: string, online = true): DeviceView => ({ deviceId: id(end), name, icon: 'laptop', color, kind: 'pc', state: 'trusted', online }) as DeviceView;

const viewOf = (devices: DeviceView[]): DevicesView => ({ self: { deviceId: id('dd'), name: 'desk-pc', icon: 'tower', color: '#5b8def', kind: 'pc', origin: null }, link: { state: 'on' }, devices }) as unknown as DevicesView;

const three = viewOf([device('aa', 'travel-laptop', '#3fb68b'), device('bb', 'old-tower', '#5b8def', false)]);

function Place({ view }: { view: DevicesView }) {
  const [value, setValue] = useState<string[] | undefined>(undefined);
  return (
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <DevicesProvider view={view}>
        <PcFilter value={value} onChange={setValue} />
        <output>{JSON.stringify(value ?? 'all')}</output>
      </DevicesProvider>
    </KeyMap>
  );
}

const stored = (): unknown => JSON.parse(document.querySelector('output')?.textContent ?? '');

const button = (): string | null => screen.getByRole('button', { expanded: true }).textContent;

test('one, two, and all of three PCs: a click keeps the menu open, Only picks one and gives the focus to its row, and the last one stays on', () => {
  render(<Place view={three} />);
  fireEvent.click(screen.getByRole('button', { name: 'Devices: All Devices' }));
  const menu = within(screen.getByRole('menu', { name: 'Devices' }));
  const row = (name: RegExp) => menu.getByRole('menuitemcheckbox', { name });
  expect(menu.getAllByRole('menuitemcheckbox').map((item) => item.getAttribute('aria-checked'))).toEqual(['true', 'true', 'true', 'true']);
  expect(menu.getByText('offline')).toBeTruthy();
  fireEvent.click(row(/travel-laptop/));
  expect(stored()).toEqual([id('dd'), id('bb')]);
  expect(button()).toBe('2 Devices');
  expect(row(/All Devices/).getAttribute('aria-checked')).toBe('false');
  menu.getByRole('button', { name: 'Only travel-laptop' }).focus();
  fireEvent.click(menu.getByRole('button', { name: 'Only travel-laptop' }));
  expect(stored()).toEqual([id('aa')]);
  expect(document.activeElement).toBe(row(/travel-laptop/));
  expect(button()).toBe('travel-laptop');
  fireEvent.click(row(/travel-laptop/));
  expect(stored()).toEqual([id('aa')]);
  fireEvent.click(row(/All Devices/));
  expect(stored()).toBe('all');
});

test('with one PC there is no choice', () => {
  render(<Place view={viewOf([])} />);
  expect(screen.queryByRole('button')).toBeNull();
});

test('the home PC is the first one, the others go by name, and two PCs with the same color get two colors', () => {
  const peers = three.devices.map(({ deviceId, name, online }) => ({ deviceId, name, online }));
  const pcs = pcsOf(three, peers);
  expect(pcs.map((pc) => [pc.name, pc.here])).toEqual([
    ['desk-pc', true],
    ['old-tower', false],
    ['travel-laptop', false],
  ]);
  expect([pcs[0]?.color, pcs[2]?.color]).toEqual(['#5b8def', '#3fb68b']);
  expect(new Set(pcs.map((pc) => pc.color)).size).toBe(3);
});

function Panel({ kept, session }: { kept: Record<string, string[] | undefined>; session: string }) {
  const [, again] = useState(0);
  const choiceOf = (name: string): PcChoice => ({
    base: 'session',
    value: () => kept[name],
    useValue: () => kept[name],
    onChange: (pcs) => {
      kept[name] = pcs;
      again((count) => count + 1);
    },
  });
  const choices = [choiceOf('cpu'), choiceOf('memory')];
  return (
    <DevicesProvider view={three}>
      <PanelPcs session={session}>{choices[0] !== undefined && <PcChoiceRows choice={choices[0]} whole={{ name: 'status line', choices }} />}</PanelPcs>
    </DevicesProvider>
  );
}

test('a Module of the status line follows the PC of the Session at first, and one click gives its choice to the whole panel', () => {
  const kept: Record<string, string[] | undefined> = {};
  render(<Panel kept={kept} session={id('aa')} />);
  const checked = () => screen.getAllByRole('menuitemcheckbox').filter((row) => row.getAttribute('aria-checked') === 'true').map((row) => row.textContent);
  const whole = () => screen.getByRole('menuitem', { name: 'Use for the whole status line' });
  expect(checked()).toEqual(['PC of the Sessiontravel-laptop']);
  expect(whole().getAttribute('aria-disabled')).toBe('true');

  fireEvent.click(screen.getByRole('menuitemcheckbox', { name: /desk-pc/ }));
  expect(kept).toEqual({ cpu: [id('dd')] });
  expect(checked()).toEqual(['desk-pc']);
  fireEvent.click(whole());
  expect(kept).toEqual({ cpu: [id('dd')], memory: [id('dd')] });
  expect(whole().getAttribute('aria-disabled')).toBe('true');

  fireEvent.click(screen.getByRole('menuitemcheckbox', { name: /All Devices/ }));
  expect(kept['cpu']).toEqual(['all']);
  fireEvent.click(screen.getByRole('menuitemcheckbox', { name: /PC of the Session/ }));
  expect(kept).toEqual({ cpu: undefined, memory: [id('dd')] });
});
