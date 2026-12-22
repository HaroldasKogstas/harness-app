import { expect, test } from 'vitest';
import { harnessRoutes } from '@harness/protocol/slash';
import { argMarks, argQuery, argRows, argSlots, argTaken, modelValues } from './commandArgs.ts';

const effort = ['low', 'medium', 'high', 'xhigh', 'max'];

const commands = [
  { name: 'harness:overseer', description: '', argumentHint: '[subagent model] [minimum effort]', skill: true },
  ...Object.entries(harnessRoutes).map(([name, route]) => ({ name, description: '', argumentHint: route.argumentHint, skill: false })),
  { name: 'loop', description: '', argumentHint: '[interval] [prompt]', skill: true },
  { name: 'skill1', description: '', argumentHint: '[topic]', skill: true },
  { name: 'skill2', description: '', argumentHint: '[first] [second]', skill: true },
];

const hint = (name: string): string => commands.find((command) => command.name === name)?.argumentHint ?? '';

const marked = (text: string): string[] => argMarks(text, commands).map(([from, to]) => text.slice(from, to));

const at = (text: string, cursor = text.length) => argQuery({ parts: [{ kind: 'text', text }], cursor }, commands);

test('the hints of the commands read into slots with their values', () => {
  expect(argSlots(hint('harness:overseer'), 'harness:overseer')).toEqual([
    { name: 'subagent model', values: modelValues, open: false },
    { name: 'minimum effort', values: effort, open: false },
  ]);
  expect(argSlots(hint('model'), 'model')).toEqual([{ name: 'model', values: modelValues, open: false }]);
  expect(argSlots(hint('effort'), 'effort')).toEqual([{ name: 'effort', values: effort, open: false }]);
  expect(argSlots(hint('keep-going'), 'keep-going')).toEqual([{ name: 'on|off', values: ['on', 'off'], open: false }]);
  expect(argSlots(hint('keep-warm'), 'keep-warm')).toEqual([
    { name: 'how long', values: [], open: true },
    { name: 'interval', values: [], open: true },
  ]);
  expect(argSlots(hint('btw'), 'btw')).toEqual([{ name: 'question', values: [], open: true }]);
  expect(argSlots(hint('help'), 'help')).toEqual([]);
});

test('a named list, a list with a placeholder, flags, nested groups, and a hint with no brackets', () => {
  expect(argSlots('[effort: low|high]')).toEqual([{ name: 'effort', values: ['low', 'high'], open: false }]);
  expect(argSlots('[auto|<tokens>]')).toEqual([{ name: 'auto|<tokens>', values: ['auto'], open: true }]);
  expect(argSlots('[--force]')).toEqual([{ name: '--force', values: ['--force'], open: false }]);
  expect(argSlots('[reconnect|enable|disable [<server>|all]]')[0]?.values).toEqual(['reconnect', 'enable', 'disable']);
  expect(argSlots('<model>')).toEqual([{ name: 'model', values: modelValues, open: false }]);
  expect(argSlots('consent | revoke')).toEqual([{ name: 'consent | revoke', values: ['consent', 'revoke'], open: false }]);
  expect(argSlots('[x] (--a <b> | --c <d>)').map((slot) => slot.name)).toEqual(['x']);
});

test('only a word that is a value of its slot gets the color, and each slot takes one word', () => {
  expect(marked('/harness:overseer Opus HIGH fix the build')).toEqual(['Opus', 'HIGH']);
  expect(marked('/harness:overseer Opus5.5 high fix the build')).toEqual(['high']);
  expect(marked('/harness:overseer')).toEqual([]);
  expect(marked('/harness:overseerx opus')).toEqual([]);
  expect(marked('/keep-warm 24h 30m now')).toEqual(['24h', '30m']);
  expect(marked('/loop 5m check the build  ')).toEqual(['5m', 'check']);
  expect(marked('/btw why does it fail?')).toEqual(['why']);
  expect(marked('Run /btw why')).toEqual([]);
});

