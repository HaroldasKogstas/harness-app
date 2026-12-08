import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import type { ModuleProps } from '@harness/extension-api';
import { defaultStatusLine } from '@harness/protocol/settings';
import { addStatusRow, addToRow, placeStatusLine, removeStatusRow, resizeInLayout, StatusLine, statusRowsOf, type Extensions } from './extensions.tsx';

afterEach(cleanup);

const module = (id: string, slots: 1 | 2, component: (props: ModuleProps) => React.JSX.Element = ({ sessionId }) => <p>{`${id} ${sessionId ?? '—'}`}</p>) => ({
  id,
  extension: id.split('.')[0] ?? '',
  place: 'status-line' as const,
  title: id,
  slots,
  component,
});

const extensions = (modules: Extensions['modules']): Extensions => ({ modules, pages: [], commands: [], runCommand: async () => false, settingsSections: [], settingIssues: () => [], chatRenderers: [], panes: [], chatHeaderItems: [], chatStripItems: [], turnEndItems: [], backgrounds: [], windowBackgrounds: [], newSessionActions: [], railParts: [] });

const area = (name: string): string => {
  const { row, column, span } = (screen.getByRole('region', { name }) as HTMLElement).dataset;
  return `row ${row} column ${column} span ${span}`;
};

test('the grid fills row by row from the left, skips an ID that it does not know, and shows "Add a module" in each free slot', () => {
  render(
    <StatusLine
      extensions={extensions([module('x.wide', 2), module('x.one', 1), module('x.other', 2)])}
      layout={['x.wide', 'x.unknown', 'x.one', 'x.other']}
      sessionId="s1"
    />,
  );

  expect([area('x.wide'), area('x.one'), area('x.other')]).toEqual(['row 1 column 1 span 2', 'row 1 column 3 span 1', 'row 1 column 4 span 2']);
  expect(screen.getAllByRole('button', { name: 'Add a module' })).toHaveLength(11);
  expect(screen.getAllByText('Empty slot')).toHaveLength(11);
  expect(screen.getByText('x.one s1')).toBeTruthy();
});

test('a 2-slot Module that does not fit at the end of a row goes to the next row, and a Module that fits nowhere stays out', () => {
  const ones = Array.from({ length: 7 }, (_, index) => module(`x.one${index}`, 1));
  const wides = Array.from({ length: 5 }, (_, index) => module(`x.wide${index}`, 2));
  render(<StatusLine extensions={extensions([...ones, ...wides])} layout={[...ones, ...wides].map((item) => item.id)} sessionId={null} />);

  expect(area('x.wide0')).toBe('row 2 column 1 span 2');
  expect(area('x.wide3')).toBe('row 2 column 7 span 2');
  expect(screen.queryByRole('region', { name: 'x.wide4' })).toBeNull();
  expect(screen.getAllByRole('button', { name: 'Add a module' })).toHaveLength(1);
});

test('each Module renders in its own error boundary', () => {
  const broken = module('y.broken', 1, () => {
    throw new Error('made up');
  });
  render(<StatusLine extensions={extensions([broken, module('x.one', 1)])} layout={['y.broken', 'x.one']} sessionId="s1" />);

  expect(screen.getByRole('region', { name: 'y.broken' }).textContent).toContain('made up');
  expect(screen.getByText('x.one s1')).toBeTruthy();
});

test('addToRow puts an ID at the end of its row, and keeps the IDs that it does not know', () => {
  expect(addToRow(['a', 'off.x', '|', 'b'], 'c', 0)).toEqual(['a', 'off.x', 'c', '|', 'b']);
  expect(addToRow(['a', 'off.x', '|', 'b'], 'a', 1)).toEqual(['off.x', '|', 'b', 'a']);
  expect(addToRow(['a', '|', '|', 'b'], 'c', 1)).toEqual(['a', '|', 'c', '|', 'b']);
});

