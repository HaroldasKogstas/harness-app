import { expect, test } from 'vitest';
import { z } from 'zod';
import { sharesFor } from './devices.ts';
import { defaultActivityPhrases, defaultPromptTemplates, Settings } from './settings.ts';
import { copyItems, settingClasses } from './settings-copy.ts';
import { syncAllowed, syncDefaults, syncGroups, syncItems, syncOn, syncValues, withSynced, withSyncGroup } from './settings-sync.ts';

const schemas: Record<string, z.ZodType> = { volume: z.number().int().min(0).max(100).optional(), sounds: z.object({ plan: z.boolean(), error: z.boolean() }).partial().optional(), soundPicks: z.object({ plan: z.string(), error: z.string() }).partial().optional() };

const schemaOf = (extension: string, name: string): z.ZodType | undefined => (extension === 'inbox' ? schemas[name] : undefined);

const settingsOf = (given: Record<string, unknown>): Settings => Settings.parse(given);

const template = (name: string, text = name) => ({ name, text });

test('each settings key has a decision: only settings of the work travel, and no view, path, program, or security choice does', () => {
  expect(syncItems.map((item) => item.id).sort()).toEqual(
    [
      'activityPhrases',
      'agentSearch',
      'autoCompactWindow',
      'defaultEffort',
      'defaultModel',
      'deviceLooks',
      'extensionSettings.inbox.agentSessions',
      'extensionSettings.inbox.notifications',
      'extensionSettings.inbox.soundPicks',
      'extensionSettings.inbox.sounds',
      'extensionSettings.inbox.volume',
      'extensionSettings.stats.modelColors',
      'extensionSettings.stats.monthlyPlanFee',
      'extensionSettings.whip.messages',
      'extensions',
      'keepGoingMinutes',
      'keepWarmHours',
      'keepWarmMinutes',
      'promptTemplates',
      'sessionNameModel',
      'sessionNames',
      'subagentLimit',
    ].sort(),
  );
  for (const [key, group] of Object.entries(settingClasses)) expect([key, syncItems.some((item) => item.key === key)]).toEqual([key, syncDefaults[group] !== null]);
  expect(copyItems.length).toBeGreaterThan(syncItems.length);
  expect(syncGroups.filter((group) => syncOn({}, group))).toEqual(['prompts', 'new-session', 'helpers', 'stats', 'devices']);
  expect(syncOn({ look: true }, 'look')).toBe(false);
  expect(withSyncGroup(withSyncGroup({}, 'alerts', true), 'prompts', false)).toEqual({ alerts: true, prompts: false });
  expect(withSyncGroup({ alerts: true }, 'alerts', false)).toEqual({});
});

test('a change needs the share Settings, a Prompt template and the Whip messages also Control, an Extension switch also Plugins, and a key of no group is refused', () => {
  const shares = (off: Record<string, boolean>) => sharesFor('pc', off, null);
  expect(syncAllowed('defaultModel', shares({ control: false }))).toBe(true);
  expect(syncAllowed('defaultModel', shares({ settings: false }))).toBe(false);
  expect(syncAllowed('defaultModel', shares({ sessions: false }))).toBe(false);
  expect(syncAllowed('promptTemplates/review', shares({}))).toBe(true);
  expect(syncAllowed('promptTemplates/review', shares({ control: false }))).toBe(false);
  expect(syncAllowed('extensionSettings.whip.messages', shares({}))).toBe(true);
  expect(syncAllowed('extensionSettings.whip.messages', shares({ control: false }))).toBe(false);
  expect(syncAllowed('extensions/git', shares({ plugins: false }))).toBe(false);
  expect(syncAllowed('deviceLooks/00000000-0000-4000-8000-000000000001', shares({ devices: false }))).toBe(false);
  for (const id of ['defaultPermissionMode', 'riderPath', 'keepGoingPrompt', 'devices', 'port', 'tabDesign', 'extensionSettings', 'extensionSettings.inbox.soundFolder', 'extensionSettings.git.externalDiffTools', 'promptTemplates', 'defaultModel/x', '__proto__']) expect([id, syncAllowed(id, shares({}))]).toEqual([id, false]);
});

test('one template arrives next to the own ones, a rename keeps its place, a deleted one goes, and a list that is the default again is no value', () => {
  const here = settingsOf({ promptTemplates: [template('own'), template('review'), template('last')] });
  const change = (entries: Array<{ id: string; value: unknown }>, settings = here) => withSynced(settings, entries, schemaOf).change;
  expect(change([{ id: 'promptTemplates/deploy', value: 'Deploy it' }])).toEqual({ promptTemplates: [template('own'), template('review'), template('last'), template('deploy', 'Deploy it')] });
  expect(change([{ id: 'promptTemplates/review', value: null }, { id: 'promptTemplates/check', value: 'check' }])).toEqual({ promptTemplates: [template('own'), template('check'), template('last')] });
  expect(change([{ id: 'promptTemplates/review', value: 'review' }])).toEqual({});
  expect(change([{ id: 'promptTemplates/extra', value: null }], settingsOf({ promptTemplates: [...defaultPromptTemplates, template('extra')] }))).toEqual({ promptTemplates: undefined });
  expect(change([{ id: 'activityPhrases/Counting sheep', value: true }], settingsOf({}))).toEqual({ activityPhrases: [...defaultActivityPhrases, 'Counting sheep'] });
});

test('a default is no value, and a value of another version, a path of a sound file, and an Extension that this build does not know are not taken', () => {
  expect(syncValues(settingsOf({ defaultModel: Settings.parse({}).defaultModel, keepGoingMinutes: 20 })).get('defaultModel')).toBeUndefined();
  expect(syncValues(settingsOf({ keepGoingMinutes: 20 })).get('keepGoingMinutes')).toBe(20);
  const here = settingsOf({ keepGoingMinutes: 20, extensionSettings: { git: { layout: 'top-bottom' }, inbox: { soundPicks: { plan: 'C:\\work\\demo\\beep.wav' } } } });
  expect(syncValues(here).has('extensionSettings.inbox.soundPicks/plan')).toBe(false);
  expect(
    withSynced(
      here,
      [
        { id: 'keepGoingMinutes', value: null },
        { id: 'keepWarmHours', value: 100_000 },
        { id: 'defaultEffort', value: 'effort-of-tomorrow' },
        { id: 'subagentLimit', value: 4 },
        { id: 'extensionSettings.inbox.volume', value: 40 },
        { id: 'extensionSettings.inbox.sounds/plan', value: false },
        { id: 'extensionSettings.inbox.sounds/later', value: false },
        { id: 'extensionSettings.inbox.soundPicks/plan', value: null },
        { id: 'extensionSettings.inbox.soundPicks/error', value: '\\\\server\\share\\a.wav' },
        { id: 'extensionSettings.stats.monthlyPlanFee', value: 100 },
      ],
      schemaOf,
    ),
  ).toEqual({
    change: { keepGoingMinutes: undefined, subagentLimit: 4, extensionSettings: { git: { layout: 'top-bottom' }, inbox: { soundPicks: { plan: 'C:\\work\\demo\\beep.wav' }, volume: 40, sounds: { plan: false } } } },
    taken: ['keepGoingMinutes', 'subagentLimit', 'extensionSettings.inbox.volume', 'extensionSettings.inbox.sounds/plan', 'extensionSettings.inbox.soundPicks/plan'],
  });
});
