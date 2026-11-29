import type { CSSProperties } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { commands } from 'vitest/browser';
import './index.css';
import { SessionLayout, Window } from './Window.tsx';

declare module 'vitest/browser' {
  interface BrowserCommands {
    reduceMotion: (reduce: boolean) => Promise<void>;
  }
}

afterEach(async () => {
  cleanup();
  await commands.reduceMotion(false);
});

const probe = (style: CSSProperties, className = ''): CSSStyleDeclaration => {
  render(<div data-testid="probe" className={className} style={style} />);
  return getComputedStyle(screen.getByTestId('probe'));
};

test('moves nothing in the window while no state changes', () => {
  render(
    <Window>
      <SessionLayout chat={null} />
    </Window>,
  );

  expect(document.getAnimations()).toEqual([]);
  expect(probe({}, 'animate-spin animate-pulse').animationName).toBe('none');
});

test('animates only transform and opacity', () => {
  expect(probe({ transition: 'background-color 200ms, opacity 200ms' }).transitionProperty).toBe('transform, translate, scale, rotate, opacity');
});

test('animates nothing with reduced motion', async () => {
  const style = probe({ transition: 'opacity 200ms', animationName: 'fade', animationDuration: '200ms', scrollBehavior: 'smooth' });
  expect(style.transitionDuration).toBe('0.2s');

  await commands.reduceMotion(true);

  expect(style.transitionDuration).toBe('0s');
  expect(style.animationDuration).toBe('0s');
  expect(style.scrollBehavior).toBe('auto');
});
