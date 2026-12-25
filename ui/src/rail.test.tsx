import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { RailPlace, type Extensions } from './extensions.tsx';
import { treeOfColumns, type RailNode } from '@harness/protocol/rail-tree';

afterEach(cleanup);

const col = (...items: RailNode[]): RailNode => ({ dir: 'column', items, sizes: items.map(() => null) });

const module = (id: string, title: string, body: string | null, header?: string) => ({
  id,
  extension: id.split('.')[0] ?? id,
  place: 'rail' as const,
  title,
  component: () => (body === null ? null : <p>{body}</p>),
  ...(header === undefined ? {} : { header: () => <span>{header}</span> }),
});

const extensions = {
  modules: [module('rail.env', 'Environment', 'This PC'), module('rail.out', 'Outputs', 'plan.md', '3'), module('rail.other', 'Not in the layout', 'x'), module('side.bar', 'Sidebar Module', 'y')].map((item) =>
    item.id === 'side.bar' ? { ...item, place: 'sidebar' as const } : item,
  ),
  railParts: [],
} as unknown as Extensions;

function renderRail(collapsed: string[] = []) {
  const onCollapsed = vi.fn();
  const onTree = vi.fn();
  render(<RailPlace extensions={extensions} tree={col('rail.out', 'unknown.id', 'rail.env')} sessionId="s1" collapsed={collapsed} onCollapsed={onCollapsed} focus={null} onTree={onTree} />);
  return { onCollapsed, onTree };
}

test('the rail shows the Modules of its layout in that order, skips an unknown ID, and shows each header value', () => {
  renderRail();

  expect(screen.getAllByRole('region').map((region) => region.getAttribute('aria-label'))).toEqual(['Outputs', 'Environment']);
  expect(within(screen.getByRole('region', { name: 'Outputs' })).getByText('3')).toBeTruthy();
  expect(screen.getByText('plan.md')).toBeTruthy();
});

test('a click on a title collapses or opens its Module, and Alt+click collapses all, or opens all when all are collapsed', () => {
  const open = renderRail();
  fireEvent.click(screen.getByRole('button', { name: /^Outputs(?! menu)/ }));
  fireEvent.click(screen.getByRole('button', { name: /^Environment(?! menu)/ }), { altKey: true });
  expect(open.onCollapsed.mock.calls).toEqual([[['rail.out']], [['rail.out', 'rail.env']]]);
  cleanup();

  const closed = renderRail(['rail.out', 'rail.env']);
  expect(screen.queryByText('plan.md')).toBeNull();
  expect(screen.getByRole('button', { name: /^Outputs(?! menu)/ }).getAttribute('aria-expanded')).toBe('false');
  fireEvent.click(screen.getByRole('button', { name: /^Environment(?! menu)/ }), { altKey: true });
  fireEvent.click(screen.getByRole('button', { name: /^Outputs(?! menu)/ }));
  expect(closed.onCollapsed.mock.calls).toEqual([[[]], [['rail.env']]]);
});

test('a Module that a command asks for comes into view one time, also when it joins the layout later, a rail that opens again keeps its place, and on a phone the Module stands at the top', () => {
  const went: unknown[] = [];
  Element.prototype.scrollIntoView = function (this: Element, options?: unknown) {
    went.push([this.getAttribute('aria-label'), options]);
  };
  const width = window.innerWidth;
  const rail = (tree: RailNode, at: number) => <RailPlace extensions={extensions} tree={tree} sessionId="s1" collapsed={[]} onCollapsed={vi.fn()} focus={{ id: 'rail.env', at }} onTree={vi.fn()} />;
  try {
    const { rerender } = render(rail(col('rail.out', 'rail.other'), 10));
    expect(went).toEqual([]);
    rerender(rail(col('rail.out', 'rail.other', 'rail.env'), 10));
    expect(went).toEqual([['Environment', { block: 'nearest' }]]);
    cleanup();
    render(rail(col('rail.out', 'rail.env'), 10));
    expect(went).toHaveLength(1);
    cleanup();
    window.innerWidth = 400;
    render(rail(col('rail.out', 'rail.env'), 20));
    expect(went.slice(1)).toEqual([['Environment', { block: 'start' }]]);
  } finally {
    window.innerWidth = width;
    delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
  }
});

