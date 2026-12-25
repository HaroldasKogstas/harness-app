import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { keyMap } from '@harness/protocol/keys';
import { KeyMap } from '../keys.tsx';
import { CopySettingsDialog, type SettingsCopy } from './CopySettings.tsx';

afterEach(cleanup);

test('the dialog starts with the view groups off and writes the verb for one setting in the singular', async () => {
  const copy: SettingsCopy = {
    receive: () => {},
    read: async (deviceId) => ({ type: 'device-settings', id: 1, preview: { device: deviceId, version: '0.6.0', groups: [{ group: 'sidebar', name: 'Sidebar and lists', changes: [{ id: 'sessionsPerProject', name: 'Sessions per Project', here: '10', there: '7' }] }], dropped: 0 }, undo: null, error: null }),
    apply: async () => ({ type: 'device-settings-done', id: 2, changed: 1, undo: 1, restart: false, error: null }),
    undo: async () => ({ type: 'device-settings-done', id: 3, changed: 1, undo: null, restart: false, error: null }),
  };
  render(
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <CopySettingsDialog device={{ deviceId: 'desk', name: 'desk-pc' }} copy={copy} onClose={() => {}} />
    </KeyMap>,
  );
  expect(await screen.findByText('1 setting differs from desk-pc (version 0.6.0).')).toBeTruthy();
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Copy' }).disabled).toBe(true);
  fireEvent.click(screen.getByRole('checkbox', { name: 'Copy Sidebar and lists' }));
  fireEvent.click(screen.getByRole('button', { name: 'Copy 1 setting' }));
  expect((await screen.findByRole('status')).textContent).toBe('1 setting of desk-pc is now in effect on this PC.');
});