test('the stored list gives as many rows as the setting: the default list keeps each Module in its place, more rows are empty, and fewer rows move Modules up from the last row', () => {
  const known = defaultStatusLine.filter((id) => id !== '|').map((id) => module(id, 1));
  const spots = (layout: readonly string[], count: number, sizes: Record<string, '1x1' | '2x1' | '1x2' | '2x2'> = {}) => placeStatusLine(layout, known, sizes, count).placed.map((spot) => `${spot.module.id}@${spot.at}`);
  const today = placeStatusLine(defaultStatusLine, known).placed.map((spot) => `${spot.module.id}@${spot.at}`);

  expect(today.slice(0, 1).concat(today.slice(8, 9))).toEqual(['status-line.session@0', 'status-line.weekly@8']);
  expect(spots(defaultStatusLine, 2)).toEqual(today);
  expect(statusRowsOf(defaultStatusLine, known, {}, 4)).toEqual([...defaultStatusLine, '|', '|']);
  expect(spots(defaultStatusLine, 4)).toEqual(today);
  expect(placeStatusLine(defaultStatusLine, known, {}, 4).free).toEqual(Array.from({ length: 16 }, (_, index) => index + 16));
  expect(statusRowsOf(defaultStatusLine, known, {}, 1)).toEqual(defaultStatusLine.slice(0, 8));

  const ones = Array.from({ length: 6 }, (_, index) => module(`x.m${index}`, 1));
  const few = ['x.m0', '|', 'x.m1', 'x.m2', '|', 'x.m3', 'off.x'];
  expect(statusRowsOf(few, ones, {}, 2)).toEqual(['x.m0', '|', 'x.m1', 'x.m2', 'x.m3', 'off.x']);
  expect(statusRowsOf(few, ones, {}, 1)).toEqual(['x.m0', 'x.m1', 'x.m2', 'x.m3', 'off.x']);
  const tall = placeStatusLine(['x.m0', '|', 'x.m1'], ones, { 'x.m0': '1x2' }, 1).placed;
  expect(tall.map((spot) => `${spot.module.id}@${spot.at}:${spot.height}`)).toEqual(['x.m0@0:1', 'x.m1@1:1']);
  expect(spots(defaultStatusLine, 2, { 'status-line.session': '1x2' }).slice(0, 2)).toEqual(['status-line.session@0', 'status-line.git@1']);
});

test('a removed row moves its Modules to the free slots of the nearest rows, the row above first, and only a Module with no free slot in any row leaves the list', () => {
  const ones = Array.from({ length: 16 }, (_, index) => module(`x.m${index}`, 1));
  const ids = ones.map((item) => item.id);
  const full = [...ids.slice(0, 8), '|', 'x.m8', 'x.m9', '|', 'x.m10', 'x.m11', 'off.x'];

  expect(removeStatusRow(full, ones, {}, 2)).toEqual([...ids.slice(0, 8), '|', 'x.m8', 'x.m9', 'x.m10', 'x.m11', 'off.x']);
  expect(removeStatusRow(full, ones, {}, 1)).toEqual([...ids.slice(0, 8), '|', 'x.m10', 'x.m11', 'off.x', 'x.m8', 'x.m9']);
  expect(removeStatusRow(full, ones, {}, 0)).toEqual(['x.m8', 'x.m9', ...ids.slice(0, 6), '|', 'x.m10', 'x.m11', 'off.x', 'x.m6', 'x.m7']);
  expect(removeStatusRow([...ids.slice(0, 8), '|', ...ids.slice(8, 16), '|'], ones, {}, 0)).toEqual([...ids.slice(8, 16), '|', ...ids.slice(0, 8)]);
  expect(removeStatusRow([...ids.slice(0, 8), '|', ...ids.slice(8, 16)], ones, {}, 0)).toEqual(ids.slice(8, 16));
  expect(statusRowsOf([...ids.slice(0, 8), '|', ...ids.slice(8, 15), '|', 'x.m15'], ones, {}, 2)).toEqual([...ids.slice(0, 8), '|', ...ids.slice(8, 16)]);
  expect(removeStatusRow(['x.m0'], ones, {}, 0)).toEqual(['x.m0']);
  expect(addStatusRow(['x.m0', '|', 'x.m1'], 1)).toEqual(['x.m0', '|', '|', 'x.m1']);
  expect(addStatusRow(['x.m0', '|', 'x.m1'], 0)).toEqual(['|', 'x.m0', '|', 'x.m1']);
  expect(addStatusRow(['x.m0'], 1)).toEqual(['x.m0', '|']);
});

