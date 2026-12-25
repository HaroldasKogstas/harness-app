import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { DiffView } from './DiffView.tsx';

afterEach(cleanup);

test('a file with no changed line shows as plain text: no hunk header and one column of line numbers', () => {
  render(<DiffView layout="unified" file={{ path: 'a.txt', binary: false, hunks: [{ oldStart: 1, oldLines: 2, newStart: 1, newLines: 2, lines: [' one', ' two'] }] }} />);
  expect(screen.queryByText(/@@/)).toBeNull();
  expect(screen.getAllByText('1')).toHaveLength(1);
});

test('lines that come in above move the row of a line and do not make it again, so the browser keeps the place of the reader', () => {
  const file = (start: number, lines: string[]) => ({ path: 'a.txt', binary: false, hunks: [{ oldStart: start, oldLines: lines.length, newStart: start, newLines: lines.length, lines }] });
  const { rerender } = render(<DiffView layout="unified" file={file(4, [' four', '-five', '+FIVE', ' six'])} />);
  const row = screen.getByText('six').closest('[data-row]');
  rerender(<DiffView layout="unified" file={file(1, ['+zero', ' one', ' two', ' three', ' four', '-five', '+FIVE', ' six'])} />);
  expect(screen.getByText('six').closest('[data-row]')).toBe(row);
});
