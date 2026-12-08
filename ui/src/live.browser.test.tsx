import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { commands } from 'vitest/browser';
import type { SessionState } from '@harness/protocol/sessions';
import './index.css';
import { liveLooks, taskbarLooks } from '@harness/protocol/settings';
import { Spinner } from './Spinner.tsx';
import { LogoDot, StateDot } from './StateDot.tsx';

declare module 'vitest/browser' {
  interface BrowserCommands {
    reduceMotion: (reduce: boolean) => Promise<void>;
  }
}

afterEach(async () => {
  cleanup();
  await commands.reduceMotion(false);
});

const state = (fields: Partial<SessionState>): SessionState => ({ state: 'idle', unread: false, tasks: false, busy: false, turnEnd: null, needs: null, ...fields });

const halo = (element: Element) => getComputedStyle(element, '::before');

const keys = (): string[] => [...new Set(document.getAnimations().flatMap((animation) => (animation.effect as KeyframeEffect).getKeyframes().flatMap((frame) => Object.keys(frame))))].sort();

test('ten running dots and the spinner breathe with one CSS animation each on transform and opacity, in the rhythm of the Map core, and no other dot moves', () => {
  render(
    <div className="flex">
      {Array.from({ length: 10 }, (_, index) => (
        <StateDot key={index} state={state({ state: 'running' })} />
      ))}
      <StateDot state={state({ state: 'needs-you' })} />
      <StateDot state={state({ unread: true })} />
      <Spinner />
    </div>,
  );
  const dots = screen.getAllByTestId('state-dot');
  expect(dots.map((dot) => halo(dot).animationName)).toEqual([...Array(10).fill('live-halo'), 'none', 'none']);
  expect([halo(dots[0] as Element).animationDuration, halo(dots[0] as Element).animationIterationCount]).toEqual(['1.6s', 'infinite']);
  expect(halo(screen.getByTestId('spinner')).animationName).toBe('live-halo');
  expect(document.getAnimations()).toHaveLength(11);
  expect(keys()).toEqual(['composite', 'computedOffset', 'easing', 'offset', 'opacity', 'transform']);
});

test('the running dot is the live red-orange and the dot that needs you is the accent with a steady ring, so they differ also when nothing moves', () => {
  render(
    <div className="flex">
      <StateDot state={state({ state: 'running' })} />
      <StateDot state={state({ state: 'needs-you' })} />
      <StateDot state={state({ unread: true })} />
    </div>,
  );
  const [running, needs, unread] = screen.getAllByTestId('state-dot') as unknown as [Element, Element, Element];
  expect(getComputedStyle(running, '::after').backgroundColor).toBe('rgb(255, 90, 54)');
  expect(getComputedStyle(needs).backgroundColor).toBe('rgb(245, 115, 59)');
  expect(getComputedStyle(needs).boxShadow).toContain('0px 0px 0px 2px');
  expect(getComputedStyle(unread).backgroundColor).toBe('rgb(242, 242, 245)');
  expect(running.getBoundingClientRect().width).toBe(8);
});

test('the logo dot covers the logo under it in each look, so the logo does not show as a second dot behind the animation', () => {
  render(
    <div className="flex">
      {taskbarLooks.map((look) => (
        <span key={look} className="logo">
          <LogoDot look={look} />
        </span>
      ))}
    </div>,
  );
  for (const dot of screen.getAllByTestId('logo-dot')) {
    const style = getComputedStyle(dot);
    expect(style.backgroundColor).toBe(style.outlineColor);
  }
});

test('with reduced motion, the running dot and the spinner are static dots', async () => {
  await commands.reduceMotion(true);
  render(
    <div className="flex">
      <StateDot state={state({ state: 'running' })} />
      <Spinner />
    </div>,
  );
  for (const element of [screen.getByTestId('state-dot'), screen.getByTestId('spinner')]) {
    expect([halo(element).animationName, halo(element).opacity]).toEqual(['none', '0']);
    expect(getComputedStyle(element, '::after').backgroundColor).toBe('rgb(255, 90, 54)');
  }
  expect(document.getAnimations()).toEqual([]);
});

test('each animation of the library runs only on transform and opacity, and stands still with reduced motion', async () => {
  render(
    <div className="flex">
      {liveLooks.map((look) => (
        <Spinner key={look} look={look} />
      ))}
    </div>,
  );
  expect(document.getAnimations().length).toBeGreaterThanOrEqual(liveLooks.length);
  expect(keys().filter((key) => !['composite', 'computedOffset', 'easing', 'offset'].includes(key))).toEqual(['opacity', 'transform']);
  await commands.reduceMotion(true);
  expect(document.getAnimations()).toEqual([]);
});
