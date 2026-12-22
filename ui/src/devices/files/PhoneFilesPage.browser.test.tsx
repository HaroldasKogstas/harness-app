import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { userEvent } from 'vitest/browser';
import type { DeviceView } from '@harness/protocol/devices';
import { keyMap } from '@harness/protocol/keys';
import type { PhoneFilesAnswer, PhoneTransfer } from '@harness/protocol/phone-files';
import { KeyMap } from '../../keys.tsx';
import { PhoneFilesPage } from './PhoneFilesPage.tsx';
import type { PhoneFilesLink } from './state.ts';

afterEach(cleanup);

const storage = '/storage/emulated/0';

const device: DeviceView = { deviceId: '0a000000-0000-4000-8000-000000000001', name: 'pocket-phone', icon: 'phone', color: '#5b8def', kind: 'phone', state: 'trusted', origin: null, online: true, lastSeen: null, shares: {}, custom: {}, sessions: 0, trustsThis: true, files: 'on' } as unknown as DeviceView;

const sent = (place: string): PhoneTransfer => ({ id: place, device: device.deviceId, way: 'to-phone', label: 'report.txt', place, state: 'done', files: 1, filesDone: 1, size: 6, sizeDone: 6, speed: 0, error: null, failed: [], startedAt: 1 });

function show(answer: (kind: string) => PhoneFilesAnswer, transfers: PhoneTransfer[] = [], names: () => string[] = () => []): void {
  const files: PhoneFilesLink = { transfers, receive: () => {}, end: () => {}, ask: async (_device, action) => (action.kind === 'storages' ? { ok: true, storages: [{ path: storage, name: 'Internal storage', total: 9, free: 5 }] } : action.kind === 'list' ? { ok: true, path: storage, entries: names().map((name) => ({ name, folder: false, size: 1, modified: null })), more: false, unusable: 0, free: 5 } : new Promise((resolve) => setTimeout(() => resolve(answer(action.kind)), 150))) };
  render(
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <PhoneFilesPage device={device} path={storage} files={files} onOpen={() => {}} onReplace={() => {}} />
    </KeyMap>,
  );
}

test('a send to the storage itself names the storage, not the last part of its path', async () => {
  show(() => ({ ok: true, text: null }), [sent(storage), sent(`${storage}/Download`)]);
  await screen.findByRole('button', { name: 'New folder' });
  await expect.poll(() => screen.getAllByTestId('phone-transfer').map((row) => row.textContent?.replace(/Done.*/, ''))).toEqual(['report.txt to Internal storage', 'report.txt to Download']);
});

test('a refused name leaves the keyboard in the box, so you can type another name at once', async () => {
  show(() => ({ ok: false, fault: 'failed', error: '"Music" exists already on the phone.' }));
  await screen.findByText('This folder is empty. Drop files here to send them to the phone.');
  await userEvent.click(screen.getByRole('button', { name: 'New folder' }));
  await userEvent.keyboard('Music{Enter}');
  await screen.findByRole('alert');
  await userEvent.keyboard(' 2');
  expect(screen.getByRole<HTMLInputElement>('textbox', { name: 'Name' }).value).toBe('Music 2');
});

test('a delete that stops in the middle shows what is left on the phone', async () => {
  let names = ['a.txt', 'b.txt'];
  show(
    () => {
      names = ['b.txt'];
      return { ok: false, fault: 'silent', error: 'The phone does not answer.' };
    },
    [],
    () => names,
  );
  await userEvent.click(await screen.findByRole('checkbox', { name: 'Pick all' }));
  await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
  await userEvent.click(screen.getByRole('button', { name: 'Delete 2 files' }));
  await screen.findByText('The phone does not answer.');
  await expect.poll(() => screen.getAllByTestId('phone-entry').map((row) => row.querySelector('[title]')?.textContent)).toEqual(['b.txt']);
});
