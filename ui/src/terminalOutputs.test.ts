import { expect, test } from 'vitest';
import { createTerminalOutputs } from './terminalOutputs.ts';

test('the output of each Terminal keeps what came, a replay starts it again, and listeners get each part', () => {
  const outputs = createTerminalOutputs();
  const seen: string[] = [];
  outputs.add('t1', 'old', true);
  const stop = outputs.subscribe('t1', (data, reset) => seen.push(`${reset ? 'reset ' : ''}${data}`));

  outputs.add('t1', ' more', false);
  outputs.add('t1', 'fresh', true);
  outputs.add('t2', 'other', false);
  stop();
  outputs.add('t1', '!', false);

  expect(seen).toEqual([' more', 'reset fresh']);
  expect(outputs.text('t1')).toBe('fresh!');
  expect(outputs.text('t2')).toBe('other');
  outputs.forget('t1');
  expect(outputs.text('t1')).toBe('');
});

test('live output is acked when every view wrote it, or at once with no view; a replay is never acked', () => {
  const acks: Array<[string, number]> = [];
  const outputs = createTerminalOutputs((id, bytes) => acks.push([id, bytes]));
  outputs.add('t1', 'nobody looks', false);
  outputs.add('t1', 'replayed', true);
  const written: Array<() => void> = [];
  outputs.subscribe('t1', (_data, _reset, done) => written.push(done));
  outputs.subscribe('t1', (_data, _reset, done) => written.push(done));

  outputs.add('t1', 'seen', false);
  written[0]?.();
  expect(acks).toEqual([['t1', 12]]);
  written[1]?.();

  expect(acks).toEqual([
    ['t1', 12],
    ['t1', 4],
  ]);
});

test('a Terminal that leaves the Terminal state leaves no tail in the window', () => {
  const outputs = createTerminalOutputs();
  outputs.add('t1', 'one', false);
  outputs.add('t2', 'two', false);
  outputs.keep(new Set(['t2']));
  expect(outputs.text('t1')).toBe('');
  expect(outputs.text('t2')).toBe('two');
});
