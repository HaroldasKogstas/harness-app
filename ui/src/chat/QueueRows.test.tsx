import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { resetTime } from '@harness/protocol/usage';
import { QueueRows } from './QueueRows.tsx';

afterEach(cleanup);

test('a drag of a Queue row onto another row puts it before that row', () => {
  const onMove = vi.fn();
  const rows = ['a', 'b', 'c'].map((uuid) => ({ uuid, text: `Prompt ${uuid}`, later: false }));
  render(<QueueRows rows={rows} onEdit={() => {}} onSendNow={() => {}} onRemove={() => {}} onMove={onMove} />);

  fireEvent.dragStart(screen.getAllByLabelText('Drag to change the order')[2] as HTMLElement);
  fireEvent.drop(screen.getAllByTestId('queue-row')[0] as HTMLElement);

  expect(onMove).toHaveBeenCalledWith(['c', 'a', 'b']);
});

test('a drag of a Queue row onto a row below it puts it after that row, so a row can go to the end of the Queue', () => {
  const onMove = vi.fn();
  const rows = ['a', 'b', 'c'].map((uuid) => ({ uuid, text: `Prompt ${uuid}`, later: false }));
  render(<QueueRows rows={rows} onEdit={() => {}} onSendNow={() => {}} onRemove={() => {}} onMove={onMove} />);

  fireEvent.dragStart(screen.getAllByLabelText('Drag to change the order')[0] as HTMLElement);
  fireEvent.drop(screen.getAllByTestId('queue-row')[2] as HTMLElement);
  fireEvent.dragStart(screen.getAllByLabelText('Drag to change the order')[0] as HTMLElement);
  fireEvent.drop(screen.getAllByTestId('queue-row')[1] as HTMLElement);

  expect(onMove.mock.calls).toEqual([[['b', 'c', 'a']], [['b', 'a', 'c']]]);
});

test('at a Limit, each Queue row says that it waits for the reset time', () => {
  const waitsFor = new Date(2026, 10, 8, 14, 5).getTime();
  render(<QueueRows rows={[{ uuid: 'a', text: 'Later', later: false }]} waitsFor={waitsFor} onEdit={() => {}} onSendNow={() => {}} onRemove={() => {}} onMove={() => {}} />);
  expect(screen.getByTestId('queue-row').textContent).toContain(`waits for ${resetTime(waitsFor, Date.now())}`);
});
