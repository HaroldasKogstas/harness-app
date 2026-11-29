import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { NewSessionPage } from './NewSessionPage.tsx';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

test('the New Session page shows the actions of the Extensions, and a dropped file goes to the action that takes its extension, with its path from the window shell', () => {
  const run = vi.fn();
  const dropped = vi.fn();
  vi.stubGlobal('harness', { pathOf: (file: File) => `C:/in/${file.name}` });
  render(<NewSessionPage actions={[{ id: 'export-import.import', title: 'Import Session', run, drop: { extensions: ['.zip', '.jsonl'], run: dropped } }]} />);
  fireEvent.click(screen.getByRole('button', { name: 'Import Session' }));
  expect(run).toHaveBeenCalled();
  const page = screen.getByTestId('new-session').parentElement as HTMLElement;
  fireEvent.drop(page, { dataTransfer: { files: [new File(['x'], 'notes.txt')], types: ['Files'] } });
  expect(dropped).not.toHaveBeenCalled();
  fireEvent.drop(page, { dataTransfer: { files: [new File(['x'], 'talk.ZIP')], types: ['Files'] } });
  expect(dropped).toHaveBeenCalledWith('C:/in/talk.ZIP');
});
