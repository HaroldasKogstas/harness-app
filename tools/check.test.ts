import { expect, test } from 'vitest';
import { checkEnvironment } from './check.ts';

test('the check gives its steps no git variables, so a pre-push hook that runs in a linked worktree does not point the fixture Repos of the tests at the real Repo', () => {
  expect(checkEnvironment({ PATH: 'C:\tools', GIT_DIR: 'C:\work\demo\.git\worktrees\one', Git_Work_Tree: 'C:\work\demo', GIT_INDEX_FILE: 'index' })).toEqual({ PATH: 'C:\tools' });
});
