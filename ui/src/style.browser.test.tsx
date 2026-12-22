import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import './index.css';
import { SessionLayout, Window } from './Window.tsx';

afterEach(cleanup);

const styleOf = (className: string): CSSStyleDeclaration => {
  render(<div data-testid="probe" className={className} />);
  return getComputedStyle(screen.getByTestId('probe'));
};

test.each([
  ['bg-glass', 'rgb(21, 21, 21)'],
  ['bg-raised', 'rgb(27, 27, 27)'],
  ['bg-hover', 'rgb(30, 30, 30)'],
  ['bg-active', 'rgb(28, 28, 28)'],
  ['bg-tint', 'rgba(245, 115, 59, 0.12)'],
  ['bg-unread', 'rgb(242, 242, 245)'],
  ['bg-meter', 'rgb(40, 40, 40)'],
  ['bg-ring', 'rgb(38, 38, 38)'],
  ['bg-field', 'rgba(0, 0, 0, 0.28)'],
])('fills with the H12 color %s', (className, color) => {
  expect(styleOf(className).backgroundColor).toBe(color);
});

test.each([
  ['text-text', 'rgb(235, 235, 232)'],
  ['text-muted', 'rgb(163, 163, 158)'],
  ['text-faint', 'rgb(109, 109, 104)'],
  ['text-acc', 'rgb(245, 115, 59)'],
  ['text-acc2', 'rgb(244, 166, 131)'],
  ['text-on-grad', 'rgb(29, 19, 12)'],
  ['text-green', 'rgb(120, 193, 143)'],
  ['text-red', 'rgb(230, 85, 79)'],
])('writes with the H12 color %s', (className, color) => {
  expect(styleOf(className).color).toBe(color);
});

test.each([
  ['border border-line', 'rgb(35, 35, 35)'],
  ['border border-line2', 'rgb(44, 44, 44)'],
])('draws lines with the H12 color %s', (className, color) => {
  expect(styleOf(className).borderTopColor).toBe(color);
});

test('has the gradient as one named value', () => {
  expect(getComputedStyle(document.documentElement).getPropertyValue('--grad').trim()).toBe('linear-gradient(90deg, #e6544f, #f5733b)');
});

test('dark letters on the accent color stay sharp over a video, and a marked path looks the same in a sent Prompt, in the Prompt box, and as the current hit', () => {
  render(
    <div className="chat-video">
      <p data-backed="true">
        <span data-testid="path" className="path-hot" />
        <span data-testid="button" className="btn btn-primary" />
      </p>
    </div>,
  );
  const path = screen.getByTestId('path');
  const look = (part?: string): string[] => {
    const { backgroundColor, color, textShadow } = getComputedStyle(path, part);
    return [backgroundColor, color, textShadow];
  };
  expect(look().slice(1)).toEqual(['rgb(29, 19, 12)', 'rgb(29, 19, 12) 0px 0px 0px']);
  expect([look('::highlight(prompt-path)'), look('::highlight(find-current)')]).toEqual([look(), look()]);
  expect(getComputedStyle(screen.getByTestId('button')).textShadow).toBe('none');
});

test('has no colors other than the H12 colors', () => {
  expect(styleOf('bg-neutral-800 text-red-300').backgroundColor).toBe('rgba(0, 0, 0, 0)');
});

test('shows the window background with the dot grid of 22 px', () => {
  render(
    <Window>
      <SessionLayout chat={null} />
    </Window>,
  );
  const background = getComputedStyle(screen.getByTestId('window'));

  expect(background.backgroundColor).toBe('rgb(15, 15, 15)');
  expect(background.backgroundImage).toMatch(/^radial-gradient\(circle at 1px 1px, rgba\(255, 255, 255, 0\.04[35]\) 1px, rgba\(0, 0, 0, 0\) 1\.6px\)$/);
  expect(background.backgroundSize).toBe('22px 22px');
});

