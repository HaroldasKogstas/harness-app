import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, expect, test, vi } from 'vitest';
import type { SelectOption } from '@harness/extension-api';
import { Checkbox, DateField, Radio, Range, Select, Switch, typeAheadIndex } from './controls.tsx';

afterEach(cleanup);

const fruits: Array<SelectOption> = [
  { value: 'apple', label: 'Apple' },
  { value: 'banana', label: 'Banana', detail: 'yellow' },
  { value: 'blueberry', label: 'Blueberry' },
  { value: 'cherry', label: 'Cherry', off: 'Out of season' },
  { value: 'date', label: 'Date', line: true },
];

function Fruit({ start = 'banana', onChange = () => {} }: { start?: string; onChange?(value: string): void }) {
  const [value, setValue] = useState(start);
  return (
    <Select
      label="Fruit"
      value={value}
      options={fruits}
      onChange={(next) => {
        setValue(next);
        onChange(next);
      }}
    />
  );
}

const combobox = (): HTMLElement => screen.getByRole('combobox', { name: 'Fruit' });
const active = (): string | null | undefined => {
  const id = combobox().getAttribute('aria-activedescendant');
  return id === null ? null : document.getElementById(id)?.textContent;
};

test('the Select is a combobox that shows the chosen value, and a click opens the list with the chosen option marked', () => {
  render(<Fruit />);
  expect([combobox().textContent, combobox().getAttribute('data-value'), combobox().getAttribute('aria-expanded'), combobox().getAttribute('aria-haspopup')]).toEqual(['Bananayellow', 'banana', 'false', 'listbox']);
  expect(screen.queryByRole('listbox')).toBeNull();
  fireEvent.click(combobox());
  const list = screen.getByRole('listbox', { name: 'Fruit' });
  expect(combobox().getAttribute('aria-controls')).toBe(list.id);
  expect(within(list).getAllByRole('option').map((option) => [option.textContent, option.getAttribute('aria-selected'), option.getAttribute('aria-disabled')])).toEqual([
    ['Apple', 'false', null],
    ['Bananayellow', 'true', null],
    ['Blueberry', 'false', null],
    ['CherryOut of season', 'false', 'true'],
    ['Date', 'false', null],
  ]);
  expect(active()).toBe('Bananayellow');
});

test('a click on an option picks it and closes the list; a click on an off option does nothing', () => {
  const onChange = vi.fn();
  render(<Fruit onChange={onChange} />);
  fireEvent.click(combobox());
  fireEvent.click(screen.getByRole('option', { name: /Cherry/ }));
  expect(onChange).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('option', { name: 'Apple' }));
  expect(onChange).toHaveBeenCalledWith('apple');
  expect(screen.queryByRole('listbox')).toBeNull();
  expect(combobox().getAttribute('data-value')).toBe('apple');
});

test('Down opens the list; Up and Down move over the options and skip an off option; Enter picks', () => {
  const onChange = vi.fn();
  render(<Fruit onChange={onChange} />);
  fireEvent.keyDown(combobox(), { key: 'ArrowDown' });
  expect(screen.getByRole('listbox')).toBeTruthy();
  expect(active()).toBe('Bananayellow');
  fireEvent.keyDown(combobox(), { key: 'ArrowDown' });
  fireEvent.keyDown(combobox(), { key: 'ArrowDown' });
  expect(active()).toBe('Date');
  fireEvent.keyDown(combobox(), { key: 'ArrowDown' });
  expect(active()).toBe('Date');
  fireEvent.keyDown(combobox(), { key: 'ArrowUp' });
  expect(active()).toBe('Blueberry');
  fireEvent.keyDown(combobox(), { key: 'Enter' });
  expect(onChange).toHaveBeenCalledWith('blueberry');
  expect(screen.queryByRole('listbox')).toBeNull();
});

test('Home and End go to the first and the last option, Space picks, Escape closes with no change, and Tab picks and closes', () => {
  const onChange = vi.fn();
  render(<Fruit onChange={onChange} />);
  fireEvent.keyDown(combobox(), { key: 'End' });
  expect(active()).toBe('Date');
  fireEvent.keyDown(combobox(), { key: 'Home' });
  expect(active()).toBe('Apple');
  fireEvent.keyDown(combobox(), { key: 'Escape' });
  expect(screen.queryByRole('listbox')).toBeNull();
  expect(onChange).not.toHaveBeenCalled();
  fireEvent.keyDown(combobox(), { key: ' ' });
  fireEvent.keyDown(combobox(), { key: 'Home' });
  fireEvent.keyDown(combobox(), { key: ' ' });
  expect(onChange).toHaveBeenLastCalledWith('apple');
  fireEvent.keyDown(combobox(), { key: 'Enter' });
  fireEvent.keyDown(combobox(), { key: 'End' });
  fireEvent.keyDown(combobox(), { key: 'Tab' });
  expect(onChange).toHaveBeenLastCalledWith('date');
  expect(screen.queryByRole('listbox')).toBeNull();
});

