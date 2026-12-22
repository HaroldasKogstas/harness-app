import { expect, test } from 'vitest';
import { failureHint } from './texts.ts';

test('a failure names its cause: a push that a hook refuses does not say to pull first, and a remote with no answer says so', () => {
  expect(failureHint({ failure: 'rejected', output: ' ! [rejected]  main -> main (fetch first)' })).toContain('Pull first');
  expect(failureHint({ failure: 'rejected', output: ' ! [rejected]  main -> main (non-fast-forward)\nerror: failed to push some refs to origin' })).toContain('Pull first');
  expect(failureHint({ failure: 'rejected', output: ' ! [rejected]  main -> topic  (non-fast-forward)' })).toContain('fast-forward is not possible');
  expect(failureHint({ failure: 'rejected', output: 'remote: No\n ! [remote rejected] main -> main (pre-receive hook declined)' })).toContain('rule or a hook');
  expect(failureHint({ failure: 'rejected', output: ' ! [rejected]  main -> main (stale info)' })).toContain('after your last fetch');
  expect(failureHint({ failure: 'other', output: "fatal: unable to access 'https://demo.example/x.git/': Could not resolve host: demo.example" })).toContain('did not answer');
  expect(failureHint({ failure: 'auth', output: 'fatal: Authentication failed' })).toContain('sign in');
  expect(failureHint({ failure: 'other', output: 'fatal: bad revision' })).toBe('');
  expect(failureHint({ failure: 'conflict', output: 'CONFLICT (content): Merge conflict in a.txt' })).toContain('then continue or abort');
  expect(failureHint({ failure: 'conflict', output: 'CONFLICT (content): Merge conflict in a.txt\nThe stash entry is kept in case you need it again.' })).toContain('The stash stays');
});
