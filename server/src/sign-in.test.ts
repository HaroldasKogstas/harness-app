import { expect, test } from 'vitest';
import { needsSignIn, signInLink } from './sign-in.ts';

test('an API error that the Engine marks authentication_failed, or that asks you to run /login, needs a sign-in', () => {
  expect(needsSignIn('authentication_failed', 'Failed to authenticate. API Error: 401 OAuth access token has expired. Re-authenticate to continue.')).toBe(true);
  expect(needsSignIn('authentication_failed', 'Failed to authenticate. API Error: 403 Attention Required! | Cloudflare')).toBe(true);
  expect(needsSignIn('authentication_failed', 'Failed to authenticate. API Error: 403 The socket connection was closed unexpectedly.')).toBe(true);
  expect(needsSignIn(undefined, 'Login expired · Please run /login')).toBe(true);
  expect(needsSignIn(undefined, 'Not logged in · Please run /login')).toBe(true);
});

test('an API error of another kind needs no sign-in, also when it looks like one', () => {
  expect(needsSignIn('oauth_org_not_allowed', 'Your organization has disabled Claude subscription access for Claude Code · Use an Anthropic API key instead, or ask your admin to enable access')).toBe(false);
  expect(needsSignIn('rate_limit', "You've hit your session limit · resets 5pm (Europe/Berlin)")).toBe(false);
  expect(needsSignIn('server_error', 'API Error: 529 Overloaded. This is a server-side issue, usually temporary.')).toBe(false);
  expect(needsSignIn('server_error', 'API Error: 502 Bad Gateway cloudflare')).toBe(false);
  expect(needsSignIn('unknown', 'API Error: 400 Output blocked by content filtering policy')).toBe(false);
  expect(needsSignIn('invalid_request', 'API Error: the safeguards flagged this message')).toBe(false);
  expect(needsSignIn('billing_error', 'Credit balance is too low')).toBe(false);
  expect(needsSignIn(undefined, 'API Error: Connection lost mid-response.')).toBe(false);
});

test('the sign-in link comes from the hyperlink of the output, or else from the first https link of the plain text', () => {
  const url = 'https://claude.com/cai/oauth/authorize?code=true&client_id=c1&state=s1';
  const terminal = `\x1b[?25hOpening browser to sign in…\r\nIf the browser didn't open, visit: \x1b[94m\x1b]8;id=50112-1;${url}\x1b\\${url}\x1b[m\x1b]8;;\x1b\\\r\nPaste code here if prompted > `;
  expect(signInLink(terminal)).toBe(url);
  expect(signInLink(`Opening browser to sign in…\nIf the browser didn't open, visit: ${url}\nPaste code here if prompted > `)).toBe(url);
  expect(signInLink('Opening browser to sign in…\r\n')).toBeNull();
});