function editable(layout: string[]) {
  const onLayout = vi.fn();
  render(<StatusLine extensions={extensions([module('x.wide', 2), module('x.one', 1), module('x.other', 2), module('x.words', 1)])} layout={layout} sessionId="s1" onLayout={onLayout} />);
  return onLayout;
}

test('a right-click on a Module opens its menu with Remove, and an empty slot adds a removed Module in its place', () => {
  const onLayout = editable(['x.wide', 'off.gone', 'x.one']);

  fireEvent.contextMenu(screen.getByRole('region', { name: 'x.one' }), { clientX: 4, clientY: 5 });
  fireEvent.click(screen.getByRole('menuitem', { name: 'Remove' }));
  expect(onLayout).toHaveBeenLastCalledWith(['x.wide', 'off.gone', '|']);

  fireEvent.click(screen.getAllByRole('button', { name: 'Add a module' })[0] as HTMLElement);
  expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['x.one', 'x.other', 'x.words', 'Add a row above', 'Add a row below', 'Remove this row']);
  fireEvent.click(screen.getByRole('menuitem', { name: 'x.words' }));
  expect(onLayout).toHaveBeenLastCalledWith(['x.wide', 'off.gone', 'x.words', '|']);
});

test('a Module that declares options gets their values, and its menu holds each option with its values and Remove, in one menu', () => {
  const onOptions = vi.fn();
  const counted = {
    ...module('x.words', 1, ({ options }) => <p>{`count ${options?.count ?? 'none'}`}</p>),
    options: [{ id: 'count', title: 'Count', values: [{ id: 'all', title: 'All' }, { id: 'mine', title: 'Mine' }] }],
  };
  const view = render(<StatusLine extensions={extensions([counted, module('x.one', 1)])} layout={['x.words', 'x.one']} sessionId="s1" onLayout={vi.fn()} options={{}} onOptions={onOptions} />);
  expect(screen.getByText('count all')).toBeTruthy();

  fireEvent.contextMenu(screen.getByRole('region', { name: 'x.words' }), { clientX: 4, clientY: 5 });
  expect(screen.getAllByRole('menu')).toHaveLength(1);
  fireEvent.click(screen.getByRole('menuitem', { name: 'Count: All' }));
  expect([...screen.getByRole('menu', { name: 'Count: All' }).querySelectorAll('[role^="menuitem"]')].map((item) => [item.textContent, item.getAttribute('aria-checked')])).toEqual([
    ['All✓', 'true'],
    ['Mine', 'false'],
  ]);
  expect([...screen.getByRole('menu', { name: 'Module menu' }).querySelectorAll('[role^="menuitem"]')].filter((item) => item.closest('[role="menu"]')?.getAttribute('aria-label') === 'Module menu').map((item) => [item.textContent, item.getAttribute('aria-checked')])).toEqual([
    ['Count: All▸', null],
    ['1×1 (default)✓', 'true'],
    ['2×1 (wide)', 'false'],
    ['1×2 (tall)', 'false'],
    ['2×2 (wide and tall)', 'false'],
    ['Add a row above', null],
    ['Add a row below', null],
    ['Remove this row', null],
    ['Remove', null],
  ]);
  fireEvent.click(screen.getByRole('menuitemcheckbox', { name: 'Mine' }));
  expect(onOptions).toHaveBeenLastCalledWith({ 'x.words': { count: 'mine' } });

  view.rerender(<StatusLine extensions={extensions([counted, module('x.one', 1)])} layout={['x.words', 'x.one']} sessionId="s1" onLayout={vi.fn()} options={{ 'x.words': { count: 'mine' }, 'x.gone': { a: 'b' } }} onOptions={onOptions} />);
  expect(screen.getByText('count mine')).toBeTruthy();
  fireEvent.contextMenu(screen.getByRole('region', { name: 'x.words' }), { clientX: 4, clientY: 5 });
  fireEvent.click(screen.getByRole('menuitem', { name: 'Count: Mine' }));
  fireEvent.click(screen.getByRole('menuitemcheckbox', { name: 'All' }));
  expect(onOptions).toHaveBeenLastCalledWith({ 'x.gone': { a: 'b' } });

  fireEvent.contextMenu(screen.getByRole('region', { name: 'x.one' }), { clientX: 4, clientY: 5 });
  expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['Add a row above', 'Add a row below', 'Remove this row', 'Remove']);
  expect(screen.getAllByRole('menuitemcheckbox')).toHaveLength(4);
});

