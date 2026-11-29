import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import './index.css';
import { RailPlace, type Extensions } from './extensions.tsx';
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

test.each([100, 150] as const)('at a rail zoom of %i%% the ghost keeps its size and follows the pointer, and the drop moves the Module to the other column', async (zoom) => {
  await page.viewport(1600, 900);
  const onLayout = vi.fn();
  render(
    <Window panelZooms={{ rail: zoom }}>
      <SessionLayout
        chat={null}
        railColumns={2}
        rail={<RailPlace extensions={extensions} layout={[['lot-map.map'], ['a.one', 'a.two']]} sessionId="s1" collapsed={[]} onCollapsed={vi.fn()} focus={null} onLayout={onLayout} />}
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
    [map.left + 40 - start.x, map.bottom + 30 - start.y],
  ] as const) {
    send(window, 'pointermove', start.x + dx, start.y + dy);
    const ghost = screen.getByTestId('drag-ghost').firstElementChild?.getBoundingClientRect();
    expect(ghost?.left).toBeCloseTo(source.left + dx, 0);
    expect(ghost?.top).toBeCloseTo(source.top + dy, 0);
    expect(ghost?.width).toBeCloseTo(source.width, 0);
    expect(ghost?.height).toBeCloseTo(source.height, 0);
  }
  await vi.waitFor(() => expect(screen.getByTestId('drag-slot').closest<HTMLElement>('[data-rail-column]')?.dataset.railColumn).toBe('0'));
  expect(screen.getByTestId('drag-slot').getBoundingClientRect().height).toBeCloseTo(source.height, 0);
  send(window, 'pointerup', map.left + 40, map.bottom + 30);

  expect(onLayout).toHaveBeenLastCalledWith([['lot-map.map', 'a.two'], ['a.one']]);
  expect(screen.queryByTestId('drag-ghost')).toBeNull();
});
