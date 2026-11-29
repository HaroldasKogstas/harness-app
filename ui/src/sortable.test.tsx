import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, expect, test } from 'vitest';
import type { ListSort } from '@harness/protocol/list-sort';
import { ListSortsContext, SortHeader, useListSort } from './sortable.tsx';

afterEach(cleanup);

function Shown({ list }: { list: string }) {
  const sort = useListSort(list);
  return <p data-testid={`shown-${list}`}>{sort === null ? 'none' : `${sort.by} ${sort.direction}`}</p>;
}

function Host({ start = {} }: { start?: Record<string, ListSort> }) {
  const [sorts, setSorts] = useState(start);
  return (
    <ListSortsContext value={{ sorts, set: (list, sort) => setSorts((current) => ({ ...current, [list]: sort })) }}>
      <table>
        <thead>
          <tr>
            <SortHeader list="a" column="name">
              Name
            </SortHeader>
            <SortHeader list="a" column="cost" first="desc">
              Cost
            </SortHeader>
          </tr>
        </thead>
      </table>
      <Shown list="a" />
      <Shown list="b" />
    </ListSortsContext>
  );
}

const header = (name: string): HTMLElement => screen.getByRole('columnheader', { name: new RegExp(`^${name}`) });

test('a click sorts by the column in its first direction, a second click inverts the order, and an arrow marks the sorted column and its direction', () => {
  render(<Host />);
  expect(screen.getByTestId('shown-a').textContent).toBe('none');
  expect(header('Name').getAttribute('aria-sort')).toBeNull();

  fireEvent.click(screen.getByRole('button', { name: 'Cost' }));
  expect(screen.getByTestId('shown-a').textContent).toBe('cost desc');
  expect(header('Cost').getAttribute('aria-sort')).toBe('descending');
  expect(header('Cost').textContent).toBe('Cost↓');
  expect(header('Name').textContent).toBe('Name');

  fireEvent.click(screen.getByRole('button', { name: /^Cost/ }));
  expect(screen.getByTestId('shown-a').textContent).toBe('cost asc');
  expect(header('Cost').textContent).toBe('Cost↑');

  fireEvent.click(screen.getByRole('button', { name: 'Name' }));
  expect(screen.getByTestId('shown-a').textContent).toBe('name asc');
  expect(header('Name').getAttribute('aria-sort')).toBe('ascending');
  expect(screen.getByTestId('shown-b').textContent).toBe('none');
});

test('each header is a button, so Enter and Space sort with the keyboard, and a saved sort shows at once', () => {
  render(<Host start={{ a: { by: 'name', direction: 'desc' } }} />);
  expect(header('Name').textContent).toBe('Name↓');
  const button = screen.getByRole('button', { name: /^Name/ });
  expect(button.tagName).toBe('BUTTON');
  expect(button.getAttribute('type')).toBe('button');
});
