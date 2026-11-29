import { expect, test } from 'vitest';
import { errorsPerMinute, messageMost, rendererErrors } from './renderer-errors.ts';

test('each console error of the renderer is one log line with its message and place, at most 50 lines a minute, and other levels write nothing', () => {
  let clock = 0;
  const lines: Array<Record<string, unknown> | undefined> = [];
  const write = rendererErrors((_event, data) => void lines.push(data), () => clock);
  const error = { level: 'error', message: 'Uncaught TypeError: x is undefined', sourceId: 'http://127.0.0.1/assets/index.js', lineNumber: 12 };

  write({ ...error, level: 'warning' });
  write(error);
  expect(lines).toEqual([{ message: 'Uncaught TypeError: x is undefined', place: 'http://127.0.0.1/assets/index.js:12' }]);

  for (let step = 0; step < 500; step++) {
    clock += 10;
    write({ ...error, message: 'x'.repeat(5000) });
  }
  expect(lines).toHaveLength(errorsPerMinute);
  expect(String(lines.at(-1)?.message)).toHaveLength(messageMost);

  clock = 60_001;
  write(error);
  expect(lines).toHaveLength(errorsPerMinute + 1);
});
