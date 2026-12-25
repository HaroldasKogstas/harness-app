import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useRef } from 'react';
import { afterEach, expect, test } from 'vitest';

afterEach(cleanup);

const names = (count: number, name: string): string[] => Array.from({ length: count }, (_, index) => `${name} ${index}`);

test('after an update, the list stands at its place again, also when the rows of the other PC come after the first rows, until you scroll', async () => {
  sessionStorage.setItem('sidebar-place', JSON.stringify({ session: 's1', top: 300, height: 3000 }));
  const { useActiveRow } = await import('./activeRow.ts');
  const List = ({ rows }: { rows: string[] }) => {
    const box = useRef<HTMLDivElement>(null);
    useActiveRow(box, 's1', []);
    return (
      <div data-testid="sidebar-modules" style={{ height: 200, overflow: 'auto' }}>
        <div ref={box} data-testid="rows">
          {rows.map((row) => (
            <p key={row} style={{ height: 50, margin: 0 }}>
              {row}
            </p>
          ))}
        </div>
      </div>
    );
  };
  const own = names(20, 'own');
  const all = [...names(40, 'other'), ...own];
  const view = render(<List rows={own} />);
  const frame = screen.getByTestId('sidebar-modules');
  const shown = (): string => getComputedStyle(screen.getByTestId('rows')).visibility;
  expect(shown()).toBe('hidden');
  await expect.poll(shown).toBe('visible');
  expect(frame.scrollTop).toBe(300);
  view.rerender(<List rows={all} />);
  await expect.poll(() => [frame.scrollHeight, frame.scrollTop]).toEqual([3000, 300]);

  fireEvent.wheel(frame);
  frame.scrollTop = 1000;
  await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  view.rerender(<List rows={[...names(4, 'new'), ...all]} />);
  await expect.poll(() => frame.scrollHeight).toBe(3200);
  expect(frame.scrollTop).toBeGreaterThanOrEqual(1000);
});
