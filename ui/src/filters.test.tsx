import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, expect, onTestFinished, test, vi } from 'vitest';
import { keyMap } from '@harness/protocol/keys';
import { KeyMap, useKeyPart } from './keys.tsx';
import { DateFilter, ProjectFilter } from './filters.tsx';

afterEach(cleanup);

const projects = [
  { path: 'P:/motor', name: 'motor', sessions: 2 },
  { path: 'P:/alpha', name: 'Alpha', sessions: 5 },
];

function show(off: string[], none: boolean) {
  const onChange = vi.fn();
  render(
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <ProjectFilter projects={projects} off={off} none={none} onChange={onChange} />
    </KeyMap>,
  );
  return onChange;
}

test('the Project filter shows All Projects or N of M Projects, lists each Project with its count by name, and turns Projects off, all on, or none on', () => {
  let onChange = show([], false);
  fireEvent.click(screen.getByRole('button', { name: 'All Projects' }));
  const list = screen.getByRole('dialog', { name: 'Projects' });
  expect(within(list).getAllByRole('checkbox').map((box) => [box.closest('label')?.textContent, (box as HTMLInputElement).checked])).toEqual([
    ['Alphaonly5', true],
    ['motoronly2', true],
  ]);
  fireEvent.click(within(list).getAllByRole('checkbox')[1] as HTMLElement);
  expect(onChange).toHaveBeenLastCalledWith(['P:/motor'], false);
  fireEvent.click(within(list).getAllByRole('button', { name: 'only' })[1] as HTMLElement);
  expect(onChange).toHaveBeenLastCalledWith(['P:/alpha'], false);
  fireEvent.click(within(list).getByRole('button', { name: 'Select none' }));
  expect(onChange).toHaveBeenLastCalledWith([], true);
  cleanup();

  onChange = show(['P:/motor'], false);
  expect(screen.getByRole('button', { name: 'Alpha' })).toBeTruthy();
  cleanup();
  onChange = show([], true);
  fireEvent.click(screen.getByRole('button', { name: '0 of 2 Projects' }));
  fireEvent.click(within(screen.getByRole('dialog', { name: 'Projects' })).getAllByRole('checkbox')[0] as HTMLElement);
  expect(onChange).toHaveBeenLastCalledWith(['P:/motor'], false);
  fireEvent.click(screen.getByRole('button', { name: 'Select all' }));
  expect(onChange).toHaveBeenLastCalledWith([], false);
});

test('the field of the Project list takes the focus, also in a short list, Esc closes the list, and its chip closes it too', () => {
  show([], false);
  const chip = screen.getByRole('button', { name: 'All Projects' });
  fireEvent.click(chip);
  expect(document.activeElement).toBe(screen.getByRole('searchbox', { name: 'Find a Project' }));
  fireEvent.keyDown(document.activeElement as Element, { key: 'Escape', code: 'Escape' });
  expect(screen.queryByRole('dialog', { name: 'Projects' })).toBeNull();
  fireEvent.click(chip);
  fireEvent.mouseDown(chip);
  fireEvent.click(chip);
  expect(screen.queryByRole('dialog', { name: 'Projects' })).toBeNull();
});

test('Enter in the field of a long Project list shows only the Projects that it finds, and the arrow keys move between the field and the rows', () => {
  const many = [...Array.from({ length: 11 }, (_, at) => ({ path: `P:/tool-${at + 10}`, name: `tool-${at + 10}`, sessions: 1 })), ...projects];
  const onChange = vi.fn();
  const openRow = vi.fn();
  const Page = ({ children }: { children: ReactNode }) => <div ref={useKeyPart('Sidebar', { 'sidebar.open': openRow })}>{children}</div>;
  render(
    <KeyMap rows={keyMap} runCommand={() => {}}>
      <Page>
        <ProjectFilter projects={many} off={[]} none={false} onChange={onChange} />
      </Page>
    </KeyMap>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'All Projects' }));
  const field = screen.getByRole('searchbox', { name: 'Find a Project' });
  fireEvent.keyDown(field, { key: 'Enter' });
  expect(onChange).not.toHaveBeenCalled();
  fireEvent.keyDown(field, { key: 'ArrowDown' });
  expect(document.activeElement).toBe(screen.getAllByRole('checkbox')[0]);
  fireEvent.keyDown(document.activeElement as Element, { key: 'Enter', code: 'Enter' });
  fireEvent.keyDown(document.activeElement as Element, { key: 'ArrowUp' });
  expect(document.activeElement).toBe(field);
  fireEvent.keyDown(field, { key: 'Enter', code: 'Enter' });
  expect(openRow).not.toHaveBeenCalled();
  fireEvent.change(field, { target: { value: 'mot' } });
  expect(fireEvent.keyDown(field, { key: 'Enter' })).toBe(false);
  expect(onChange).toHaveBeenLastCalledWith(['P:/alpha', ...many.slice(0, 11).map((project) => project.path)], false);
  expect(screen.queryByRole('dialog', { name: 'Projects' })).toBeNull();
});

test('the date filter offers the ranges of the Stats graph, and Custom shows the from and to days', () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 10, 20, 12) });
  onTestFinished(() => void vi.useRealTimers());
  const onChange = vi.fn();
  const { rerender } = render(<DateFilter value={{ range: 'all', from: null, to: null }} onChange={onChange} />);
  fireEvent.click(screen.getByRole('combobox', { name: 'Date range' }));
  expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual(['Today', '7 days', '30 days', 'This month', 'This year', 'All time', 'Custom']);
  fireEvent.click(screen.getByRole('option', { name: 'Custom' }));
  expect(onChange).toHaveBeenLastCalledWith({ range: 'custom', from: null, to: null });
  rerender(<DateFilter value={{ range: 'custom', from: null, to: null }} onChange={onChange} />);
  fireEvent.click(screen.getByRole('button', { name: 'From' }));
  fireEvent.click(screen.getByRole('dialog', { name: 'From' }).querySelector('[data-day="2026-11-01"]') ?? document.body);
  expect(onChange).toHaveBeenLastCalledWith({ range: 'custom', from: new Date(2026, 10, 1).getTime(), to: null });
});
