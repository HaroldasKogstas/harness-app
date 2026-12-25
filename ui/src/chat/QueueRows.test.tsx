import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { resetTime } from '@harness/protocol/usage';
import { QueueRows } from './QueueRows.tsx';

afterEach(cleanup);

test('a dragged Queue row goes to the place of the line, also between two rows and at the end, and a drop at its own place changes nothing', () => {
  const onMove = vi.fn();
  const rows = ['a', 'b', 'c'].map((uuid) => ({ uuid, text: `Prompt ${uuid}`, later: false }));
  render(<QueueRows rows={rows} onEdit={() => {}} onSendNow={() => {}} onRemove={() => {}} onMove={onMove} />);
  screen.getAllByTestId('queue-row').forEach((row, index) => vi.spyOn(row, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, index * 40, 400, 34)));
  const drag = (from: number, clientY: number): boolean => {
    const queue = screen.getByRole('region', { name: 'Queue' });
    fireEvent.dragStart(screen.getAllByLabelText('Drag to change the order')[from] as HTMLElement);
    fireEvent(queue, new MouseEvent('dragover', { bubbles: true, cancelable: true, clientY }));
    const line = screen.queryByTestId('drop-line') !== null;
    fireEvent(queue, new MouseEvent('drop', { bubbles: true, cancelable: true, clientY }));
    expect(screen.queryByTestId('drop-line')).toBeNull();
    return line;
  };

  expect([drag(2, 5), drag(0, 77), drag(0, 112), drag(1, 38), drag(1, 90)]).toEqual([true, true, true, false, false]);
  expect(onMove.mock.calls).toEqual([[['c', 'a', 'b']], [['b', 'a', 'c']], [['b', 'c', 'a']]]);
});

test('a press on a button of a Queue row leaves the focus where it is, because the row goes away', () => {
  render(<QueueRows rows={[{ uuid: 'a', text: 'Later', later: false }]} onEdit={() => {}} onSendNow={() => {}} onRemove={() => {}} onMove={() => {}} />);
  expect(['Edit', 'Send now', 'Remove'].map((name) => fireEvent.mouseDown(screen.getByRole('button', { name })))).toEqual([false, false, false]);
  expect(fireEvent.mouseDown(screen.getByText('Later'))).toBe(true);
});

test('a double-click on a button of a Queue row works on one row: the next row is under the pointer for the second click', () => {
  const removed: string[] = [];
  const rows = ['a', 'b', 'c'].map((uuid) => ({ uuid, text: `Prompt ${uuid}`, later: false }));
  render(<QueueRows rows={rows} onEdit={(uuid) => removed.push(uuid)} onSendNow={(uuid) => removed.push(uuid)} onRemove={(uuid) => removed.push(uuid)} onMove={() => {}} />);
  for (const name of ['Edit', 'Send now', 'Remove']) {
    fireEvent.click(screen.getAllByRole('button', { name })[0] as HTMLElement, { detail: 1 });
    fireEvent.click(screen.getAllByRole('button', { name })[1] as HTMLElement, { detail: 2 });
  }
  fireEvent.click(screen.getAllByRole('button', { name: 'Remove' })[2] as HTMLElement, { detail: 0 });
  expect(removed).toEqual(['a', 'a', 'a', 'c']);
});

test('at a Limit, each Queue row says that it waits for the reset time, and the head says that the Queue goes out at the reset, not after a tool call', () => {
  const waitsFor = new Date(2026, 10, 8, 14, 5).getTime();
  render(<QueueRows rows={[{ uuid: 'a', text: 'Later', later: false }]} waitsFor={waitsFor} onEdit={() => {}} onSendNow={() => {}} onRemove={() => {}} onMove={() => {}} />);
  expect(screen.getByTestId('queue-row').textContent).toContain(`waits for ${resetTime(waitsFor, Date.now())}`);
  expect(screen.getByText('Queue · goes out at the reset')).toBeDefined();
  expect(screen.getByRole('region', { name: 'Queue' }).textContent).not.toContain('tool call');
});
