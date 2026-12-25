import { useState } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import './index.css';
import { Checkbox, Select } from './controls.tsx';
import { PanelZoomsContext, Zoomed } from './zoom.tsx';

afterEach(cleanup);

const many = Array.from({ length: 40 }, (_, index) => ({ value: `p${index}`, label: `Project ${index}` }));

function Picker({ start = 'p0' }: { start?: string }) {
  const [value, setValue] = useState(start);
  return <Select label="Folder" value={value} options={many} onChange={(next) => setValue(next)} />;
}

test('the list opens below the Select, and above it when the room below is short; a long list scrolls to the chosen option', async () => {
  await page.viewport(800, 600);
  render(
    <>
      <div className="absolute top-[20px] left-[20px]">
        <Picker />
      </div>
      <div className="absolute top-[540px] left-[300px]">
        <Picker start="p30" />
      </div>
    </>,
  );
  const [top, bottom] = screen.getAllByRole('combobox', { name: 'Folder' }) as [HTMLElement, HTMLElement];
  await userEvent.click(top);
  const below = screen.getByRole('listbox').getBoundingClientRect();
  expect(below.top).toBeGreaterThan(top.getBoundingClientRect().bottom);
  expect(below.height).toBeLessThanOrEqual(288);
  await userEvent.click(bottom);
  expect(screen.getAllByRole('listbox')).toHaveLength(1);
  const list = screen.getByRole('listbox');
  const box = list.getBoundingClientRect();
  expect(box.bottom).toBeLessThan(bottom.getBoundingClientRect().top);
  expect(box.top).toBeGreaterThanOrEqual(0);
  expect(list.scrollHeight).toBeGreaterThan(list.clientHeight);
  const field = screen.getByRole('searchbox').getBoundingClientRect();
  expect(field.top).toBeGreaterThanOrEqual(box.bottom - 1);
  expect(bottom.getBoundingClientRect().top - field.bottom).toBeLessThan(12);
  const chosen = screen.getByRole('option', { name: 'Project 30' }).getBoundingClientRect();
  expect(chosen.top).toBeGreaterThanOrEqual(box.top);
  expect(chosen.bottom).toBeLessThanOrEqual(box.bottom + 1);
});

test('a list of more than 10 options has a search field: a letter on the closed Select goes into it, the width of the list stays and its height follows the rows, Esc clears the text and then closes, and Enter picks the best match', async () => {
  await page.viewport(800, 600);
  render(<Picker />);
  const button = screen.getByRole('combobox', { name: 'Folder' });
  const size = (): number[] => {
    const box = screen.getByRole('listbox').getBoundingClientRect();
    return [box.width, box.height];
  };
  button.focus();
  await userEvent.keyboard('3');
  const field = screen.getByRole('searchbox') as HTMLInputElement;
  expect([document.activeElement === field, field.value]).toEqual([true, '3']);
  const before = size();
  await userEvent.keyboard('7');
  expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual(['Project 37']);
  await userEvent.keyboard(' x');
  expect([screen.queryAllByRole('option').length, screen.getByRole('listbox').textContent]).toEqual([0, 'No match']);
  expect([size()[0], (size()[1] ?? 0) < 40]).toEqual([before[0], true]);
  await userEvent.keyboard('{Enter}');
  expect(field.value).toBe('37 x');
  await userEvent.keyboard('{Escape}');
  expect([field.value, screen.getAllByRole('option').length]).toEqual(['', 40]);
  await userEvent.keyboard('{Escape}');
  expect([screen.queryByRole('listbox'), document.activeElement]).toEqual([null, button]);
  await userEvent.keyboard('12{Enter}');
  expect([screen.queryByRole('listbox'), document.activeElement, button.dataset.value]).toEqual([null, button, 'p12']);
});

test('a pick in a Select inside a label closes the list and does not open it again', async () => {
  render(
    <label className="flex items-center gap-2">
      Folder
      <Picker />
    </label>,
  );
  await userEvent.click(screen.getByRole('combobox', { name: 'Folder' }));
  await userEvent.click(screen.getByRole('option', { name: 'Project 3' }));
  expect(screen.queryByRole('listbox')).toBeNull();
  expect(screen.getByRole('combobox', { name: 'Folder' }).getAttribute('data-value')).toBe('p3');
});

