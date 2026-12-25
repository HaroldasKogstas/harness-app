import { cleanup, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import './index.css';
import { SessionMenu } from './SessionMenu.tsx';

afterEach(cleanup);

test('a menu with no room under its button opens above it, and a double-click on the button only opens the menu: before, the menu lay on the button and the second click ran the entry under the pointer', async () => {
  await page.viewport(800, 400);
  const run = vi.fn(() => null);
  const Parts = () => {
    const [at, setAt] = useState<{ x: number; y: number } | null>(null);
    return (
      <>
        <button
          type="button"
          style={{ position: 'fixed', left: 500, bottom: 30, width: 24, height: 25 }}
          onClick={(event) => {
            const box = event.currentTarget.getBoundingClientRect();
            setAt({ x: box.left, y: box.bottom });
          }}
        >
          ▾
        </button>
        {at !== null && <SessionMenu groups={[['Commit and Push', 'Skip the Hooks', 'Undo Last Commit'].map((label) => ({ id: label, label, run }))]} at={at} onClose={() => setAt(null)} />}
      </>
    );
  };
  render(<Parts />);
  const button = screen.getByRole('button', { name: '▾' });
  await userEvent.dblClick(button);
  expect(run).not.toHaveBeenCalled();
  expect(screen.getByRole('menu').getBoundingClientRect().bottom).toBeLessThanOrEqual(button.getBoundingClientRect().top);
});
