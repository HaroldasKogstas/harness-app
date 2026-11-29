import { useRef } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { page } from 'vitest/browser';
import './index.css';
import { useInside } from './float.ts';
import { SessionMenu } from './SessionMenu.tsx';
import { PanelZoomsContext, Zoomed } from './zoom.tsx';

afterEach(cleanup);

function Popup() {
  const box = useRef<HTMLDivElement>(null);
  useInside(box);
  return <div ref={box} data-testid="popup" className="absolute top-0 left-0 h-[100px] w-[200px]" />;
}

test('in a zoomed panel, a menu at the pointer shows at the pointer at the window zoom, and a popup of the panel that does not fit turns back to the end of its opener', async () => {
  await page.viewport(800, 600);
  render(
    <PanelZoomsContext value={{ sidebar: 150 }}>
      <Zoomed panel="sidebar" className="relative h-[300px] w-[500px]">
        <div className="relative ml-[450px]">
          <Popup />
        </div>
        <SessionMenu groups={[[{ id: 'copy', label: 'Copy ID', run: () => null }]]} at={{ x: 100, y: 120 }} onClose={() => {}} />
      </Zoomed>
    </PanelZoomsContext>,
  );

  const menu = screen.getByRole('menu').getBoundingClientRect();
  expect([menu.left, menu.top, menu.width]).toEqual([100, 120, 260]);
  const popup = screen.getByTestId('popup').getBoundingClientRect();
  expect(popup.width).toBe(300);
  expect(popup.right).toBeCloseTo(750, 0);
});
