import { act, cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import './index.css';
import type { SplitNode } from '@harness/protocol/tab-groups';
import type { Tab } from '@harness/protocol/tabs';
import { SplitArea } from './TabGroups.tsx';
import { rowDragEnded, rowDragStarted, TabStrip } from './TabStrip.tsx';

afterEach(cleanup);

const layout: SplitNode = {
  kind: 'split',
  id: 's',
  dir: 'row',
  ratio: 0.5,
  first: { kind: 'group', id: 'g1', tabs: ['a', 'b'], active: 'a' },
  second: { kind: 'group', id: 'g2', tabs: ['c', 'd'], active: 'c' },
};

const tabOf = (id: string): Tab => ({ id, sessionId: null, page: null });

function send(target: Element, type: string, x: number, y: number, data: DataTransfer): DragEvent {
  const event = new DragEvent(type, { clientX: x, clientY: y, dataTransfer: data, bubbles: true, cancelable: true });
  act(() => void target.dispatchEvent(event));
  return event;
}

test('a drop on the empty part of the top band of another Tab group moves the Tab into that group and opens no window', async () => {
  await page.viewport(1600, 800);
  const onPlace = vi.fn();
  const onDragOut = vi.fn();
  render(
    <div style={{ display: 'flex', width: 1600, height: 800 }}>
      <SplitArea
        layout={layout}
        focus="g1"
        strip={(group) => (
          <div data-testid="group-strip" className="flex h-[46px] flex-none items-center pb-2">
            <TabStrip state={{ tabs: group.tabs.map(tabOf), active: group.active, closed: [] }} labelOf={(tab) => ({ project: null, name: `Tab ${tab.id}` })} onActivate={vi.fn()} onClose={vi.fn()} onNew={vi.fn()} onReopen={vi.fn()} onDragOut={onDragOut} group={group.id} />
          </div>
        )}
        render={() => <div className="flex-1" />}
        railAfter={() => 0}
        onPlace={onPlace}
        onResize={vi.fn()}
        onFocus={vi.fn()}
      />
    </div>,
  );
  const [left, right] = screen.getAllByTestId('group-strip') as [HTMLElement, HTMLElement];
  const dragged = within(left).getAllByRole('tab')[0] as HTMLElement;
  const band = right.getBoundingClientRect();
  const x = band.right - 120;
  const y = band.top + band.height - 4;
  expect(document.elementFromPoint(x, y)).toBe(right);
  const data = new DataTransfer();
  send(dragged, 'dragstart', 20, 20, data);
  const over = send(right, 'dragover', x, y, data);
  expect(over.defaultPrevented).toBe(true);
  expect(within(right).getByTestId('tab-drop-slot')).toBeTruthy();
  send(right, 'drop', x, y, data);
  send(dragged, 'dragend', x, y, data);
  expect(onPlace).toHaveBeenCalledWith('a', { group: 'g2', index: 2 });
  await new Promise((done) => setTimeout(done, 400));
  expect(onDragOut).not.toHaveBeenCalled();
});

test('a drag of a Session row leaves the Sidebar its own drops, and past the Sidebar it gives the drop places of a Tab', async () => {
  await page.viewport(2000, 800);
  const onPlace = vi.fn();
  render(
    <div style={{ display: 'flex', width: 2000, height: 800 }}>
      <aside data-testid="sidebar" style={{ width: 300 }}>
        <div data-testid="row">Fix the build</div>
      </aside>
      <SplitArea layout={layout} focus="g1" strip={() => <div className="h-[46px] flex-none" />} render={() => <div data-testid="body" className="flex-1" />} railAfter={() => 0} onPlace={onPlace} onResize={vi.fn()} onFocus={vi.fn()} />
    </div>,
  );
  const row = screen.getByTestId('row');
  const right = screen.getAllByTestId('body')[1] as HTMLElement;
  const box = right.getBoundingClientRect();
  const x = box.right - 10;
  const y = box.top + box.height / 2;
  const data = new DataTransfer();
  act(() => rowDragStarted('s1', undefined));
  expect(send(row, 'dragover', 40, 10, data).defaultPrevented).toBe(false);
  expect(screen.queryByTestId('drop-preview')).toBeNull();
  expect(send(right, 'dragover', x, y, data).defaultPrevented).toBe(true);
  expect(screen.getByTestId('drop-preview').dataset['zone']).toBe('right');
  expect(send(row, 'dragover', 40, 10, data).defaultPrevented).toBe(false);
  expect(screen.queryByTestId('drop-preview')).toBeNull();
  expect(send(row, 'drop', 40, 10, data).defaultPrevented).toBe(false);
  expect(onPlace).not.toHaveBeenCalled();
  send(right, 'dragover', x, y, data);
  send(right, 'drop', x, y, data);
  act(rowDragEnded);
  expect(onPlace).toHaveBeenCalledWith('session:s1', { group: 'g2', side: 'right' });
  expect(send(right, 'dragover', x, y, data).defaultPrevented).toBe(false);
});

test('fast Arrow presses on a focused divider add up before the engine server answers', async () => {
  await page.viewport(1600, 800);
  const onResize = vi.fn();
  render(
    <div style={{ display: 'flex', width: 1600, height: 800 }}>
      <SplitArea layout={layout} focus="g1" strip={() => null} render={() => <div className="flex-1" />} railAfter={() => 0} onPlace={vi.fn()} onResize={onResize} onFocus={vi.fn()} />
    </div>,
  );
  const divider = screen.getByRole('separator', { name: 'Tab group size' });
  divider.focus();
  await userEvent.keyboard('{ArrowRight}{ArrowRight}{ArrowRight}');
  expect(onResize.mock.calls.map(([, ratio]) => Math.round((ratio as number) * 100))).toEqual([52, 54, 56]);
});
