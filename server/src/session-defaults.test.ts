import { expect, test } from 'vitest';
import type { ModelList } from '@harness/protocol/launch';
import { resolveDefaults, type DefaultsInput } from './session-defaults.ts';

const models: ModelList = {
  top: [
    { id: 'claude-opus-5-5', name: 'Opus 5.5', note: '' },
    { id: 'claude-sonnet-5-5', name: 'Sonnet 5.5', note: '' },
  ],
  more: [{ id: 'claude-haiku-5-5', name: 'Haiku 5.5', note: '' }],
  resolve: { opus: 'claude-opus-5-5', sonnet: 'claude-sonnet-5-5', haiku: 'claude-haiku-5-5' },
};

const engine = { model: 'opus', effort: 'xhigh', permissionMode: 'auto' };

const base: DefaultsInput = {
  project: { defaultModel: null, defaultEffort: null, defaultPermissionMode: null },
  global: { defaultModel: 'claude-code', defaultEffort: 'claude-code', defaultPermissionMode: 'claude-code' },
  lastInProject: null,
  lastGlobal: null,
  engine,
  models,
};

test('with no default set, a new Session takes the Claude Code settings, as before', () => {
  expect(resolveDefaults(base)).toEqual(engine);
});

test('the Project value wins over the global value, and the global value wins over the Claude Code setting, for each option on its own', () => {
  expect(resolveDefaults({ ...base, global: { defaultModel: 'claude-sonnet-5-5', defaultEffort: 'low', defaultPermissionMode: 'claude-code' } })).toEqual({ model: 'claude-sonnet-5-5', effort: 'low', permissionMode: 'auto' });
  expect(
    resolveDefaults({
      ...base,
      project: { defaultModel: 'claude-haiku-5-5', defaultEffort: null, defaultPermissionMode: 'plan' },
      global: { defaultModel: 'claude-sonnet-5-5', defaultEffort: 'low', defaultPermissionMode: 'acceptEdits' },
    }),
  ).toEqual({ model: 'claude-haiku-5-5', effort: 'low', permissionMode: 'plan' });
});

test('"Last used" takes the options of the last Session: globally, or in this Project, and with no record it falls through', () => {
  const lastGlobal = { model: 'claude-sonnet-5-5', effort: 'medium', permissionMode: 'acceptEdits' };
  const lastInProject = { model: 'claude-haiku-5-5', effort: 'max', permissionMode: null };
  const global = { defaultModel: 'last-used', defaultEffort: 'last-used', defaultPermissionMode: 'last-used' } as const;
  expect(resolveDefaults({ ...base, global, lastGlobal })).toEqual(lastGlobal);
  expect(resolveDefaults({ ...base, global })).toEqual(engine);
  const project = { defaultModel: 'last-used', defaultEffort: 'last-used', defaultPermissionMode: 'last-used' };
  expect(resolveDefaults({ ...base, project, global, lastGlobal, lastInProject })).toEqual({ model: 'claude-haiku-5-5', effort: 'max', permissionMode: 'acceptEdits' });
  expect(resolveDefaults({ ...base, project, lastGlobal })).toEqual(engine);
});

test('a value that does not fit now falls through to the next level: a model that the list no longer has, and an effort or a mode that is not a level', () => {
  const project = { defaultModel: 'claude-opus-4-1', defaultEffort: 'turbo', defaultPermissionMode: 'yolo' };
  expect(resolveDefaults({ ...base, project, global: { defaultModel: 'claude-sonnet-5-5', defaultEffort: 'high', defaultPermissionMode: 'claude-code' } })).toEqual({ model: 'claude-sonnet-5-5', effort: 'high', permissionMode: 'auto' });
  expect(resolveDefaults({ ...base, global: { defaultModel: 'claude-opus-4-1', defaultEffort: 'claude-code', defaultPermissionMode: 'claude-code' } })).toEqual(engine);
  expect(resolveDefaults({ ...base, global: { defaultModel: 'last-used', defaultEffort: 'claude-code', defaultPermissionMode: 'claude-code' }, lastGlobal: { model: 'claude-sonnet-5-5-20261001[1m]', effort: null, permissionMode: null } }).model).toBe('claude-sonnet-5-5-20261001[1m]');
  expect(resolveDefaults({ ...base, global: { defaultModel: 'sonnet', defaultEffort: 'claude-code', defaultPermissionMode: 'claude-code' } }).model).toBe('sonnet');
});

test('before the Engine lists its models, a fixed model counts as fitting', () => {
  expect(resolveDefaults({ ...base, models: { top: [], more: [], resolve: {} }, global: { defaultModel: 'claude-opus-4-1', defaultEffort: 'claude-code', defaultPermissionMode: 'claude-code' } }).model).toBe('claude-opus-4-1');
});
