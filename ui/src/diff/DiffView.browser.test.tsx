import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import '../index.css';
import { DiffView } from './DiffView.tsx';

afterEach(cleanup);

test('a diff that does not wrap keeps its line numbers at the left, and its scroll bar stays at the lower edge of the pane', async () => {
  const lines = Array.from({ length: 60 }, (_, at) => `+${at} ${'x'.repeat(400)}`);
  render(
    <div data-bar="shown" data-testid="pane" style={{ width: 400, height: 300, overflowY: 'auto' }}>
      <DiffView layout="unified" file={{ path: 'a.txt', binary: false, hunks: [{ oldStart: 0, oldLines: 0, newStart: 1, newLines: 60, lines }] }} />
    </div>,
  );
  const pane = screen.getByTestId('pane').getBoundingClientRect();
  const bar = await screen.findByTestId('diff-bar');
  expect(Math.round(bar.getBoundingClientRect().bottom)).toBe(Math.round(pane.bottom));
  const number = screen.getByText('7', { selector: 'span.text-right' });
  const place = number.getBoundingClientRect().left;
  const text = screen.getByText(/^6 x/);
  const start = text.getBoundingClientRect().left;
  bar.scrollLeft = 500;
  await expect.poll(() => Math.round(start - text.getBoundingClientRect().left)).toBe(500);
  expect(number.getBoundingClientRect().left).toBe(place);
});
