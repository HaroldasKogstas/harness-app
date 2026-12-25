import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { keyMap } from '@harness/protocol/keys';
import { defaultSettings, pageSettings, type PageSettings } from '@harness/protocol/settings';
import { KeyMap } from './keys.tsx';
import { ViewMenu } from './ViewMenu.tsx';

afterEach(cleanup);

test('the view menu takes the focus, Esc closes it, and its button closes it too', () => {
  render(
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <ViewMenu settings={pageSettings(defaultSettings)} change={() => {}} devices />
    </KeyMap>,
  );
  const button = screen.getByRole('button', { name: 'View menu' });
  fireEvent.click(button);
  const panel = screen.getByRole('dialog', { name: 'View menu' });
  expect(panel.contains(document.activeElement)).toBe(true);
  fireEvent.keyDown(document.activeElement as Element, { key: 'Escape', code: 'Escape' });
  expect(screen.queryByRole('dialog', { name: 'View menu' })).toBeNull();
  fireEvent.click(button);
  fireEvent.mouseDown(button);
  fireEvent.click(button);
  expect(screen.queryByRole('dialog', { name: 'View menu' })).toBeNull();
});

test('the arrow next to the Session sort turns the order around and names it', () => {
  const changes: unknown[] = [];
  render(
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <ViewMenu settings={{ ...pageSettings(defaultSettings), sessionSort: { by: 'length', direction: 'desc' } }} change={(...all) => changes.push(all)} devices />
    </KeyMap>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'View menu' }));
  fireEvent.click(screen.getByRole('button', { name: 'Session sort direction: Longest first' }));
  expect(changes).toEqual([['sessionSort', { by: 'length', direction: 'asc' }]]);
});

test('the Device entries of the view menu show only while they can work, and a stored Device choice stays', () => {
  const entries = (settings: PageSettings, devices: boolean): string[] => {
    render(
      <KeyMap rows={keyMap} runCommand={() => {}}>
        <ViewMenu settings={settings} change={() => {}} devices={devices} />
      </KeyMap>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'View menu' }));
    const found = [screen.queryByRole('switch', { name: 'Device' }) === null ? '' : 'flair', screen.queryByRole('combobox', { name: 'Sessions of' }) === null ? '' : 'sessions of'];
    for (const select of ['Grouping', 'Session sort']) {
      fireEvent.click(screen.getByRole('combobox', { name: select }));
      found.push(...within(screen.getByRole('listbox', { name: select })).getAllByRole('option').map((option) => `${select}: ${option.textContent ?? ''}`).filter((text) => text.includes('Device')));
      fireEvent.click(screen.getByRole('combobox', { name: select }));
    }
    cleanup();
    return found.filter((text) => text !== '');
  };
  const off = pageSettings(defaultSettings);
  expect(entries(off, false)).toEqual([]);
  expect(entries(off, true)).toEqual(['flair', 'sessions of', 'Grouping: By Device', 'Session sort: Device']);
  const stored: PageSettings = { ...off, flairs: { device: true }, sessionDevices: 'this', grouping: 'device', sessionSort: { by: 'device', direction: 'asc' } };
  expect(entries(stored, false)).toEqual(['flair', 'sessions of', 'Grouping: By Device', 'Session sort: Device']);
});
