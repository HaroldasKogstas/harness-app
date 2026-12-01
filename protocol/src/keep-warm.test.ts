import { expect, test } from 'vitest';
import { parseKeepWarm } from './keep-warm.ts';

const hour = 60 * 60_000;

test('the parser of /keep-warm reads how long and the interval', () => {
  expect(parseKeepWarm('')).toEqual({ action: 'on' });
  expect(parseKeepWarm('on')).toEqual({ action: 'on' });
  expect(parseKeepWarm(' OFF ')).toEqual({ action: 'off' });
  expect(parseKeepWarm('5h')).toEqual({ action: 'on', ms: 5 * hour });
  expect(parseKeepWarm('5')).toEqual({ action: 'on', ms: 5 * hour });
  expect(parseKeepWarm('1.5h')).toEqual({ action: 'on', ms: 1.5 * hour });
  expect(parseKeepWarm('24h 30m')).toEqual({ action: 'on', ms: 24 * hour, minutes: 30 });
  expect(parseKeepWarm('90m 20')).toEqual({ action: 'on', ms: 90 * 60_000, minutes: 20 });
  expect(parseKeepWarm('1m')).toEqual({ action: 'on', ms: 60_000 });
  expect(parseKeepWarm('168h 59m')).toEqual({ action: 'on', ms: 168 * hour, minutes: 59 });
});

test('the parser of /keep-warm refuses a bad value', () => {
  for (const bad of ['0', '0m', '169h', '8d', 'soon', '5h 0', '5h 60m', '5h 1h', '5h 30m 2', '-1h', 'off 5h', '5h 2.5m']) expect(parseKeepWarm(bad)).toBeNull();
});