test('a Module option with toggles shows each value as a check item in the Module menu, saves only a change from all on, and keeps at least one value on', () => {
  const onOptions = vi.fn();
  const counted = {
    ...module('x.words', 1, ({ options }) => <p>{`count ${options?.count ?? 'none'}`}</p>),
    options: [{ id: 'count', title: 'Count', multi: true, values: [{ id: 'mine', title: 'Mine' }, { id: 'claude', title: "Claude's" }, { id: 'all', title: 'Total' }] }],
  };
  const view = render(<StatusLine extensions={extensions([counted])} layout={['x.words']} sessionId="s1" onLayout={vi.fn()} options={{}} onOptions={onOptions} />);
  expect(screen.getByText('count mine,claude,all')).toBeTruthy();

  fireEvent.contextMenu(screen.getByRole('region', { name: 'x.words' }), { clientX: 4, clientY: 5 });
  expect(screen.getAllByRole('menuitemcheckbox').slice(0, 3).map((item) => [item.textContent, item.getAttribute('aria-checked')])).toEqual([
    ['Mine✓', 'true'],
    ["Claude's✓", 'true'],
    ['Total✓', 'true'],
  ]);
  fireEvent.click(screen.getByRole('menuitemcheckbox', { name: 'Mine' }));
  expect(onOptions).toHaveBeenLastCalledWith({ 'x.words': { count: 'claude,all' } });

  view.rerender(<StatusLine extensions={extensions([counted])} layout={['x.words']} sessionId="s1" onLayout={vi.fn()} options={{ 'x.words': { count: 'all' } }} onOptions={onOptions} />);
  expect(screen.getByText('count all')).toBeTruthy();
  fireEvent.contextMenu(screen.getByRole('region', { name: 'x.words' }), { clientX: 4, clientY: 5 });
  expect(screen.getByRole('menuitemcheckbox', { name: 'Total' }).getAttribute('aria-disabled')).toBe('true');
  fireEvent.click(screen.getByRole('menuitemcheckbox', { name: 'Total' }));
  expect(onOptions).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('menuitemcheckbox', { name: 'Mine' }));
  expect(onOptions).toHaveBeenLastCalledWith({ 'x.words': { count: 'mine,all' } });

  view.rerender(<StatusLine extensions={extensions([counted])} layout={['x.words']} sessionId="s1" onLayout={vi.fn()} options={{ 'x.words': { count: 'mine,claude' } }} onOptions={onOptions} />);
  fireEvent.contextMenu(screen.getByRole('region', { name: 'x.words' }), { clientX: 4, clientY: 5 });
  fireEvent.click(screen.getByRole('menuitemcheckbox', { name: 'Total' }));
  expect(onOptions).toHaveBeenLastCalledWith({});
});

test('a tall Module takes its column in both rows, a 2×2 Module takes two columns in both rows, and a size that fits nowhere in its place moves the Module to the nearest place where it fits', () => {
  const ones = Array.from({ length: 9 }, (_, index) => module(`x.m${index}`, 1));
  const ids = ones.map((item) => item.id);
  const spots = (sizes: Record<string, '1x1' | '2x1' | '1x2' | '2x2'>, layout = ids) => placeStatusLine(layout, ones, sizes).placed.map((spot) => `${spot.module.id}@${spot.at}:${spot.span}x${spot.height}`);

  expect(spots({ 'x.m1': '1x2', 'x.m2': '2x2' }).slice(0, 5)).toEqual(['x.m0@0:1x1', 'x.m1@1:1x2', 'x.m2@2:2x2', 'x.m3@4:1x1', 'x.m4@5:1x1']);
  expect(spots({ 'x.m1': '1x2', 'x.m2': '2x2' }).at(-1)).toBe('x.m8@12:1x1');
  expect(spots({ 'x.m8': '1x2' }).some((spot) => spot.startsWith('x.m8'))).toBe(false);
  expect(resizeInLayout(ids, ones, {}, 'x.m8', '1x2')).toEqual(['x.m8', ...ids.slice(0, 8), '|']);
  expect(resizeInLayout(ids, ones, {}, 'x.m1', '2x1')).toEqual(['x.m0', ...ids.slice(2, 8), '|', 'x.m8', 'x.m1']);
  expect(resizeInLayout(['x.m0', '|', 'x.m1'], ones, {}, 'x.m1', '2x1')).toEqual(['x.m0', '|', 'x.m1']);
});

