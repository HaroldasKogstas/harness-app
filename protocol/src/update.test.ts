import { expect, test } from 'vitest';
import { checkDue, remoteError, retryMs } from './update.ts';

const hour = 60 * 60_000;
const now = Date.parse('2026-12-01T12:00:00Z');
const ago = (ms: number): string => new Date(now - ms).toISOString();

test('a check with no network says what to do, and another fault of the remote keeps the text of git', () => {
  const plain = 'The server of the Harness repo did not answer. Check the network or the VPN, and then try again.';
  expect(remoteError("fatal: unable to access 'https://github.com/demo/demo.git/': Could not resolve host: github.com")).toBe(plain);
  expect(remoteError("fatal: unable to access 'https://github.com/demo/demo.git/': Failed to connect to github.com port 443 after 21051 ms: Could not connect to server")).toBe(plain);
  expect(remoteError('git ls-remote did not end in 300 s.')).toBe(plain);
  expect(remoteError('remote: Repository not found.')).toBe('git could not reach the remote: remote: Repository not found.');
});

test('a check is due when the time since the last check is longer than the period', () => {
  const rule = (updateCheck: 'day' | 'week' | 'month' | 'never') => ({ updateCheck, updateCheckAtStart: false });
  expect(checkDue(rule('day'), { checkedAt: ago(23 * hour) }, now, false)).toBe(false);
  expect(checkDue(rule('day'), { checkedAt: ago(24 * hour) }, now, false)).toBe(true);
  expect(checkDue(rule('week'), { checkedAt: ago(6 * 24 * hour) }, now, false)).toBe(false);
  expect(checkDue(rule('week'), { checkedAt: ago(7 * 24 * hour) }, now, false)).toBe(true);
  expect(checkDue(rule('month'), { checkedAt: ago(29 * 24 * hour) }, now, false)).toBe(false);
  expect(checkDue(rule('month'), { checkedAt: ago(30 * 24 * hour) }, now, false)).toBe(true);
  expect(checkDue(rule('day'), { checkedAt: null }, now, false)).toBe(true);
  expect(checkDue(rule('never'), { checkedAt: null }, now, false)).toBe(false);
  expect(checkDue(rule('never'), { checkedAt: ago(365 * 24 * hour) }, now, true)).toBe(false);
});

test('a failed check comes again after one hour', () => {
  const rule = { updateCheck: 'week' as const, updateCheckAtStart: false };
  expect(checkDue(rule, { checkedAt: ago(retryMs - 1000), error: 'git could not reach the remote' }, now, false)).toBe(false);
  expect(checkDue(rule, { checkedAt: ago(retryMs), error: 'git could not reach the remote' }, now, false)).toBe(true);
  expect(checkDue({ ...rule, updateCheck: 'never' }, { checkedAt: ago(retryMs), error: 'git could not reach the remote' }, now, false)).toBe(false);
});

test('the check at startup runs at the start only, also with Never', () => {
  const rule = { updateCheck: 'never' as const, updateCheckAtStart: true };
  expect(checkDue(rule, { checkedAt: ago(1000) }, now, true)).toBe(true);
  expect(checkDue(rule, { checkedAt: ago(1000) }, now, false)).toBe(false);
  expect(checkDue({ updateCheck: 'day', updateCheckAtStart: true }, { checkedAt: ago(1000) }, now, false)).toBe(false);
});
