import { expect, test } from 'vitest';
import { launchOptionsOf, newSessionStateOf } from './launch.ts';

const defaults = { model: 'opus', effort: 'xhigh', permissionMode: 'auto' };

test('the launch options take the page state first, then the Engine defaults, and drop a value that the SDK does not know', () => {
  const state = newSessionStateOf({ folder: 'C:/work/demo', name: '  Fix the motor ', extraFolders: ['C:/work/shared', ' '], model: null, effort: 'high', permissionMode: 'made-up' });
  expect(launchOptionsOf(state, defaults, 'C:/scratch')).toEqual({ cwd: 'C:/work/demo', model: 'opus', effort: 'high', permissionMode: 'auto', additionalDirectories: ['C:/work/shared'], title: 'Fix the motor' });
});

test('a page with no state gets the fallback folder, no title, and the defaults', () => {
  expect(launchOptionsOf(newSessionStateOf(undefined), { model: null, effort: 'huge', permissionMode: null }, 'C:/scratch')).toEqual({ cwd: 'C:/scratch', model: null, effort: null, permissionMode: null, additionalDirectories: [], title: null });
  expect(newSessionStateOf({ folder: 5, name: null, extraFolders: 'x' })).toEqual({ folder: null, name: '', extraFolders: [], model: null, effort: null, permissionMode: null, worktree: false, worktreeFolder: null, runStart: true, mode: 'claude', command: '' });
});

test('a picked worktree is the folder of the Session, and a new worktree starts from the Folder', () => {
  expect(launchOptionsOf(newSessionStateOf({ folder: 'C:/work/motor', worktreeFolder: 'C:/work/motor-worktree-01' }), defaults, 'C:/scratch').cwd).toBe('C:/work/motor-worktree-01');
  expect(launchOptionsOf(newSessionStateOf({ folder: 'C:/work/motor', worktreeFolder: 'C:/work/motor-worktree-01', worktree: true }), defaults, 'C:/scratch').cwd).toBe('C:/work/motor');
});
