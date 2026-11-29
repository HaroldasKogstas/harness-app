import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { effortFor, launchOptionsOf, newSessionStateOf, noProjectSettings, type ModelList } from '@harness/protocol/launch';
import { defaultSettings } from '@harness/protocol/settings';
import { readEngineDefaults, readEngineSettings } from './engine-defaults.ts';
import { resolveDefaults } from './session-defaults.ts';

let tmp: string;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-engine-defaults-'));
});

afterEach(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

const write = (value: unknown): void => fs.writeFileSync(path.join(tmp, 'settings.json'), typeof value === 'string' ? value : JSON.stringify(value));

test('the defaults come from model, effortLevel, and permissions.defaultMode of the settings.json of the Claude folder', () => {
  write({ model: 'opus', effortLevel: 'xhigh', permissions: { defaultMode: 'auto', allow: ['Bash(ls:*)'] }, hooks: {} });
  expect(readEngineDefaults(tmp)).toEqual({ model: 'opus', effort: 'xhigh', permissionMode: 'auto' });
});

test('the effort of the Claude Code setting is the modelSettings effort of the model the Session starts with, else the global effortLevel', () => {
  write({ model: 'opus', effortLevel: 'xhigh', modelSettings: { 'claude-opus-4-7': { effortLevel: 'low' }, 'claude-opus-5-5': { effortLevel: 'high' }, 'claude-sonnet-4-6': {} } });
  const listed: ModelList = { top: [], more: [], resolve: { opus: 'claude-opus-5-5', sonnet: 'claude-sonnet-4-6' } };
  const unlisted = readEngineDefaults(tmp);
  expect(unlisted.effort).toBe('high');
  const defaults = readEngineDefaults(tmp, listed);
  expect(defaults.effort).toBe('high');
  expect(effortFor('sonnet', defaults, listed)).toBe('xhigh');
  expect(effortFor('claude-opus-4-7', defaults, listed)).toBe('low');
  expect(effortFor('opus', defaults, { ...listed, resolve: { opus: 'claude-opus-6' } })).toBe('xhigh');

  const fresh = (state: unknown, models: ModelList) => launchOptionsOf(newSessionStateOf(state), resolveDefaults({ project: noProjectSettings, global: defaultSettings, lastInProject: null, lastGlobal: null, engine: readEngineDefaults(tmp, models), models }), 'C:/scratch', models);
  expect(fresh(undefined, listed)).toMatchObject({ model: 'opus', effort: 'high' });
  expect(fresh({ model: 'claude-sonnet-4-6' }, listed)).toMatchObject({ model: 'claude-sonnet-4-6', effort: 'xhigh' });
  expect(fresh({ model: 'claude-sonnet-4-6', effort: 'max' }, listed)).toMatchObject({ effort: 'max' });
  expect(launchOptionsOf(newSessionStateOf({ model: 'claude-sonnet-4-6' }), resolveDefaults({ project: noProjectSettings, global: { ...defaultSettings, defaultEffort: 'medium' }, lastInProject: null, lastGlobal: null, engine: defaults, models: listed }), 'C:/scratch', listed).effort).toBe('medium');
});

test('no file, a bad file, missing keys, and values of the wrong type give no default', () => {
  expect(readEngineDefaults(tmp)).toEqual({ model: null, effort: null, permissionMode: null });
  write('{ not json');
  expect(readEngineDefaults(tmp)).toEqual({ model: null, effort: null, permissionMode: null });
  write({ model: 'sonnet' });
  expect(readEngineDefaults(tmp)).toEqual({ model: 'sonnet', effort: null, permissionMode: null });
  write({ model: 5, effortLevel: ['high'], permissions: 'auto' });
  expect(readEngineDefaults(tmp)).toEqual({ model: null, effort: null, permissionMode: null });
});

test('the Engine settings also give defaultShell, respondToBashCommands, and cleanupPeriodDays, and the reader never writes the file', () => {
  write({ model: 'opus', effortLevel: 'xhigh', permissions: { defaultMode: 'auto' }, defaultShell: 'bash', respondToBashCommands: false, cleanupPeriodDays: 36500, unknownField: { deep: true } });
  const before = fs.readFileSync(path.join(tmp, 'settings.json'), 'utf8');

  expect(readEngineSettings(tmp)).toEqual({ model: 'opus', effort: 'xhigh', permissionMode: 'auto', defaultShell: 'bash', respondToBashCommands: false, cleanupPeriodDays: 36500 });
  expect(fs.readFileSync(path.join(tmp, 'settings.json'), 'utf8')).toBe(before);
});

test('a missing file, bad JSON, and values of the wrong type give no Engine setting', () => {
  const none = { model: null, effort: null, permissionMode: null, defaultShell: null, respondToBashCommands: null, cleanupPeriodDays: null };
  expect(readEngineSettings(tmp)).toEqual(none);
  expect(fs.existsSync(path.join(tmp, 'settings.json'))).toBe(false);
  write('{ not json');
  expect(readEngineSettings(tmp)).toEqual(none);
  write({ defaultShell: 3, respondToBashCommands: 'no', cleanupPeriodDays: '30' });
  expect(readEngineSettings(tmp)).toEqual(none);
  write('[1, 2]');
  expect(readEngineSettings(tmp)).toEqual(none);
});
