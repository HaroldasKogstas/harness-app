import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { phoneOpened, phoneViewWaits, showOnPhone, usePhoneNav } from './nav.ts';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const phone = (viewKey: string, off: boolean) => ({ one: true, pair: false, viewKey, first: null, off, trap: false, onBack: () => false });

test('a tap with no connection waits for the connection, and its 8 seconds start when the connection is back', () => {
  const { result, rerender } = renderHook((props: ReturnType<typeof phone>) => usePhoneNav(props), { initialProps: phone('t1|s1', true) });
  act(() => result.current.go.list());
  act(() => result.current.go.open({ title: 'Fix the build', to: 's2' }));
  expect([result.current.screen, result.current.pending?.title, phoneViewWaits()]).toEqual(['view', 'Fix the build', true]);

  act(() => void vi.advanceTimersByTime(60_000));
  expect([result.current.screen, result.current.pending?.title]).toEqual(['view', 'Fix the build']);

  rerender(phone('t1|s1', false));
  act(() => void vi.advanceTimersByTime(7_000));
  expect(result.current.screen).toBe('view');
  act(() => void vi.advanceTimersByTime(1_500));
  expect([result.current.screen, phoneViewWaits()]).toEqual(['list', false]);
});

test('a page that a chat opens shows its frame at once, and Back goes to the chat, also while the page still comes', () => {
  const { result, rerender } = renderHook((props: ReturnType<typeof phone>) => usePhoneNav(props), { initialProps: phone('t1|s1', false) });
  act(() => result.current.go.open({ title: 'Fix the build', to: 's1' }));
  act(() => result.current.go.open({ title: 'demo', to: 'git.main', nav: true, deep: true }));
  expect([result.current.pending?.title, result.current.deep]).toEqual(['demo', true]);
  act(() => result.current.back());
  expect([result.current.screen, result.current.pending]).toEqual(['view', null]);

  act(() => result.current.go.open({ title: 'demo', to: 'git.main', nav: true, deep: true }));
  rerender({ ...phone('t1|git.main', false), onBack: () => true });
  expect([result.current.screen, result.current.pending, result.current.deep]).toEqual(['view', null, true]);
  act(() => result.current.back());
  rerender({ ...phone('t1|s1', false), onBack: () => true });
  expect([result.current.screen, result.current.deep]).toEqual(['view', false]);
});

test('on the open phone, a page that a menu of the Session list opens is a step for Back, and a Session is none', () => {
  const open = (viewKey: string, chat: boolean) => ({ ...phone(viewKey, false), one: false, pair: true, chat, onBack: () => true });
  const { result, rerender } = renderHook((props: ReturnType<typeof open>) => usePhoneNav(props), { initialProps: open('t1|s1', true) });
  act(() => result.current.touch('list'));
  rerender(open('t1|fork-tree.main', false));
  expect(result.current.deep).toBe(true);
  act(() => result.current.back());
  rerender(open('t1|s1', true));
  expect(result.current.deep).toBe(false);
  act(() => result.current.touch('list'));
  rerender(open('t1|s2', true));
  expect(result.current.deep).toBe(false);
});

test('Back ends the wait of a tap with no connection', () => {
  const { result } = renderHook((props: ReturnType<typeof phone>) => usePhoneNav(props), { initialProps: phone('t1|s1', true) });
  act(() => result.current.go.list());
  act(() => result.current.go.open({ title: 'Fix the build', to: 's2' }));
  act(() => result.current.back());
  expect([result.current.screen, phoneViewWaits()]).toEqual(['list', false]);
});

test('a Session that a page opens shows at once, one time for each tap, and its wait ends at that page, not at the Session list', () => {
  const { result } = renderHook((props: ReturnType<typeof phone>) => usePhoneNav(props), { initialProps: phone('t1|s1', false) });
  act(() => result.current.go.open({ title: 'Search', to: 's1' }));
  const opened: boolean[] = [];
  const button = document.createElement('button');
  button.addEventListener('click', () => {
    opened.push(phoneOpened());
    showOnPhone({ title: 'Fix the build', to: 's2', deep: true });
    opened.push(phoneOpened());
  });
  act(() => button.click());
  expect([opened, phoneOpened(), result.current.pending?.title]).toEqual([[false, true], false, 'Fix the build']);
  act(() => void vi.advanceTimersByTime(8_500));
  expect([result.current.screen, result.current.pending]).toEqual(['view', null]);
});
