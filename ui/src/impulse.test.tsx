import { cleanup, render } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { useImpulse } from './impulse.ts';

afterEach(cleanup);

function Rows({ active }: { active: string }) {
  useImpulse(active, (key) => `[data-row="${key}"]`);
  return (
    <>
      {['a', 'b', 'c'].map((id) => (
        <span key={id} data-row={id} />
      ))}
    </>
  );
}

const glowing = (container: HTMLElement): string[] => [...container.querySelectorAll('[data-impulse]')].map((element) => element.getAttribute('data-row') ?? '');

test('a second change stops the impulse of the first, so a click on a Tab of a group out of focus glows on one Tab, not on two', () => {
  const { container, rerender } = render(<Rows active="a" />);
  expect(glowing(container)).toEqual([]);
  rerender(<Rows active="b" />);
  expect(glowing(container)).toEqual(['b']);
  rerender(<Rows active="c" />);
  expect(glowing(container)).toEqual(['c']);
});
