import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { ChatContext, type ChatActions } from './context.ts';
import { Child, ForkHere, ForkMark, Forks } from './rows.tsx';

afterEach(cleanup);

function renderWith(node: React.ReactNode) {
  const calls: unknown[][] = [];
  const actions: ChatActions = {
    output: async () => null,
    openSession: (...args) => void calls.push(['open', ...args]),
    sessionMenu: (...args) => void calls.push(['menu', ...args]),
    fork: (...args) => void calls.push(['fork', ...args]),
    load: () => {},
    focus: null,
    view: 'normal',
    page: () => {},
  };
  render(<ChatContext value={actions}>{node}</ChatContext>);
  return calls;
}

test('the mark of a Fork names its source and the fork point, and "Open the source here" opens the source at the fork point: a click here, Ctrl+click or a middle-click in a new Tab, a right-click the Session menu', () => {
  const calls = renderWith(<ForkMark row={{ kind: 'fork-mark', id: 'fork-mark', source: 'src', name: 'Motor fix', time: null, at: 'r1' }} />);
  expect(screen.getByTestId('fork-mark').textContent).toContain('Forked from Motor fix here');
  const open = screen.getByRole('button', { name: 'Open the source here' });

  fireEvent.click(open);
  fireEvent.click(open, { ctrlKey: true });
  fireEvent(open, new MouseEvent('auxclick', { bubbles: true, button: 1 }));
  fireEvent.contextMenu(open, { clientX: 5, clientY: 6 });

  const at = { kind: 'message', uuid: 'r1' };
  expect(calls).toEqual([
    ['open', 'src', { newTab: false, at }],
    ['open', 'src', { newTab: true, at }],
    ['open', 'src', { newTab: true, at }],
    ['menu', 'src', { x: 5, y: 6 }],
  ]);
});

test('the source shows "N Forks from here" with a list, and each Fork of the list opens that Fork', () => {
  const calls = renderWith(<Forks row={{ kind: 'forks', id: 'forks-r1', forks: [{ sessionId: 'fork-a', name: 'First' }, { sessionId: 'fork-b', name: 'Second' }] }} />);
  fireEvent.click(screen.getByRole('button', { name: /2 Forks from here/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Second' }), { ctrlKey: true });
  expect(calls).toEqual([['open', 'fork-b', { newTab: true }]]);
});

test('a child Session link follows the same mouse rules, and Ctrl+click on "Fork from here" forks into a new Tab, and a double-click makes one Fork', () => {
  const calls = renderWith(
    <>
      <Child item={{ kind: 'child', id: 'child-c', sessionId: 'c', name: 'Helper' }} />
      <ForkHere start={{ kind: 'turn', uuid: 'end-1' }} />
    </>,
  );
  fireEvent(screen.getByRole('button', { name: 'Open' }), new MouseEvent('auxclick', { bubbles: true, button: 1 }));
  fireEvent.click(screen.getByRole('button', { name: 'Fork from here' }), { ctrlKey: true });
  fireEvent.click(screen.getByRole('button', { name: 'Fork from here' }), { detail: 1 });
  fireEvent.click(screen.getByRole('button', { name: 'Fork from here' }), { detail: 2 });
  expect(calls).toEqual([
    ['open', 'c', { newTab: true }],
    ['fork', { kind: 'turn', uuid: 'end-1' }, true],
    ['fork', { kind: 'turn', uuid: 'end-1' }, false],
  ]);
});