test('writes UI text in Segoe UI at 13.5 px', () => {
  const text = getComputedStyle(document.body);

  expect(text.fontFamily).toBe('"Segoe UI Variable Display", "Segoe UI", system-ui, sans-serif');
  expect(text.fontSize).toBe('13.5px');
  expect(text.lineHeight).toBe('20.25px');
  expect(text.letterSpacing).toBe('-0.135px');
  expect(text.color).toBe('rgb(235, 235, 232)');
});

test.each([
  ['font-mono', { fontFamily: '"Cascadia Code", "Cascadia Mono", Consolas, monospace' }],
  ['type-module-title', { fontFamily: '"Cascadia Code", "Cascadia Mono", Consolas, monospace', fontWeight: '600', fontSize: '10.5px', letterSpacing: '0.735px', textTransform: 'uppercase' }],
  ['type-status-label', { fontFamily: '"Cascadia Code", "Cascadia Mono", Consolas, monospace', fontWeight: '600', fontSize: '9.5px', lineHeight: '12px', letterSpacing: '0.76px', textTransform: 'uppercase', color: 'rgb(109, 109, 104)' }],
  ['type-status-value', { fontFamily: '"Cascadia Code", "Cascadia Mono", Consolas, monospace', fontWeight: '500', fontSize: '12.5px', lineHeight: '16px' }],
  ['type-prose', { fontFamily: '"Segoe UI Variable Display", "Segoe UI", system-ui, sans-serif', fontSize: '14px' }],
])('writes %s in its H12 type', (className, expected) => {
  expect(styleOf(className)).toMatchObject(expected);
});

const gradient = 'linear-gradient(90deg, rgb(230, 84, 79), rgb(245, 115, 59))';
const mono = '"Cascadia Code", "Cascadia Mono", Consolas, monospace';

test.each([
  ['logo', { backgroundImage: gradient, color: 'rgb(29, 19, 12)', fontSize: '13px', fontWeight: '800', borderRadius: '3px', boxShadow: 'rgba(245, 115, 59, 0.33) 0px 0px 18px -4px' }],
  ['btn btn-primary', { backgroundImage: gradient, color: 'rgb(29, 19, 12)', fontWeight: '650', borderRadius: '3px', boxShadow: 'rgba(245, 115, 59, 0.46) 0px 0px 18px -6px' }],
  ['btn btn-secondary', { borderTopWidth: '1px', borderTopStyle: 'solid', borderTopColor: 'rgb(44, 44, 44)', borderRadius: '3px', opacity: '1' }],
  ['btn btn-plain', { color: 'rgb(163, 163, 158)', borderRadius: '3px' }],
  ['chip', { height: '28px', paddingLeft: '10px', paddingRight: '10px', borderTopWidth: '1px', borderTopColor: 'rgb(44, 44, 44)', borderRadius: '3px', fontSize: '12.5px', color: 'rgb(163, 163, 158)' }],
  ['key-hint', { fontFamily: mono, fontWeight: '500', fontSize: '10.5px', padding: '3px 5px', borderTopWidth: '1px', borderTopColor: 'rgb(44, 44, 44)', borderRadius: '2px', color: 'rgb(109, 109, 104)' }],
  ['count', { height: '16px', minWidth: '16px', backgroundImage: gradient, fontFamily: mono, fontWeight: '700', fontSize: '10px', color: 'rgb(29, 19, 12)', boxShadow: 'rgba(245, 115, 59, 0.33) 0px 0px 10px 0px' }],
  [
    'edge',
    {
      borderTopWidth: '1px',
      borderTopColor: 'rgba(0, 0, 0, 0)',
      backgroundImage: `linear-gradient(rgb(28, 28, 28), rgb(28, 28, 28)), ${gradient}`,
      backgroundClip: 'padding-box, border-box',
      backgroundOrigin: 'padding-box, border-box',
      boxShadow: 'rgba(245, 115, 59, 0.41) 0px 0px 22px -8px',
    },
  ],
])('shows the shared part %s with its H12 look', (className, expected) => {
  expect(styleOf(className)).toMatchObject(expected);
});

test('shows a button that is off at 45% opacity', () => {
  render(
    <button className="btn btn-primary" disabled>
      Send
    </button>,
  );

  expect(getComputedStyle(screen.getByRole('button')).opacity).toBe('0.45');
});