test('in a zoomed panel, the list opens right under the Select at the zoom of the panel', async () => {
  await page.viewport(800, 600);
  render(
    <PanelZoomsContext value={{ sidebar: 150 }}>
      <Zoomed panel="sidebar" className="relative h-[500px] w-[500px] p-[10px]">
        <Picker />
      </Zoomed>
    </PanelZoomsContext>,
  );
  const select = screen.getByRole('combobox', { name: 'Folder' });
  await userEvent.click(select);
  const button = select.getBoundingClientRect();
  const list = screen.getByRole('listbox').getBoundingClientRect();
  expect(list.left - button.left).toBeGreaterThanOrEqual(0);
  expect(list.left - button.left).toBeLessThan(3);
  const field = screen.getByRole('searchbox').getBoundingClientRect();
  expect(field.top - button.bottom).toBeGreaterThan(0);
  expect(field.top - button.bottom).toBeLessThan(25);
  expect(list.top).toBeGreaterThanOrEqual(field.bottom);
  expect(list.bottom).toBeLessThanOrEqual(600);
});

test('a checkbox mark takes the click on itself and on its label', async () => {
  function Box() {
    const [on, setOn] = useState(false);
    return (
      <Checkbox checked={on} onChange={setOn}>
        Unread only
      </Checkbox>
    );
  }
  render(<Box />);
  const box = screen.getByRole('checkbox', { name: 'Unread only' }) as HTMLInputElement;
  await userEvent.click(box);
  expect(box.checked).toBe(true);
  await userEvent.click(screen.getByText('Unread only'));
  expect(box.checked).toBe(false);
  const mark = box.nextElementSibling as HTMLElement;
  const input = box.getBoundingClientRect();
  expect([input.width, input.height]).toEqual([mark.getBoundingClientRect().width, mark.getBoundingClientRect().height]);
});

test('in a fixed popup inside a short box that hides its overflow, the list takes the room of the popup, not of the box', async () => {
  await page.viewport(800, 600);
  render(
    <div className="h-[40px] overflow-hidden">
      <div className="fixed top-[20px] left-[20px] h-[400px] w-[300px] overflow-y-auto">
        <Picker />
      </div>
    </div>,
  );
  await userEvent.click(screen.getByRole('combobox', { name: 'Folder' }));
  const list = screen.getByRole('listbox').getBoundingClientRect();
  expect(list.top).toBeGreaterThan(screen.getByRole('combobox', { name: 'Folder' }).getBoundingClientRect().bottom);
  expect(list.height).toBeGreaterThan(200);
});

test('a list that is wider than its Select at the right end of a scroll box aligns to the right end of the Select, and the box does not scroll', async () => {
  await page.viewport(800, 600);
  function Narrow() {
    const [value, setValue] = useState(5);
    return <Select label="Count" value={value} options={[5, 10, 20].map((count) => ({ value: count, label: String(count) }))} onChange={(next) => setValue(next)} />;
  }
  render(
    <div data-testid="box" className="w-[300px] overflow-y-auto">
      <div className="flex justify-end">
        <Narrow />
      </div>
    </div>,
  );
  const box = screen.getByTestId('box');
  const select = screen.getByRole('combobox', { name: 'Count' });
  await userEvent.click(select);
  const list = screen.getByRole('listbox').getBoundingClientRect();
  expect(list.right).toBeLessThanOrEqual(select.getBoundingClientRect().right);
  expect(list.width).toBeGreaterThan(select.getBoundingClientRect().width);
  expect([box.scrollLeft, box.scrollWidth]).toEqual([0, box.clientWidth]);
});

test('a real click on an option of a long list in a box that takes the focus picks it, and each option keeps its full height', async () => {
  const picks: string[] = [];
  const options = [{ value: 'claude-code', label: 'Claude Code setting' }, ...Array.from({ length: 30 }, (_, index) => ({ value: `model-${index}`, label: `Model ${index}`, line: index === 0 }))];
  render(
    <div tabIndex={-1}>
      <Select label="Default model" value="claude-code" options={options} onChange={(next) => picks.push(next)} />
    </div>,
  );
  await userEvent.click(screen.getByRole('combobox', { name: 'Default model' }));
  const option = screen.getByRole('option', { name: 'Model 3' });
  expect(option.getBoundingClientRect().height).toBeGreaterThan(20);
  await userEvent.click(option);
  expect(picks).toEqual(['model-3']);
  expect(screen.queryByRole('listbox')).toBeNull();
});
