import { render } from '@testing-library/react';
import { expect, test } from 'vitest';
import './index.css';
import { Spinner } from './Spinner.tsx';
import { RunningDot } from './StateDot.tsx';

const states = (element: Element): string[] => element.getAnimations({ subtree: true }).map((animation) => animation.playState);

test('a running dot and a spinner stand still while they are out of view, and go on when they come into view', async () => {
  const { container } = render(
    <div data-testid="box" style={{ height: 40, overflow: 'auto' }}>
      <RunningDot look="morph" />
      <div style={{ height: 400 }} />
      <RunningDot look="morph" />
      <Spinner look="wave" />
    </div>,
  );
  const [near, far] = [...container.querySelectorAll('.dot-run')] as [Element, Element];
  const spinner = container.querySelector('[data-testid="spinner"]') as Element;
  await expect.poll(() => states(far)).toEqual(['paused', 'paused']);
  expect(states(spinner).every((state) => state === 'paused')).toBe(true);
  expect(states(near)).toEqual(['running', 'running']);
  (container.querySelector('[data-testid="box"]') as Element).scrollTop = 1000;
  await expect.poll(() => states(far)).toEqual(['running', 'running']);
  await expect.poll(() => states(spinner).every((state) => state === 'running')).toBe(true);
  await expect.poll(() => states(near)).toEqual(['paused', 'paused']);
});