test('each row is its own list: a Module that leaves the top row moves only the Modules right of it, and a stored list with no row break keeps the row of each Module', () => {
  const ones = Array.from({ length: 11 }, (_, index) => module(`x.m${index}`, 1));
  const ids = ones.map((item) => item.id);
  const rows = (layout: string[], sizes: Record<string, '1x1' | '2x1' | '1x2' | '2x2'> = {}) => placeStatusLine(layout, ones, sizes).placed.map((spot) => `${spot.module.id}@${spot.at}`);

  expect(statusRowsOf(ids, ones)).toEqual([...ids.slice(0, 8), '|', ...ids.slice(8)]);
  expect(statusRowsOf(ids, ones, { 'x.m0': '2x2' })).toEqual([...ids.slice(0, 7), '|', ...ids.slice(7)]);
  expect(statusRowsOf(['a', '|', 'b', '|', 'c'], ones)).toEqual(['a', '|', 'b', 'c']);
  const split = statusRowsOf(ids, ones);
  expect(rows(split.filter((id) => id !== 'x.m2'))).toEqual([...ids.slice(0, 2).map((id, at) => `${id}@${at}`), ...ids.slice(3, 8).map((id, at) => `${id}@${at + 2}`), 'x.m8@8', 'x.m9@9', 'x.m10@10']);
  expect(rows(split, { 'x.m0': '1x2' })).toEqual([...ids.slice(0, 8).map((id, at) => `${id}@${at}`), 'x.m8@9', 'x.m9@10', 'x.m10@11']);
  expect(rows(['x.m0', 'x.m1', '|', 'x.m2'], { 'x.m2': '1x2' })).toEqual(['x.m0@0', 'x.m1@1']);
});

test('the Module menu shows the four sizes with the default marked, and a pick saves only a size that differs from the default', () => {
  const onLayout = vi.fn();
  const onSizes = vi.fn();
  const ones = Array.from({ length: 9 }, (_, index) => module(`x.m${index}`, 1));
  const view = render(<StatusLine extensions={extensions(ones)} layout={ones.map((item) => item.id)} sessionId="s1" onLayout={onLayout} sizes={{}} onSizes={onSizes} />);

  fireEvent.contextMenu(screen.getByRole('region', { name: 'x.m8' }), { clientX: 4, clientY: 5 });
  expect(screen.getAllByRole('menuitemcheckbox').map((item) => [item.textContent, item.getAttribute('aria-checked')])).toEqual([
    ['1×1 (default)✓', 'true'],
    ['2×1 (wide)', 'false'],
    ['1×2 (tall)', 'false'],
    ['2×2 (wide and tall)', 'false'],
  ]);
  fireEvent.click(screen.getByRole('menuitemcheckbox', { name: '1×2 (tall)' }));
  expect(onSizes).toHaveBeenLastCalledWith({ 'x.m8': '1x2' });
  expect(onLayout).toHaveBeenLastCalledWith(['x.m8', ...ones.slice(0, 8).map((item) => item.id), '|']);
  expect(screen.getByRole('region', { name: 'x.m8' }).dataset.height).toBe('2');

  view.rerender(<StatusLine extensions={extensions(ones)} layout={['x.m8', ...ones.slice(0, 8).map((item) => item.id)]} sessionId="s1" onLayout={onLayout} sizes={{ 'x.m8': '1x2' }} onSizes={onSizes} />);
  fireEvent.contextMenu(screen.getByRole('region', { name: 'x.m8' }), { clientX: 4, clientY: 5 });
  fireEvent.click(screen.getByRole('menuitemcheckbox', { name: '1×1 (default)' }));
  expect(onSizes).toHaveBeenLastCalledWith({});
});

