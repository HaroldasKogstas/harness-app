import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { PathPreview } from './PathPreview.tsx';

const made = vi.hoisted(() => ({ there: false }));

vi.mock('./thumbs.ts', async (original) => ({
  ...(await original<typeof import('./thumbs.ts')>()),
  loadThumb: async () => (made.there ? { bitmap: { width: 40, height: 40 }, natural: { width: 40, height: 40 }, tag: null, at: 0 } : 'gone'),
}));

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

test('a picture that does not exist yet shows its preview as soon as the file is there', async () => {
  vi.useFakeTimers();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage: () => {} } as never);
  vi.stubGlobal('fetch', async () => (made.there ? new Response(null, { headers: { 'X-Harness-Path': 'C%3A%5Cwork%5Cdemo%5Clater.png' } }) : new Response(null, { status: 404 })));
  render(<PathPreview path="C:\work\demo\later.png" look="named" />);
  await act(() => vi.advanceTimersByTimeAsync(100));
  expect(screen.queryByTestId('path-preview')).toBeNull();
  await act(() => vi.advanceTimersByTimeAsync(1500));
  expect(screen.queryByTestId('path-preview')).toBeNull();
  made.there = true;
  await act(() => vi.advanceTimersByTimeAsync(4000));
  await act(() => vi.advanceTimersByTimeAsync(100));
  expect(screen.getByTestId('path-preview').className).not.toContain('invisible');
});