test('the menu button of a head opens the menu of its Module, and a second press closes it', () => {
  renderRail();
  const button = screen.getByRole('button', { name: 'Outputs menu' });
  const press = (): void => {
    fireEvent.pointerDown(button);
    fireEvent.mouseDown(button);
    fireEvent.click(button);
  };
  press();
  expect(screen.getByRole('menuitem', { name: 'Remove' })).toBeTruthy();
  press();
  expect(screen.queryByRole('menuitem', { name: 'Remove' })).toBeNull();
  press();
  expect(screen.getByRole('menuitem', { name: 'Remove' })).toBeTruthy();
});

test('a right-click on a Module opens its menu with Remove, and "Add module" at the end of the stack lists the removed Modules', () => {
  const { onTree } = renderRail();

  fireEvent.contextMenu(screen.getByRole('region', { name: 'Outputs' }), { clientX: 3, clientY: 4 });
  fireEvent.click(screen.getByRole('menuitem', { name: 'Remove' }));
  expect(onTree).toHaveBeenLastCalledWith(col('unknown.id', 'rail.env'));

  fireEvent.click(screen.getByRole('button', { name: 'Add module' }));
  expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['Outputs', 'Not in the layout']);
  fireEvent.click(screen.getByRole('menuitem', { name: 'Not in the layout' }));
  expect(onTree).toHaveBeenLastCalledWith(col('unknown.id', 'rail.env', 'rail.other'));
});

test('a right-click that a Module body already handled opens no Module menu', () => {
  const own = vi.fn();
  const withMenu = {
    modules: [{ ...module('rail.out', 'Outputs', null), component: () => <button type="button" onContextMenu={(event) => (event.preventDefault(), own())}>report.md</button> }],
    railParts: [],
  } as unknown as Extensions;
  render(<RailPlace extensions={withMenu} tree="rail.out" sessionId="s1" collapsed={[]} onCollapsed={vi.fn()} focus={null} onTree={vi.fn()} />);

  fireEvent.contextMenu(screen.getByRole('button', { name: 'report.md' }), { clientX: 3, clientY: 4 });

  expect(own).toHaveBeenCalledOnce();
  expect(screen.queryByRole('menu')).toBeNull();
});

test('a rail part is an entry of "Add module" next to the removed Modules, it joins the column of the button, and a part that shows has Remove in its menu', () => {
  const onTree = vi.fn();
  const withPart = { ...extensions, railParts: [{ id: 'lot-map.map', extension: 'lot-map', title: 'Map', component: ({ sessionId }: { sessionId: string | null }) => <p>{`Map of ${sessionId}`}</p> }] } as unknown as Extensions;
  render(<RailPlace extensions={withPart} tree={col('rail.out', 'rail.env')} sessionId="s1" collapsed={[]} onCollapsed={vi.fn()} focus={null} onTree={onTree} />);
  expect(screen.queryByRole('region', { name: 'Map' })).toBeNull();

  fireEvent.click(screen.getByRole('button', { name: 'Add module' }));
  expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['Not in the layout', 'Map']);
  fireEvent.click(screen.getByRole('menuitem', { name: 'Map' }));
  expect(onTree).toHaveBeenLastCalledWith(col('rail.out', 'rail.env', 'lot-map.map'));
  expect(within(screen.getByRole('region', { name: 'Map' })).getByText('Map of s1')).toBeTruthy();

  fireEvent.contextMenu(screen.getByRole('region', { name: 'Map' }), { clientX: 3, clientY: 4 });
  fireEvent.click(screen.getByRole('menuitem', { name: 'Remove' }));
  expect(onTree).toHaveBeenLastCalledWith(col('rail.out', 'rail.env'));
  expect(screen.queryByRole('region', { name: 'Map' })).toBeNull();
});

const mapPart = { id: 'lot-map.map', extension: 'lot-map', title: 'Map', component: ({ sessionId }: { sessionId: string | null }) => <p>{`Map of ${sessionId}`}</p> };
const withMap = { ...extensions, railParts: [mapPart] } as unknown as Extensions;