test('a list with a hint for its field, such as a list of Projects, has the field also with two options: it has the focus, finds by name and by path, and Enter picks', () => {
  const onChange = vi.fn();
  const two = [
    { value: 'a', label: 'demo-game', title: 'C:\\work\\demo-game' },
    { value: 'b', label: 'notes', title: 'D:\\papers' },
  ];
  const { rerender } = render(<Select label="Fruit" value="a" options={two} onChange={onChange} />);
  fireEvent.click(combobox());
  expect(screen.queryByRole('searchbox')).toBeNull();
  fireEvent.keyDown(combobox(), { key: 'Escape' });

  rerender(<Select label="Fruit" value="a" options={two} findHint="Find a Project" onChange={onChange} />);
  fireEvent.click(combobox());
  const field = screen.getByRole('searchbox') as HTMLInputElement;
  expect([document.activeElement === field, field.placeholder]).toEqual([true, 'Find a Project']);
  fireEvent.change(field, { target: { value: 'note' } });
  expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual(['notes']);
  fireEvent.change(field, { target: { value: 'papers' } });
  expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual(['notes']);
  fireEvent.keyDown(field, { key: 'Enter' });
  expect(onChange).toHaveBeenCalledWith('b');
  expect(screen.queryByRole('listbox')).toBeNull();
});

test('typing moves to the next option that starts with the typed text, and a repeated letter steps through those options', () => {
  render(<Fruit start="apple" />);
  fireEvent.keyDown(combobox(), { key: 'b' });
  expect(active()).toBe('Bananayellow');
  fireEvent.keyDown(combobox(), { key: 'l' });
  expect(active()).toBe('Blueberry');
  vi.useFakeTimers();
  try {
    vi.advanceTimersByTime(1000);
    fireEvent.keyDown(combobox(), { key: 'b' });
    expect(active()).toBe('Bananayellow');
    fireEvent.keyDown(combobox(), { key: 'b' });
    expect(active()).toBe('Blueberry');
    vi.advanceTimersByTime(1000);
    fireEvent.keyDown(combobox(), { key: 'c' });
    expect(active()).toBe('Blueberry');
  } finally {
    vi.useRealTimers();
  }
});

test('the type-ahead match ignores case, takes the first option that starts with the typed text, steps on a repeated letter, and else takes the first option that contains the text', () => {
  const folders = ['Harness', 'RangerChat', 'IconMaker', 'the-motor', 'LogViewer', 'ffmpeg', 'CodeSearch', 'Rider'];
  expect(typeAheadIndex(folders, 'Ran', 2)).toBe(1);
  expect(typeAheadIndex(folders, 'r', 2)).toBe(7);
  expect(typeAheadIndex(folders, 'rr', 7)).toBe(1);
  expect(typeAheadIndex(folders, 'mot', 0)).toBe(3);
  expect(typeAheadIndex(folders, 'chat', 0)).toBe(1);
  expect(typeAheadIndex(folders, 'ran', 0, (index) => index !== 1)).toBe(-1);
  expect(typeAheadIndex(folders, 'zz', 0)).toBe(-1);
});

test('a press of Shift between letters keeps the typed text', () => {
  render(<Select label="Fruit" value="a" options={[{ value: 'a', label: 'Apple' }, { value: 'c', label: 'Cherry' }, { value: 'g', label: 'GreenCards' }]} onChange={() => {}} />);
  for (const key of ['g', 'r', 'e', 'e', 'n', 'Shift', 'C']) fireEvent.keyDown(combobox(), { key });
  expect(active()).toBe('GreenCards');
});

test('a press outside closes the list, and a pick inside a label does not open the list again', () => {
  render(
    <>
      <button type="button">Elsewhere</button>
      <label>
        Kind
        <Fruit />
      </label>
    </>,
  );
  fireEvent.click(combobox());
  fireEvent.pointerDown(screen.getByRole('button', { name: 'Elsewhere' }));
  expect(screen.queryByRole('listbox')).toBeNull();
  fireEvent.click(combobox());
  fireEvent.click(screen.getByRole('option', { name: 'Apple' }));
  expect(screen.queryByRole('listbox')).toBeNull();
});

test('an off Select does not open, and shown text takes the place of the chosen label', () => {
  render(<Select label="Fruit" value="none" options={fruits} onChange={() => {}} disabled shown="Nothing here" />);
  expect(combobox().textContent).toBe('Nothing here');
  fireEvent.click(combobox());
  fireEvent.keyDown(combobox(), { key: 'ArrowDown' });
  expect((combobox() as HTMLButtonElement).disabled).toBe(true);
});

test('a Select keeps number and null values', () => {
  const onChange = vi.fn();
  render(<Select label="Days" value={null as number | null} options={[{ value: 30, label: '30 days' }, { value: null, label: 'Any' }]} onChange={onChange} />);
  const box = screen.getByRole('combobox', { name: 'Days' });
  expect([box.textContent, box.getAttribute('data-value')]).toEqual(['Any', 'null']);
  fireEvent.click(box);
  fireEvent.click(screen.getByRole('option', { name: '30 days' }));
  expect(onChange).toHaveBeenCalledWith(30);
});

