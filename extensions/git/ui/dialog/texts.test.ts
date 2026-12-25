import { expect, test } from 'vitest';
import { canPullFirst, failureHint, leftBehind, refusedBranch } from './texts.ts';

test('a failure names its cause: a push that a hook refuses does not say to pull first, and a remote with no answer says so', () => {
  expect(failureHint({ failure: 'rejected', output: ' ! [rejected]  main -> main (fetch first)' })).toContain('Pull first');
  expect(failureHint({ failure: 'rejected', output: ' ! [rejected]  main -> main (non-fast-forward)\nerror: failed to push some refs to origin' })).toContain('Pull first');
  expect(failureHint({ failure: 'rejected', output: ' ! [rejected]  main -> topic  (non-fast-forward)' })).toContain('fast-forward is not possible');
  expect(failureHint({ failure: 'rejected', output: 'remote: No\n ! [remote rejected] main -> main (pre-receive hook declined)' })).toContain('rule or a hook');
  expect(failureHint({ failure: 'rejected', output: 'remote: error: This branch is protected.        \nremote: \n ! [remote rejected] main -> main (pre-receive hook declined)' })).toBe('The remote refused the push: This branch is protected.');
  expect(failureHint({ failure: 'rejected', output: "3 tests failed\nerror: failed to push some refs to 'origin'" })).toContain('pre-push hook');
  expect(failureHint({ failure: 'rejected', output: ' ! [rejected]  main -> main (stale info)' })).toContain('after your last fetch');
  expect(failureHint({ failure: 'other', output: "fatal: unable to access 'https://demo.example/x.git/': Could not resolve host: demo.example" })).toContain('did not answer');
  expect(failureHint({ failure: 'auth', output: 'git@demo.example: Permission denied (publickey).' })).toContain('sign in');
  expect(failureHint({ failure: 'auth', output: "fatal: Authentication failed for 'https://demo.example/x.git/'" })).toContain('refused the user name or the password');
  expect(failureHint({ failure: 'other', output: 'error: RPC failed; curl 52 Empty reply from server\nsend-pack: unexpected disconnect while reading sideband packet\nfatal: the remote end hung up unexpectedly' })).toContain('connection to the remote broke');
  expect(failureHint({ failure: 'other', output: 'error: Pulling is not possible because you have unmerged files.' })).toContain('still have a conflict');
  expect(failureHint({ failure: 'other', output: 'a.txt: needs merge\nerror: cannot rebase: You have unstaged changes.\nerror: Please commit or stash them.' })).toContain('still have a conflict');
  expect(failureHint({ failure: 'other', output: 'error: cannot rebase: You have unstaged changes.\nerror: Please commit or stash them.' })).toContain('in the way');
  expect(failureHint({ failure: 'other', output: "error: Entry 'a.txt' not uptodate. Cannot merge.\nfatal: Could not reset index file to revision 'origin/main'." })).toContain('in the way');
  expect(failureHint({ failure: 'other', output: "error: failed to delete 'C:/work/demo-topic': Permission denied" })).toContain('a program works in it');
  expect(failureHint({ failure: 'other', output: 'fatal: bad revision' })).toBe('');
  expect(failureHint({ failure: 'conflict', output: 'CONFLICT (content): Merge conflict in a.txt' })).toContain('then continue or abort');
  expect(failureHint({ failure: 'conflict', output: 'CONFLICT (content): Merge conflict in a.txt\nThe stash entry is kept in case you need it again.' })).toContain('The stash stays');
});

test('only a push that the remote refuses for its newer commits offers to pull first', () => {
  const offers = (output: string): boolean => canPullFirst({ failure: 'rejected', output });
  expect(offers(" ! [rejected]  main -> main (fetch first)\nerror: failed to push some refs to 'origin'")).toBe(true);
  expect(offers(" ! [remote rejected] main -> main (pre-receive hook declined)\nerror: failed to push some refs to 'origin'")).toBe(false);
  expect(offers(" ! [rejected]  main -> main (stale info)\nerror: failed to push some refs to 'origin'")).toBe(false);
  expect(offers("3 tests failed\nerror: failed to push some refs to 'origin'")).toBe(false);
  expect(refusedBranch('To C:/work/demo.git\n ! [rejected]        topic/fast -> main (fetch first)\nerror: failed to push some refs')).toBe('topic/fast');
  expect(refusedBranch(' ! [rejected] main -> main (fetch first)\n ! [rejected] topic -> topic (fetch first)')).toBeNull();
});

test('a switch away from a detached HEAD names the commits that no branch holds', () => {
  const one = "Warning: you are leaving 1 commit behind, not connected to\nany of your branches:\n\n  e6e8be1 Fix the build: again\n\nIf you want to keep it by creating a new branch, this may be a good time\nto do so with:\n\n git branch <new-branch-name> e6e8be1\n\nSwitched to branch 'main'";
  expect(leftBehind(one)).toEqual({ count: 1, subject: 'Fix the build: again', sha: 'e6e8be1' });
  const two = 'Warning: you are leaving 2 commits behind, not connected to\nany of your branches:\n\n  31c9116e Two\n  c981cefd One\n\nIf you want to keep them by creating a new branch, this may be a good time\nto do so with:\n\n git branch <new-branch-name> 31c9116e\n';
  expect(leftBehind(two)).toEqual({ count: 2, subject: 'Two', sha: '31c9116e' });
  expect(leftBehind("Previous HEAD position was e6e8be1 Fix the build\nSwitched to branch 'main'")).toBeNull();
});
