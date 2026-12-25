import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { z, type LastCall, type PeerAnswer, type PeerDevice } from '@harness/extension-api';
import { dropLast } from './lastAnswers.ts';
import type { PeerData, PeerUpdate } from './peerData.ts';
import { usePeerCall, usePeerData } from './peerHooks.tsx';
import { Covered } from '../shown.tsx';

const laptop = '0b000000-0000-4000-8000-0000000000aa';
const tower = '0b000000-0000-4000-8000-0000000000bb';
const mini = '0b000000-0000-4000-8000-0000000000cc';

const names: Record<string, string> = { [laptop]: 'travel-laptop', [tower]: 'old-tower', [mini]: 'mini-pc' };

const pc = (deviceId: string, online = true): PeerDevice => ({ deviceId, name: names[deviceId] ?? '', online });

type Range = { days: number };

const sameDays: LastCall = { as: 'page', fits: (was, now) => (was as Range).days === (now as Range).days };

let answers: Record<string, () => Promise<unknown>> = {};

let hidden = false;

const watches = new Map<string, (update: PeerUpdate) => void>();

const link = {
  call: (device: string) => (answers[device] ?? (() => new Promise(() => {})))(),
  watch(_device: string, extension: string, _data: string, _key: string | undefined, listener: (update: PeerUpdate) => void) {
    watches.set(extension, listener);
    return () => void watches.delete(extension);
  },
} as unknown as PeerData;

const Total = z.object({ total: z.number() });

function sums(peers: PeerDevice[], input: Range = { days: 30 }) {
  const initialProps: { list: PeerDevice[]; asks: Range; round?: number } = { list: peers, asks: input };
  return renderHook(({ list, asks, round = 0 }: typeof initialProps) => usePeerCall(link, 'stats', 'sums', Total, list, () => asks, () => round, sameDays), { initialProps });
}

const shown = (list: ReadonlyArray<PeerAnswer<unknown>>) => list.map((answer) => [answer.name, answer.state, answer.state === 'ok' ? answer.value : (answer.last?.value ?? null)]);

beforeEach(() => {
  localStorage.clear();
  dropLast([]);
  answers = {};
  watches.clear();
});

afterEach(cleanup);

test('of three PCs one answers, one is off with no last answer, and one runs an older build', async () => {
  answers = { [laptop]: async () => ({ total: 5 }), [mini]: () => Promise.reject(new Error('It has no action sums.')) };
  const { result } = sums([pc(laptop), pc(tower, false), pc(mini)]);
  await waitFor(() => expect(shown(result.current)).toEqual([
    ['travel-laptop', 'ok', { total: 5 }],
    ['old-tower', 'missing', null],
    ['mini-pc', 'missing', null],
  ]));
  expect(result.current[1]).toMatchObject({ off: true, text: 'old-tower is offline', last: null });
  expect(result.current[2]).toMatchObject({ off: false, text: 'mini-pc runs an older Harness. Update it there.', last: null });
});

test('a PC that goes off keeps its last numbers also after a restart of the window, and a PC that comes back gives new ones', async () => {
  let total = 5;
  answers = { [laptop]: async () => ({ total: total++ }) };
  const first = sums([pc(laptop)]);
  await waitFor(() => expect(shown(first.result.current)).toEqual([['travel-laptop', 'ok', { total: 5 }]]));
  first.rerender({ list: [pc(laptop, false)], asks: { days: 30 } });
  expect(first.result.current[0]).toMatchObject({ state: 'missing', off: true, last: { value: { total: 5 } } });
  first.unmount();
  const next = sums([pc(laptop, false)], { days: 30 });
  expect(next.result.current[0]).toMatchObject({ state: 'missing', off: true, last: { value: { total: 5 } } });
  const works = answers[laptop];
  answers[laptop] = () => Promise.reject(new Error('The other PC is off, or it does not share its Sessions with this Device.'));
  next.rerender({ list: [pc(laptop)], asks: { days: 30 } });
  await waitFor(() => expect(next.result.current[0]).toMatchObject({ state: 'missing', off: false, last: { value: { total: 5 } } }));
  next.rerender({ list: [pc(laptop, false)], asks: { days: 30 } });
  answers[laptop] = works as () => Promise<unknown>;
  next.rerender({ list: [pc(laptop)], asks: { days: 30 } });
  await waitFor(() => expect(shown(next.result.current)).toEqual([['travel-laptop', 'ok', { total: 6 }]]));
});

