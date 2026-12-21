import { expect, test } from 'vitest';
import { idleTrap, trapPop, trapStep, type Trap } from './back.ts';
import { layoutMode } from './mode.ts';

test.each([
  [320, 'one'],
  [340, 'one'],
  [599, 'one'],
  [600, 'two'],
  [700, 'two'],
  [800, 'two'],
  [1023, 'two'],
  [1024, 'wide'],
  [3000, 'wide'],
])('a window %i px wide gets the layout mode %s', (width, mode) => {
  expect(layoutMode(width)).toBe(mode);
});

function walk(depths: number[]): { history: string[]; trap: Trap } {
  let trap = idleTrap;
  const history: string[] = [];
  for (const depth of depths) {
    const step = trapStep(trap, depth);
    trap = step.trap;
    if (step.history !== null) history.push(step.history);
  }
  return { history, trap };
}

test('the Back stack adds one history entry while a screen, a menu, or a dialog is open, and takes it back when the last one closes', () => {
  expect(walk([0, 1, 2, 3, 2, 1])).toEqual({ history: ['push'], trap: { armed: true, leaving: false } });
  expect(walk([0, 1, 0])).toEqual({ history: ['push', 'back'], trap: { armed: true, leaving: true } });
});

test('a Back press closes the top layer once, and the next layer arms the trap again', () => {
  const armed = walk([2]).trap;
  const popped = trapPop(armed);
  expect(popped).toEqual({ trap: idleTrap, close: true });
  expect(trapStep(popped.trap, 1)).toEqual({ trap: { armed: true, leaving: false }, history: 'push' });
  expect(trapStep(popped.trap, 0)).toEqual({ trap: idleTrap, history: null });
});

test('the pop of a history entry that the trap took back itself closes nothing, and a layer that opened meanwhile arms the trap again', () => {
  const leaving = walk([1, 0]).trap;
  expect(trapStep(leaving, 1)).toEqual({ trap: leaving, history: null });
  const popped = trapPop(leaving);
  expect(popped).toEqual({ trap: idleTrap, close: false });
  expect(trapStep(popped.trap, 1).history).toBe('push');
});

test('a fold that removes the screen layer keeps the stack of the open menus', () => {
  expect(walk([2, 1]).history).toEqual(['push']);
  expect(walk([1, 2, 1, 0]).history).toEqual(['push', 'back']);
});
