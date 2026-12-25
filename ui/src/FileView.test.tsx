import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { FileView } from './FileView.tsx';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const shown = async (status: number): Promise<{ onNone: ReturnType<typeof vi.fn>; text(): string }> => {
  vi.stubGlobal('fetch', async () => new Response(null, { status }));
  const onNone = vi.fn();
  render(<FileView file={{ path: 'C:\\work\\demo\\notes.txt', line: null, sessionId: 's1' }} folder={null} onSave={() => {}} onAttach={() => {}} onNone={onNone} onClose={() => {}} />);
  await vi.waitFor(() => expect(onNone.mock.calls.length + screen.queryAllByRole('dialog', { name: 'notes.txt' }).length).toBe(1));
  return { onNone, text: () => screen.getByRole('dialog', { name: 'notes.txt' }).textContent ?? '' };
};

test('an empty file says that it is empty, and a file that is gone says that it is not there', async () => {
  const empty = await shown(416);
  await vi.waitFor(() => expect(empty.text()).toContain('The file is empty.'));
  cleanup();
  const gone = await shown(404);
  await vi.waitFor(() => expect(gone.text()).toContain('The file is not there any more.'));
  expect(gone.text()).not.toMatch(/Attach as context|Save file/);
});

test('a file that this window may not read opens its menu', async () => {
  const { onNone } = await shown(403);
  expect(onNone).toHaveBeenCalledTimes(1);
});