const columnOf = (name: string): string | undefined => screen.getByRole('region', { name }).closest<HTMLElement>('[data-rail-column]')?.dataset.railColumn;

const shownColumns = (): string[] => [...document.querySelectorAll<HTMLElement>('[data-rail-column]')].map((column) => column.dataset.railColumn ?? '');

function renderColumns(layout: string[][]) {
  const onTree = vi.fn();
  const onCollapsed = vi.fn();
  const view = render(<RailPlace extensions={withMap} tree={treeOfColumns(layout)} sessionId="s1" collapsed={[]} onCollapsed={onCollapsed} focus={null} onTree={onTree} />);
  return { onTree, onCollapsed, view };
}

function columnRects() {
  return vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    if (this.dataset.testid === 'rail-columns') return new DOMRect(0, 0, 400, 600);
    const edge = this.dataset.dropEdge;
    if (edge !== undefined) return edge === 'left' ? new DOMRect(0, 0, 20, 600) : edge === 'right' ? new DOMRect(380, 0, 20, 600) : new DOMRect(0, edge === 'top' ? 0 : 580, 400, 20);
    const column = this.closest<HTMLElement>('[data-rail-column]');
    const x = Number(column?.dataset.railColumn ?? 0) * 200;
    if (this === column) return new DOMRect(x, 0, 190, 600);
    const item = this.closest<HTMLElement>('[data-drag-item]');
    const order = item === null ? 0 : [...(item.parentElement?.children ?? [])].indexOf(item);
    return new DOMRect(x, order * 100, 190, 90);
  });
}

const press = (element: HTMLElement, at: { x: number; y: number }): void => {
  fireEvent.pointerDown(element, { button: 0, pointerId: 1, clientX: at.x, clientY: at.y });
  fireEvent.pointerMove(window, { pointerId: 1, clientX: at.x, clientY: at.y + 10 });
};

const moveTo = (at: { x: number; y: number }): void => {
  fireEvent.pointerMove(window, { pointerId: 1, clientX: at.x, clientY: at.y });
};

const release = (at: { x: number; y: number }): void => {
  fireEvent.pointerUp(window, { pointerId: 1, clientX: at.x, clientY: at.y });
};

const title = (name: string): HTMLElement => within(screen.getByRole('region', { name })).getByRole('button', { name: new RegExp(`${name}(?! menu)`) });

const tick = (): Promise<void> => new Promise((done) => setTimeout(done, 0));

test('the default rail has two columns: the Map on the left and the Modules on the right', () => {
  renderColumns([['lot-map.map'], ['rail.out', 'rail.env']]);

  expect(shownColumns()).toEqual(['0', '1']);
  expect(columnOf('Map')).toBe('0');
  expect(columnOf('Outputs')).toBe('1');
  expect(columnOf('Environment')).toBe('1');
  expect(screen.getAllByRole('button', { name: 'Add module' }).map((button) => button.closest<HTMLElement>('[data-rail-column]')?.dataset.railColumn)).toEqual(['0', '1']);
});

test('a rail part that is in no column does not show, and "Add module" of a column puts it in that column', () => {
  const { onTree } = renderColumns([['rail.out'], ['rail.env']]);
  expect(screen.queryByRole('region', { name: 'Map' })).toBeNull();
  fireEvent.click(screen.getAllByRole('button', { name: 'Add module' })[0] as HTMLElement);
  fireEvent.click(screen.getByRole('menuitem', { name: 'Map' }));
  expect(onTree).toHaveBeenLastCalledWith({ dir: 'row', items: [col('rail.out', 'lot-map.map'), 'rail.env'], sizes: [null, null] });
  expect(columnOf('Map')).toBe('0');
});

