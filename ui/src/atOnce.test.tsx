import { act, renderHook } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { useAtOnce } from './atOnce.ts';

afterEach(() => vi.useRealTimers());

type Row = { model: string; effort: string };

function row(first: Row, waits?: () => boolean) {
  return renderHook(
    ({ served, id }: { served: Row; id: string }) => {
      const asked = useAtOnce<Row>(waits);
      return { shown: asked.over(id, served), ask: (change: Partial<Row>) => asked.ask(id, served, change) };
    },
    { initialProps: { served: first, id: 's1' } },
  );
}

test('a pick shows at once, only for its own Session, and stays through the answers to older picks', () => {
  const served = { model: 'opus', effort: 'max' };
  const hook = row(served);

  act(() => hook.result.current.ask({ model: 'haiku' }));
  act(() => hook.result.current.ask({ model: 'sonnet' }));
  act(() => hook.result.current.ask({ effort: 'high' }));
  expect(hook.result.current.shown).toEqual({ model: 'sonnet', effort: 'high' });
  hook.rerender({ served, id: 's2' });
  expect(hook.result.current.shown).toEqual(served);

  hook.rerender({ served: { model: 'haiku', effort: 'max' }, id: 's1' });
  expect(hook.result.current.shown).toEqual({ model: 'sonnet', effort: 'high' });
  hook.rerender({ served: { model: 'sonnet', effort: 'high' }, id: 's1' });
  expect(hook.result.current.shown).toEqual({ model: 'sonnet', effort: 'high' });
  hook.rerender({ served, id: 's1' });
  expect(hook.result.current.shown).toEqual(served);
});

test('another value from the server wins over a pick at once', () => {
  const hook = row({ model: 'opus', effort: 'max' });

  act(() => hook.result.current.ask({ model: 'sonnet' }));
  hook.rerender({ served: { model: 'fable', effort: 'max' }, id: 's1' });
  expect(hook.result.current.shown.model).toBe('fable');
});

test('a pick that waits for the connection shows until 4 s after it went out', () => {
  vi.useFakeTimers();
  const served = { model: 'opus', effort: 'max' };
  let waits = true;
  const hook = row(served, () => waits);
  act(() => hook.result.current.ask({ effort: 'high' }));
  act(() => vi.advanceTimersByTime(60_000));
  expect(hook.result.current.shown.effort).toBe('high');
  waits = false;
  act(() => vi.advanceTimersByTime(4_000));
  expect(hook.result.current.shown).toEqual(served);
});

test('a pick that the server does not take shows for 4 s, and then the value of the server comes back', () => {
  vi.useFakeTimers();
  const served = { model: 'opus', effort: 'max' };
  const hook = row(served);

  act(() => hook.result.current.ask({ model: 'opuss' }));
  act(() => vi.advanceTimersByTime(3900));
  expect(hook.result.current.shown.model).toBe('opuss');
  act(() => vi.advanceTimersByTime(200));
  expect(hook.result.current.shown).toEqual(served);
});