function gridOf(container: HTMLElement) {
  return vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    return this === container ? new DOMRect(0, 0, 800, 100) : new DOMRect(0, 0, 100, 50);
  });
}

const drag = (element: HTMLElement, from: { x: number; y: number }, to: { x: number; y: number }): void => {
  fireEvent.pointerDown(element, { button: 0, pointerId: 1, clientX: from.x, clientY: from.y });
  fireEvent.pointerMove(window, { pointerId: 1, clientX: from.x + 10, clientY: from.y });
  fireEvent.pointerMove(window, { pointerId: 1, clientX: to.x, clientY: to.y });
};

test('a pointer drag moves a Module to the place nearest the pointer, with a ghost and a slot while it moves, and Esc puts it back', async () => {
  const onLayout = vi.fn();
  const { container } = render(<StatusLine extensions={extensions([module('x.wide', 2), module('x.one', 1), module('x.other', 2)])} layout={['x.wide', 'x.one', 'x.other']} sessionId="s1" onLayout={onLayout} />);
  const rects = gridOf(container);

  drag(screen.getByRole('region', { name: 'x.other' }), { x: 350, y: 25 }, { x: 50, y: 25 });
  expect(screen.getByTestId('drag-ghost').textContent).toBe('x.other s1');
  expect(screen.getByTestId('drag-slot').style.gridColumn).toBe('1 / span 2');
  expect(screen.getByTestId('drag-slot').dataset.target).toBe('');
  fireEvent.pointerUp(window, { pointerId: 1, clientX: 50, clientY: 25 });
  expect(onLayout).toHaveBeenLastCalledWith(['x.other', 'x.wide', 'x.one', '|']);
  expect(screen.queryByTestId('drag-ghost')).toBeNull();
  expect(screen.queryByTestId('drag-slot')).toBeNull();

  drag(screen.getByRole('region', { name: 'x.wide' }), { x: 250, y: 25 }, { x: 750, y: 75 });
  fireEvent.pointerUp(window, { pointerId: 1, clientX: 750, clientY: 75 });
  expect(onLayout).toHaveBeenLastCalledWith(['x.other', 'x.one', '|', 'x.wide']);

  drag(screen.getByRole('region', { name: 'x.one' }), { x: 250, y: 25 }, { x: 50, y: 25 });
  fireEvent.keyDown(window, { key: 'Escape' });
  expect(screen.queryByTestId('drag-ghost')).toBeNull();
  fireEvent.pointerUp(window, { pointerId: 1, clientX: 50, clientY: 25 });
  expect(onLayout).toHaveBeenCalledTimes(2);

  drag(screen.getByRole('region', { name: 'x.one' }), { x: 250, y: 25 }, { x: 50, y: 400 });
  expect(screen.getByTestId('drag-slot').dataset.target).toBeUndefined();
  fireEvent.pointerUp(window, { pointerId: 1, clientX: 50, clientY: 400 });
  expect(onLayout).toHaveBeenCalledTimes(2);
  rects.mockRestore();
  await new Promise((done) => setTimeout(done, 0));
});

test('a Module that does not fit in the free slots stays in the "Add module" list', () => {
  const ones = Array.from({ length: 7 }, (_, index) => module(`x.one${index}`, 1));
  const wides = Array.from({ length: 4 }, (_, index) => module(`x.wide${index}`, 2));
  render(<StatusLine extensions={extensions([...ones, ...wides, module('x.big', 2)])} layout={[...ones, ...wides, module('x.big', 2)].map((item) => item.id)} sessionId={null} onLayout={vi.fn()} />);

  expect(screen.queryByRole('region', { name: 'x.big' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Add a module' }));
  expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['x.big', 'Add a row above', 'Add a row below', 'Remove this row']);
});
