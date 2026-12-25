import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import './index.css';
import { RailPlace, type Extensions } from './extensions.tsx';
import { treeOfColumns } from '@harness/protocol/rail-tree';
import { SessionLayout, Window } from './Window.tsx';

afterEach(cleanup);

const module = (id: string, title: string, height: number) => ({ id, extension: 'a', place: 'rail' as const, title, component: () => <div style={{ height }} /> });

const extensions = {
  modules: [module('a.one', 'One', 120), module('a.two', 'Two', 80)],
  railParts: [{ id: 'lot-map.map', extension: 'lot-map', title: 'Map', component: () => <div style={{ height: 200 }} /> }],
} as unknown as Extensions;

const send = (target: EventTarget, type: string, x: number, y: number): void => {
  target.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y, pointerId: 1, bubbles: true, button: 0 }));
};

test.each([100, 150] as const)('at a rail zoom of %i%% the ghost keeps its size and follows the pointer, and the drop preview shows the lower half of the Map, and the drop puts the Module under the Map', async (zoom) => {
  await page.viewport(1600, 900);
  const onTree = vi.fn();
  render(
    <Window panelZooms={{ rail: zoom }}>
      <SessionLayout
        chat={null}
        railColumns={2}
        rail={<RailPlace extensions={extensions} tree={treeOfColumns([['lot-map.map'], ['a.one', 'a.two']])} sessionId="s1" collapsed={[]} onCollapsed={vi.fn()} focus={null} onTree={onTree} />}
      />
    </Window>,
  );
  const section = screen.getByRole('region', { name: 'Two' });
  const grip = within(section).getByRole('button', { name: 'Two' });
  const source = section.getBoundingClientRect();
  const start = { x: source.left + 30, y: source.top + 10 };
  const map = screen.getByRole('region', { name: 'Map' }).getBoundingClientRect();

  send(grip, 'pointerdown', start.x, start.y);
  send(window, 'pointermove', start.x + 2, start.y + 2);
  expect(document.querySelector('[data-testid="drag-ghost"]')).toBeNull();
  for (const [dx, dy] of [
    [-40, 30],
    [-120, 60],
    [map.left + map.width / 2 - start.x, map.bottom - 10 - start.y],
  ] as const) {
    send(window, 'pointermove', start.x + dx, start.y + dy);
    const ghost = screen.getByTestId('drag-ghost').firstElementChild?.getBoundingClientRect();
    expect(ghost?.left).toBeCloseTo(source.left + dx, 0);
    expect(ghost?.top).toBeCloseTo(source.top + dy, 0);
    expect(ghost?.width).toBeCloseTo(source.width, 0);
    expect(ghost?.height).toBeCloseTo(source.height, 0);
  }
  await vi.waitFor(() => expect(screen.getByTestId('drop-preview').dataset.zone).toBe('bottom'));
  const preview = screen.getByTestId('drop-preview').getBoundingClientRect();
  expect(preview.top).toBeCloseTo(map.top + map.height / 2, 0);
  expect(preview.left).toBeCloseTo(map.left, 0);
  expect(preview.width).toBeCloseTo(map.width, 0);
  send(window, 'pointerup', map.left + map.width / 2, map.bottom - 10);

  expect(onTree).toHaveBeenLastCalledWith({ dir: 'row', items: [{ dir: 'column', items: ['lot-map.map', 'a.two'], sizes: [null, null] }, 'a.one'], sizes: [null, null] });
  expect(screen.queryByTestId('drag-ghost')).toBeNull();
});

test('a tall full-width Module under the top row of the rail leaves the top row at least half of the rail height', async () => {
  await page.viewport(1600, 900);
  const tall = { modules: [module('a.one', 'One', 1200), module('a.two', 'Two', 300), module('a.three', 'Three', 900)], railParts: [] } as unknown as Extensions;
  const tree = { dir: 'column' as const, items: [{ dir: 'row' as const, items: ['a.one', 'a.two'], sizes: [null, null] }, 'a.three'], sizes: [null, null] };
  render(
    <Window>
      <SessionLayout chat={null} railColumns={2} rail={<RailPlace extensions={tall} tree={tree} sessionId="s1" collapsed={[]} onCollapsed={vi.fn()} focus={null} onTree={vi.fn()} />} />
    </Window>,
  );
  const frame = screen.getByTestId('rail-columns').getBoundingClientRect();
  const row = document.querySelector('[data-rail-row="0"]')?.getBoundingClientRect();
  expect(row?.height ?? 0).toBeGreaterThanOrEqual(frame.height / 2 - 1);
});

test.each(['Escape', 'contextmenu'] as const)('%s in the middle of a drag ends it, and the release then does not fold the Module', async (stop) => {
  await page.viewport(1600, 900);
  const onCollapsed = vi.fn();
  render(
    <Window>
      <SessionLayout chat={null} rail={<RailPlace extensions={extensions} tree={treeOfColumns([['a.one', 'a.two']])} sessionId="s1" collapsed={[]} onCollapsed={onCollapsed} focus={null} onTree={vi.fn()} />} />
    </Window>,
  );
  const grip = within(screen.getByRole('region', { name: 'Two' })).getByRole('button', { name: 'Two' });
  const { left, top } = grip.getBoundingClientRect();
  send(grip, 'pointerdown', left + 10, top + 5);
  send(window, 'pointermove', left + 22, top + 9);
  expect(screen.getByTestId('drag-ghost')).toBeTruthy();
  const event = stop === 'Escape' ? new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }) : new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
  grip.dispatchEvent(event);
  expect([event.defaultPrevented, screen.queryByTestId('drag-ghost')]).toEqual([true, null]);
  send(grip, 'pointerup', left + 22, top + 9);
  grip.click();
  expect(onCollapsed).not.toHaveBeenCalled();
});
