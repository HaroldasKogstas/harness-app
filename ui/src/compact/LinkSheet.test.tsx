import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';

vi.mock('../bridge.ts', async (original) => ({ ...(await original<typeof import('../bridge.ts')>()), copyText: vi.fn() }));

const { copyText } = await import('../bridge.ts');
const { LinkSheet } = await import('./LinkSheet.tsx');

afterEach(cleanup);

test('a long press on a web link opens a menu that opens and copies the address, and a link with its own menu keeps that menu', () => {
  render(
    <>
      <a href="https://example.com/docs">
        <b>The docs</b>
      </a>
      <a href="#file" onContextMenu={(event) => event.preventDefault()}>
        clock.ts
      </a>
      <LinkSheet />
    </>,
  );
  fireEvent.contextMenu(screen.getByText('clock.ts'));
  expect(screen.queryByRole('menu')).toBeNull();

  expect(fireEvent.contextMenu(screen.getByText('The docs'))).toBe(false);
  fireEvent.click(screen.getByRole('menuitem', { name: 'Copy the link' }));
  expect(copyText).toHaveBeenCalledWith('https://example.com/docs');
  expect(screen.queryByRole('menu')).toBeNull();
});
