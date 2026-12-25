import { expect, test } from 'vitest';
import { accountOf } from './account.ts';

test('the JSON of claude auth status gives the sign-in state and the account', () => {
  expect(accountOf(JSON.stringify({ loggedIn: true, authMethod: 'claude.ai', email: 'someone@example.test', orgId: 'o1', orgName: 'Made-up Org', subscriptionType: 'max' }))).toEqual({ signedIn: true, email: 'someone@example.test', organization: 'Made-up Org', plan: 'max', error: null });
  expect(accountOf(JSON.stringify({ loggedIn: false, authMethod: 'none', apiProvider: 'firstParty', loginExpiresAt: null }))).toEqual({ signedIn: false, email: null, organization: null, plan: null, error: null });
});

test('output that is not the JSON of claude auth status gives an unknown state with the reason', () => {
  expect(accountOf('Not logged in. Run claude auth login to authenticate.')).toMatchObject({ signedIn: null, error: 'Claude Code gave an answer that the Harness cannot read: Not logged in. Run claude auth login to authenticate.' });
  expect(accountOf('{}')).toMatchObject({ signedIn: null, error: 'Claude Code gave no sign-in state.' });
});
