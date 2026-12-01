import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, onTestFinished, test, vi } from 'vitest';
import { keyMap } from '@harness/protocol/keys';
import { KeyMap } from './keys.tsx';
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
    ['Alpha5', true],
    ['motor2', true],
  ]);
  fireEvent.click(within(list).getAllByRole('checkbox')[1] as HTMLElement);
  expect(onChange).toHaveBeenLastCalledWith(['P:/motor'], false);
  fireEvent.click(within(list).getByRole('button', { name: 'Select none' }));
  expect(onChange).toHaveBeenLastCalledWith([], true);
  cleanup();

  onChange = show(['P:/motor'], false);
  expect(screen.getByRole('button', { name: '1 of 2 Projects' })).toBeTruthy();
  cleanup();
  onChange = show([], true);
  fireEvent.click(screen.getByRole('button', { name: '0 of 2 Projects' }));
  fireEvent.click(within(screen.getByRole('dialog', { name: 'Projects' })).getAllByRole('checkbox')[0] as HTMLElement);
  expect(onChange).toHaveBeenLastCalledWith(['P:/motor'], false);
  fireEvent.click(screen.getByRole('button', { name: 'Select all' }));
  expect(onChange).toHaveBeenLastCalledWith([], false);
});

test('the Project list takes the focus, Esc closes it, and its chip closes it too', () => {
  show([], false);
  const chip = screen.getByRole('button', { name: 'All Projects' });
  fireEvent.click(chip);
  expect(document.activeElement?.textContent).toBe('Select all');
  fireEvent.keyDown(document.activeElement as Element, { key: 'Escape', code: 'Escape' });
  expect(screen.queryByRole('dialog', { name: 'Projects' })).toBeNull();
  fireEvent.click(chip);
  fireEvent.mouseDown(chip);
  fireEvent.click(chip);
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