test('a pointer drag moves a Module from one column to another, with a ghost and a drop preview while it moves, and a click after the drag does nothing', async () => {
  const rects = columnRects();
  const { onTree, onCollapsed } = renderColumns([['lot-map.map'], ['rail.out', 'rail.env']]);

  press(title('Environment'), { x: 300, y: 110 });
  expect(screen.getByTestId('drag-ghost').textContent).toContain('Environment');
  expect(screen.queryByTestId('drop-preview')).toBeNull();
  moveTo({ x: 100, y: 150 });
  expect(screen.getByTestId('drop-preview').dataset.zone).toBe('bottom');
  expect(screen.getByTestId('drop-preview').style.top).toBe('45px');
  release({ x: 100, y: 150 });
  fireEvent.click(title('Environment'));

  expect(onTree).toHaveBeenLastCalledWith({ dir: 'row', items: [col('lot-map.map', 'rail.env'), 'rail.out'], sizes: [null, null] });
  expect(onCollapsed).not.toHaveBeenCalled();
  expect(screen.queryByTestId('drag-ghost')).toBeNull();
  expect(screen.queryByTestId('drop-preview')).toBeNull();
  expect(columnOf('Environment')).toBe('0');
  rects.mockRestore();
  await tick();
});

test('a drag to an edge of the rail makes a new column or a full-width row there, and a column that loses its last element goes away', async () => {
  const rects = columnRects();
  const { onTree } = renderColumns([['lot-map.map'], ['rail.out', 'rail.env']]);

  press(screen.getByRole('heading', { name: 'Map' }), { x: 100, y: 10 });
  moveTo({ x: 390, y: 300 });
  expect(document.querySelector('[data-drop-edge="right"]')?.hasAttribute('data-target')).toBe(true);
  release({ x: 390, y: 300 });
  expect(onTree).toHaveBeenLastCalledWith({ dir: 'row', items: [col('rail.out', 'rail.env'), 'lot-map.map'], sizes: [1, 1] });
  expect(document.querySelectorAll('[data-drop-edge]')).toHaveLength(0);
  await tick();

  press(title('Environment'), { x: 100, y: 110 });
  moveTo({ x: 200, y: 590 });
  expect(document.querySelector('[data-drop-edge="bottom"]')?.hasAttribute('data-target')).toBe(true);
  release({ x: 200, y: 590 });
  expect(onTree).toHaveBeenLastCalledWith({ dir: 'column', items: [{ dir: 'row', items: ['rail.out', 'lot-map.map'], sizes: [1, 1] }, 'rail.env'], sizes: [null, null] });
  rects.mockRestore();
  await tick();
});

test('Esc cancels a drag, a drop outside the rail changes nothing, and a short press is still a click on the title', async () => {
  const rects = columnRects();
  const { onTree, onCollapsed } = renderColumns([['lot-map.map'], ['rail.out', 'rail.env']]);

  press(title('Environment'), { x: 300, y: 110 });
  moveTo({ x: 100, y: 150 });
  fireEvent.keyDown(window, { key: 'Escape' });
  expect(screen.queryByTestId('drag-ghost')).toBeNull();
  expect(screen.queryByTestId('drop-preview')).toBeNull();
  release({ x: 100, y: 150 });

  press(title('Environment'), { x: 300, y: 110 });
  moveTo({ x: 900, y: 150 });
  release({ x: 900, y: 150 });
  expect(onTree).not.toHaveBeenCalled();
  expect(columnOf('Environment')).toBe('1');
  await tick();

  fireEvent.pointerDown(title('Outputs'), { button: 0, pointerId: 1, clientX: 300, clientY: 10 });
  fireEvent.pointerMove(window, { pointerId: 1, clientX: 301, clientY: 11 });
  fireEvent.pointerUp(window, { pointerId: 1, clientX: 301, clientY: 11 });
  fireEvent.click(title('Outputs'));
  expect(onCollapsed).toHaveBeenLastCalledWith(['rail.out']);
  rects.mockRestore();
});

test('a column with only unknown elements takes no width, and a rail with nothing to show keeps one column with "Add module"', () => {
  const { view } = renderColumns([['off.part'], ['rail.out', 'rail.env']]);
  expect(shownColumns()).toEqual(['1']);

  view.rerender(<RailPlace extensions={withMap} tree={treeOfColumns([['off.part'], ['off.other']])} sessionId="s1" collapsed={[]} onCollapsed={vi.fn()} focus={null} onTree={vi.fn()} />);
  expect(shownColumns()).toEqual(['']);
  expect(screen.getByRole('button', { name: 'Add module' })).toBeTruthy();
});