test('a PC that comes back does not show the reason of the time before it went off, for a call and for a watch', async () => {
  const silent = 'travel-laptop does not answer. It is off, asleep, or not connected.';
  answers = { [laptop]: () => Promise.reject(new Error(silent)) };
  const both = renderHook(({ online }: { online: boolean }) => {
    const peers = [pc(laptop, online)];
    return [usePeerCall(link, 'stats', 'sums', Total, peers, () => ({ days: 90 }), () => 0), usePeerData(link, 'stats', 'summary', Total, peers, () => undefined)].flat();
  }, { initialProps: { online: true } });
  act(() => watches.get('stats')?.({ error: silent }));
  await waitFor(() => expect(both.result.current).toMatchObject([{ state: 'missing', text: silent }, { state: 'missing', text: silent }]));
  both.rerender({ online: false });
  expect(both.result.current).toMatchObject([{ text: 'travel-laptop is offline' }, { text: 'travel-laptop is offline' }]);
  answers = {};
  both.rerender({ online: true });
  expect(both.result.current).toMatchObject([{ state: 'asking' }, { state: 'asking' }]);
});

test('the last numbers of another range do not stand for this range', async () => {
  answers = { [laptop]: async () => ({ total: 5 }) };
  const { result, rerender } = sums([pc(laptop)]);
  await waitFor(() => expect(shown(result.current)).toEqual([['travel-laptop', 'ok', { total: 5 }]]));
  rerender({ list: [pc(laptop, false)], asks: { days: 7 } });
  expect(result.current[0]).toMatchObject({ state: 'missing', last: null });
});

test('a PC that stops the share of its stats loses its last numbers here, and so does a PC that is not paired any more', async () => {
  answers = { [laptop]: async () => ({ total: 5 }), [tower]: async () => ({ total: 7 }) };
  const first = sums([pc(laptop), pc(tower)]);
  await waitFor(() => expect(first.result.current.every((answer) => answer.state === 'ok')).toBe(true));
  first.unmount();
  answers[laptop] = () => Promise.reject(new Error('travel-laptop does not share Stats with this Device.'));
  const next = sums([pc(laptop), pc(tower)]);
  await waitFor(() => expect(next.result.current[1]?.state).toBe('ok'));
  next.rerender({ list: [pc(laptop, false), pc(tower, false)], asks: { days: 30 } });
  expect(next.result.current).toMatchObject([{ state: 'missing', last: null }, { state: 'missing', last: { value: { total: 7 } } }]);
  expect(Object.keys(localStorage)).toHaveLength(1);
  dropLast([laptop]);
  expect(Object.keys(localStorage)).toHaveLength(0);
});

test('a new round that fails one time keeps the numbers of the round before, but a refusal takes them away at once', async () => {
  answers = { [laptop]: async () => ({ total: 5 }) };
  const { result, rerender } = sums([pc(laptop)]);
  await waitFor(() => expect(result.current[0]?.state).toBe('ok'));
  const next = async (round: number, answer: () => Promise<unknown>) => {
    answers[laptop] = answer;
    rerender({ list: [pc(laptop)], asks: { days: 30 }, round });
    await act(async () => {});
    return result.current[0];
  };
  expect(await next(1, () => Promise.reject(new Error('travel-laptop did not answer. Try again.')))).toMatchObject({ state: 'ok', value: { total: 5 }, late: true });
  expect(await next(2, async () => ({ total: 6 }))).toMatchObject({ state: 'ok', value: { total: 6 }, late: false });
  expect(await next(3, () => Promise.reject(new Error('travel-laptop does not share Stats with this Device.')))).toMatchObject({ state: 'missing', off: false, last: null });
});

test('the watch of a PC that goes off gives its last value with its time, only to a caller that asks for it', async () => {
  const both = renderHook(({ online }: { online: boolean }) => {
    const peers = [pc(laptop, online)];
    return [usePeerData(link, 'stats', 'summary', Total, peers, () => undefined, true), usePeerData(link, 'inbox', 'summary', Total, peers, () => undefined)] as const;
  }, { initialProps: { online: true } });
  act(() => {
    for (const tell of watches.values()) tell({ value: { total: 3 } });
  });
  expect(both.result.current.flatMap(shown)).toEqual([
    ['travel-laptop', 'ok', { total: 3 }],
    ['travel-laptop', 'ok', { total: 3 }],
  ]);
  both.rerender({ online: false });
  expect(both.result.current[0][0]).toMatchObject({ state: 'missing', last: { value: { total: 3 } } });
  expect(both.result.current[1][0]).not.toHaveProperty('last');
});

test('a watch that starts again gives its old value as late, until the PC answers again', () => {
  const { result, rerender } = renderHook(({ covered }: { covered: boolean }) => usePeerData(link, 'pulse-line', 'all', Total, [pc(laptop)], () => undefined), {
    initialProps: { covered: false },
    wrapper: ({ children }) => <Covered covered={hidden}>{children}</Covered>,
  });
  const tell = (total: number) => act(() => watches.get('pulse-line')?.({ value: { total } }));
  tell(3);
  expect(result.current).toMatchObject([{ state: 'ok', value: { total: 3 }, late: false }]);
  hidden = true;
  rerender({ covered: true });
  hidden = false;
  rerender({ covered: false });
  expect(result.current).toMatchObject([{ state: 'ok', value: { total: 3 }, late: true }]);
  tell(4);
  expect(result.current).toMatchObject([{ state: 'ok', value: { total: 4 }, late: false }]);
});