test('the checkbox, the radio, and the switch keep their roles and draw the marks of the Question card', () => {
  const onCheck = vi.fn();
  const onRadio = vi.fn();
  const onSwitch = vi.fn();
  render(
    <>
      <Checkbox checked={false} onChange={onCheck}>
        Unread only
      </Checkbox>
      <Radio name="measure" checked onChange={onRadio}>
        Tokens
      </Radio>
      <Radio name="measure" checked={false} onChange={onRadio}>
        Cost
      </Radio>
      <Switch label="Autostart" checked onChange={onSwitch} />
      <Checkbox label="Off box" checked onChange={() => {}} disabled />
    </>,
  );
  const box = screen.getByRole('checkbox', { name: 'Unread only' });
  expect(box.parentElement?.querySelector('.check-mark')?.hasAttribute('data-on')).toBe(false);
  fireEvent.click(box);
  expect(onCheck).toHaveBeenCalledWith(true);
  fireEvent.click(screen.getByRole('radio', { name: 'Cost' }));
  expect(onRadio).toHaveBeenCalledWith(true);
  expect(screen.getByRole('radio', { name: 'Tokens' }).parentElement?.querySelector('.radio-mark')?.hasAttribute('data-on')).toBe(true);
  const toggle = screen.getByRole('switch', { name: 'Autostart' });
  expect([(toggle as HTMLInputElement).checked, toggle.parentElement?.querySelector('.switch-mark')?.hasAttribute('data-on')]).toEqual([true, true]);
  fireEvent.click(toggle);
  expect(onSwitch).toHaveBeenCalledWith(false);
  expect((screen.getByRole('checkbox', { name: 'Off box' }) as HTMLInputElement).disabled).toBe(true);
  expect(screen.getByRole('checkbox', { name: 'Off box' }).parentElement?.querySelector('.check-mark svg')).not.toBeNull();
});

test('the Range is a slider that gives numbers and fills the track up to its value', () => {
  const onChange = vi.fn();
  render(<Range label="Volume" min={0} max={200} value={50} onChange={onChange} />);
  const slider = screen.getByRole('slider', { name: 'Volume' });
  expect(slider.style.getPropertyValue('--fill')).toBe('25%');
  fireEvent.change(slider, { target: { value: '80' } });
  expect(onChange).toHaveBeenCalledWith(80);
});

function Day({ start = '2026-11-13', onChange = () => {} }: { start?: string; onChange?(value: string): void }) {
  const [value, setValue] = useState(start);
  return (
    <DateField
      label="From"
      value={value}
      onChange={(next) => {
        setValue(next);
        onChange(next);
      }}
    />
  );
}

test('the DateField opens a month grid with the chosen day, the arrows and Page keys move the focus, and Enter picks', () => {
  const onChange = vi.fn();
  render(<Day onChange={onChange} />);
  const button = screen.getByRole('button', { name: 'From' });
  expect([button.getAttribute('data-value'), button.getAttribute('aria-haspopup')]).toEqual(['2026-11-13', 'dialog']);
  fireEvent.click(button);
  const dialog = screen.getByRole('dialog', { name: 'From' });
  const grid = within(dialog).getByRole('grid');
  const focused = (): string | null => (document.activeElement as HTMLElement | null)?.getAttribute('data-day') ?? null;
  expect(within(grid).getAllByRole('columnheader').map((head) => head.textContent)).toEqual(['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su']);
  expect(grid.querySelector('[aria-selected="true"]')?.getAttribute('data-day')).toBe('2026-11-13');
  expect(focused()).toBe('2026-11-13');
  expect(grid.querySelector('[data-day="2026-10-26"]')?.hasAttribute('data-outside')).toBe(true);
  fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'ArrowRight' });
  expect(focused()).toBe('2026-11-14');
  fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'ArrowDown' });
  expect(focused()).toBe('2026-11-21');
  fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'Home' });
  expect(focused()).toBe('2026-11-16');
  fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'PageDown' });
  expect(focused()).toBe('2026-12-16');
  fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'Enter' });
  expect(onChange).toHaveBeenCalledWith('2026-12-16');
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(document.activeElement).toBe(button);
});

test('the DateField picks a day on a click, Clear empties it, and an empty field asks for a day', () => {
  const onChange = vi.fn();
  render(<Day onChange={onChange} />);
  fireEvent.click(screen.getByRole('button', { name: 'From' }));
  fireEvent.click(screen.getByRole('button', { name: 'Next month' }));
  fireEvent.click(screen.getByRole('dialog').querySelector('[data-day="2026-12-02"]') as HTMLElement);
  expect(onChange).toHaveBeenLastCalledWith('2026-12-02');
  fireEvent.click(screen.getByRole('button', { name: 'From' }));
  fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
  expect(onChange).toHaveBeenLastCalledWith('');
  expect(screen.getByRole('button', { name: 'From' }).textContent).toBe('Pick a day');
});
