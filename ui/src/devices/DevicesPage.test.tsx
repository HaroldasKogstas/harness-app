import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { sharesFor, type DevicesView, type RemoteWindowView } from '@harness/protocol/devices';
import { keyMap } from '@harness/protocol/keys';
import { KeyMap, PagePart } from '../keys.tsx';
import { DevicesPage, NameField } from './DevicesPage.tsx';
import { DeviceSettings } from './DeviceSettings.tsx';
import { SettingsFilter, SettingWords } from '../SettingRow.tsx';
import { deviceSettingWords } from './shares.ts';

afterEach(cleanup);

const self = { deviceId: 'desk', name: 'desk-pc', icon: 'tower', color: null, kind: 'pc' as const, origin: null };
const view: DevicesView = { self, devices: [], link: { state: 'on', enabled: true, origin: 'https://desk-pc.demo-net.ts.net:47811', error: null }, offer: null, tailnet: { installed: true, running: true, https: true, problem: null, peers: [] } } as unknown as DevicesView;
const remote: RemoteWindowView = { device: { deviceId: 'desk', name: 'desk-pc', icon: 'tower', color: null, kind: 'pc' }, viewer: 'phone', via: null, phone: true, shares: sharesFor('phone', {}, null) } as unknown as RemoteWindowView;

const show = (away: boolean): void => {
  const state = { view, peers: {}, remote: away ? remote : null };
  const request = async (): Promise<void> => {};
  render(
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <PagePart>
        <DevicesPage state={state} shares={{}} ownColor={null} send={() => {}} request={request} onSettings={() => {}} />
        <DeviceSettings state={state} shares={{}} ownColor={null} promptsFromDevices alertsFromDevices send={() => {}} request={request} onPrompts={() => {}} onAlerts={() => {}} onOpenPage={() => {}} />
      </PagePart>
    </KeyMap>,
  );
};

test('a word in the filter of the Settings shows only the rows of the Devices section that it names, and the name of a part shows its rows', () => {
  const found = (filter: string): Array<string | null> => {
    cleanup();
    render(
      <SettingsFilter value={filter}>
        <SettingWords value={deviceSettingWords}>
          <DeviceSettings state={{ view, peers: {}, remote: null }} shares={{}} ownColor={null} promptsFromDevices alertsFromDevices send={() => {}} request={async () => {}} onPrompts={() => {}} onAlerts={() => {}} onOpenPage={() => {}} ownView={{}} onOwnView={() => {}} onSync={() => {}} />
        </SettingWords>
      </SettingsFilter>,
    );
    return [...document.querySelectorAll('[data-changed]')].map((row) => row.getAttribute('aria-label'));
  };
  expect(found('zoom')).toEqual(['Zoom']);
  expect(found('terminal')).toEqual(['Terminal']);
  expect(found('own view')).toEqual(['Panels and status line', 'Look and animations', 'Zoom', 'Sidebar and lists', 'Chat view', 'Git page view']);
  expect(found('shares')).toHaveLength(12);
  expect(found('').length).toBeGreaterThan(25);
});

const editors = (place: HTMLElement): number => within(place).queryAllByRole('textbox', { name: 'Device name' }).length + within(place).queryAllByRole('button', { name: 'Pick the icon and the color of this Device' }).length;

test('a window of another Device shows the name and the icon of the PC as they are, because only the PC itself can change them', () => {
  show(true);
  expect(within(screen.getByTestId('this-device')).getByText('desk-pc')).toBeTruthy();
  expect([editors(screen.getByTestId('this-device')), editors(screen.getByTestId('device-settings'))]).toEqual([0, 0]);
  cleanup();
  show(false);
  expect([editors(screen.getByTestId('this-device')), editors(screen.getByTestId('device-settings'))]).toEqual([2, 2]);
});

test('a Device that waits for your yes shows the name of the PC that paired it, not its ID', () => {
  const device = { origin: null, online: true, lastSeen: null, version: null, addedAt: 1, addedBy: null, shares: sharesFor('pc', {}, null), custom: {}, sessions: 0, trustsThis: true, color: '#5b8def' };
  const devices = [{ ...device, deviceId: 'laptop', name: 'travel-laptop', icon: 'laptop', kind: 'pc', state: 'trusted' }, { ...device, deviceId: 'phone', name: 'pocket-phone', icon: 'phone', kind: 'phone', state: 'pending', addedBy: 'laptop' }];
  render(
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <PagePart>
        <DevicesPage state={{ view: { ...view, devices } as DevicesView, peers: {}, remote: null }} shares={{}} ownColor={null} send={() => {}} request={async () => {}} onSettings={() => {}} />
      </PagePart>
    </KeyMap>,
  );
  expect(screen.getByRole('article', { name: 'pocket-phone' }).textContent).toContain('travel-laptop paired it. It has no access until you approve it here.');
});

test('Esc in the name field of a Device keeps the old name, and Enter saves the new one', () => {
  const names: string[] = [];
  render(<NameField name="travel-laptop" onName={(name) => names.push(name)} className="" />);
  const type = (key: string): void => {
    const field = screen.getByRole('textbox', { name: 'Device name' });
    field.focus();
    fireEvent.change(field, { target: { value: 'kitchen-laptop' } });
    fireEvent.keyDown(field, { key });
  };
  type('Escape');
  expect(names).toEqual([]);
  type('Enter');
  expect(names).toEqual(['kitchen-laptop']);
});
