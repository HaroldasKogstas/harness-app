import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { ModuleProps, UiApi } from '@harness/extension-api';
import type { Board, Entry, shared } from './shared.ts';
import definition from './ui.tsx';

const frames = vi.fn((_: FrameRequestCallback) => 7);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  frames.mockClear();
  vi.stubGlobal('requestAnimationFrame', frames);
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const hour = 3_600_000;

function show(board: Board | null | undefined, sessionId: string | null = 's1') {
  const api = { name: 'lot-map', useData: () => board, usePhone: () => false, Wait: ({ text }: { text: string }) => <p role="status">{text}</p> } as unknown as UiApi<typeof shared>;
  const half = definition.setup(api);
  const Map = half.railParts?.[0]?.component as (props: ModuleProps) => React.JSX.Element;
  return { half, view: render(<Map sessionId={sessionId} />) };
}

const entry = (id: string, fields: Partial<Entry>): Entry => ({ id, station: 'files', label: id, from: 'core', startedAt: Date.now() - hour, endedAt: Date.now() - hour + 300, status: 'ok', ...fields });

test('the Extension gives one rail tab, Map, and with no Session it shows a quiet hint', () => {
  const { half } = show(undefined, null);
  expect(half.railParts?.map((tab) => [tab.id, tab.title])).toEqual([['map', 'Map']]);
  expect(screen.getByText('no Session').hasAttribute('data-none')).toBe(true);
});

test('the map draws each station, the calls at once, the fault badge, the core, and the feed rows', async () => {
  const board: Board = {
    entries: [
      entry('p1', { station: 'you', label: 'new message', from: 'inbound' }),
      entry('t1', { label: 'Grep', endedAt: Date.now() - hour + 100 }),
      entry('t2', { label: 'Glob' }),
      entry('t3', { station: 'shell', label: 'Run the tests', status: 'err' }),
      entry('t4', { label: 'auth/tokens.ts', startedAt: Date.now() - 2000, endedAt: undefined, status: 'run' }),
      entry('t5', { label: 'auth/session.ts', startedAt: Date.now() - 2000, endedAt: undefined, status: 'run' }),
    ],
    counts: { you: 1, files: 4, shell: 1 },
    faults: { shell: 1 },
    agents: [],
    model: 'claude-opus-4-5',
    context: 74,
  };
  const { view } = show(board);
  const station = (id: string) => view.container.querySelector(`[data-station="${id}"]`);

  expect(view.container.querySelectorAll('[data-station]')).toHaveLength(10);
  expect(screen.getByRole('group').textContent).toContain('Network');
  expect(station('files')?.getAttribute('data-running')).toBe('2');
  expect(station('files')?.textContent).toContain('×2');
  expect(station('shell')?.getAttribute('data-faults')).toBe('1');
  expect(screen.getByTestId('map-core-name').textContent).toBe('Opus 4.5');
  expect(screen.queryByTestId('map-core-effort')).toBeNull();
  expect(screen.getByRole('group').textContent).toContain('74%');
  expect(screen.getByText('Files: auth/session.ts and 1 more · context 74%')).toBeTruthy();
  const rows = within(screen.getByRole('list', { name: 'Feed' })).getAllByRole('listitem').map((row) => row.textContent);
  expect(rows).toEqual(['●Filesauth/session.ts2s', '●Filesauth/tokens.ts2s', '✕ShellRun the tests300ms', '·FilesGlob  +1400ms', '·Younew message300ms']);
  await vi.waitFor(() => expect(frames).toHaveBeenCalled());
});

test('the core shows the model name of the Model Module on its main line and the effort with a capital letter under it, and Claude when the model is not known', () => {
  const idle = { entries: [], counts: {}, faults: {}, agents: [] };
  show({ ...idle, model: 'claude-opus-4-5', modelName: 'Opus 5.5', effort: 'max' });
  expect([screen.getByTestId('map-core-name').textContent, screen.getByTestId('map-core-effort').textContent]).toEqual(['Opus 5.5', 'Max']);
  cleanup();
  show(idle);
  expect(screen.getByTestId('map-core-name').textContent).toBe('Claude');
  expect(screen.queryByTestId('map-core-effort')).toBeNull();
  cleanup();
  show({ ...idle, modelName: 'orinci-tlab-2-2-preview' });
  expect(screen.getByTestId('map-core-name').textContent).toBe('Claude');
});

test('an idle map requests no animation frame', async () => {
  show({ entries: [entry('t1', {})], counts: { files: 1 }, faults: {}, agents: [] });
  expect(screen.getByText('Nothing runs now')).toBeTruthy();
  await new Promise((resolve) => setTimeout(resolve, 60));
  expect(frames).not.toHaveBeenCalled();
});

test('the map shows a wait while its board loads', () => {
  show(undefined);
  expect(screen.getByRole('status').textContent).toBe('Reading the map…');
});
