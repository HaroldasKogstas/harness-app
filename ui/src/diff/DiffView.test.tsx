import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { DiffView } from './DiffView.tsx';

afterEach(cleanup);

test('a file with no changed line shows as plain text: no hunk header and one column of line numbers', () => {
  render(<DiffView layout="unified" file={{ path: 'a.txt', binary: false, hunks: [{ oldStart: 1, oldLines: 2, newStart: 1, newLines: 2, lines: [' one', ' two'] }] }} />);
  expect(screen.queryByText(/@@/)).toBeNull();
  expect(screen.getAllByText('1')).toHaveLength(1);
});