test('the arguments end at the end of the line of the command, and only a command at the start of a line takes arguments', () => {
  const text = ['/skill1 one two three', 'four five', '/skill2 six seven eight', '/skill1', 'nine ten'].join('\n');
  expect(marked(text)).toEqual(['one', 'six', 'seven']);
  expect(marked('/skill1\nFix the build\nnow')).toEqual([]);
  expect(marked('/harness:overseer\nopus high')).toEqual([]);
  expect(marked('Fix it\n  /harness:overseer  opus  high fix')).toEqual(['opus', 'high']);
  expect(marked('Run /harness:overseer opus high fix')).toEqual([]);
  expect(marked('/skill2 one /skill1 two three')).toEqual(['one']);
});

test('the list follows the slot at the caret and the typed part', () => {
  expect(argRows(at('/harness:overseer ') ?? { slot: { name: '', values: [], open: true }, word: '', from: 0, to: 0 })).toEqual([...modelValues]);
  expect(at('/harness:overseer ')?.slot.name).toBe('subagent model');
  const effortQuery = at('/harness:overseer opus h');
  expect(effortQuery?.slot.name).toBe('minimum effort');
  expect(effortQuery === null ? [] : argRows(effortQuery)).toEqual(['high']);
  const done = at('/harness:overseer opus high');
  expect(done === null ? [] : argRows(done)).toEqual([]);
  expect(at('/harness:overseer opus high fix')).toBeNull();
  expect(at('/harness:overseer')).toBeNull();
  expect(at('/btw ')).toBeNull();
  const inside = at('/harness:overseer son fix', 20);
  expect(inside).toMatchObject({ word: 'son', from: 18, to: 21 });
});

test('the list filters by the whole word at the caret, so a pick before a value opens no list at that value', () => {
  const rowsAt = (text: string, cursor: number): string[] => {
    const query = at(text, cursor);
    return query === null ? [] : argRows(query);
  };
  const draft = { parts: [{ kind: 'text' as const, text: '/harness:overseer op high' }], cursor: 20 };
  const query = argQuery(draft, commands);
  expect(query === null ? [] : argRows(query)).toEqual(['opus']);
  const picked = query === null ? draft : argTaken(draft, query, 'opus');
  expect(picked).toEqual({ parts: [{ kind: 'text', text: '/harness:overseer opus high' }], cursor: 23 });
  const next = argQuery(picked, commands);
  expect(next === null ? [] : argRows(next)).toEqual([]);
  expect(rowsAt('/harness:overseer opus high', 25)).toEqual([]);
  expect(rowsAt('/harness:overseer opus fix', 23)).toEqual([]);
  expect(rowsAt('/harness:overseer opus ', 23)).toEqual(effort);
  expect(rowsAt('/harness:overseer  high', 18)).toEqual([...modelValues]);
});

test('the list opens only on the line of its command', () => {
  expect(at('/harness:overseer opus\n')).toBeNull();
  expect(at('/harness:overseer\n')).toBeNull();
  expect(at('/harness:overseer \nFix the build', 18)?.slot.name).toBe('subagent model');
  expect(at('/harness:overseer opus\nh')).toBeNull();
  expect(at('Fix the build\n/harness:overseer opus h')?.slot.name).toBe('minimum effort');
  expect(at('Fix it /harness:overseer ')).toBeNull();
});

test('a taken value replaces the word, adds one space, and keeps the files', () => {
  const file = { kind: 'file' as const, text: '' as const, name: 'shot.png', path: 'C:/work/demo/shot.png', size: 10, mime: 'image/png' };
  const draft = { parts: [{ kind: 'text' as const, text: '/harness:overseer op' }, file], cursor: 20 };
  const query = argQuery(draft, commands);
  expect(query === null ? null : argTaken(draft, query, 'opus')).toEqual({ parts: [{ kind: 'text', text: '/harness:overseer opus ' }, file], cursor: 23 });
  const middle = { parts: [{ kind: 'text' as const, text: '/harness:overseer s high' }], cursor: 19 };
  const second = argQuery(middle, commands);
  expect(second === null ? null : argTaken(middle, second, 'sonnet')).toEqual({ parts: [{ kind: 'text', text: '/harness:overseer sonnet high' }], cursor: 25 });
  const broken = { parts: [{ kind: 'text' as const, text: '/harness:overseer \nFix the build' }], cursor: 18 };
  const line = argQuery(broken, commands);
  expect(line === null ? null : argTaken(broken, line, 'opus')).toEqual({ parts: [{ kind: 'text', text: '/harness:overseer opus \nFix the build' }], cursor: 23 });
});
