import { expect, test } from 'vitest';
import { z } from 'zod';
import { defaultSettings, Settings } from './settings.ts';
import { checkedValues, copyChange, copyItems, extensionItemId, homeValues, previewOf, settingClasses, shortValue, templateLines } from './settings-copy.ts';

const inboxSchemas: Record<string, z.ZodType> = { volume: z.number().int().min(0).max(100).optional(), soundPicks: z.record(z.string(), z.string().min(1)).optional() };

const schemaOf = (extension: string, name: string): z.ZodType | undefined => (extension === 'inbox' ? inboxSchemas[name] : undefined);

const settingsOf = (given: Record<string, unknown>): Settings => Settings.parse(given);

test('each key of the settings schema has a class, and the keys of one PC and the security choices are never copied', () => {
  expect(Object.keys(settingClasses).sort()).toEqual(Object.keys(Settings.shape).sort());
  const never = Object.entries(settingClasses)
    .filter(([, group]) => group === 'never')
    .map(([key]) => key)
    .sort();
  expect(never).toEqual(['claudeFolder', 'defaultPermissionMode', 'defaultShell', 'devicePort', 'devices', 'extensionSettings', 'harnessCommands', 'keepGoingPrompt', 'newSessionDevicesOff', 'pipeName', 'port', 'riderPath', 'screenFacts', 'updateCheck', 'updateCheckAtStart']);
  expect(copyItems.map((item) => item.id)).not.toContain('extensionSettings');
});

test('the home side sends only the picked keys that are not never, and no path of a sound file', () => {
  const settings = settingsOf({ zoom: 125, tabDesign: 'classic', riderPath: 'C:\\work\\demo\\rider64.exe', defaultPermissionMode: 'plan', port: 47900, extensionSettings: { inbox: { volume: 40, soundPicks: { finished: 'message-1', error: 'C:\\work\\demo\\beep.wav' } }, git: { commitOrder: 'topo' } } });
  const values = homeValues(settings, ['zoom', 'tabDesign', 'riderPath', 'defaultPermissionMode', 'port', 'extensionSettings']);
  expect(values).toEqual({ zoom: 125, tabDesign: 'classic', [extensionItemId('inbox', 'volume')]: 40, [extensionItemId('inbox', 'soundPicks')]: { finished: 'message-1' } });
});

test('the asking side drops never keys, unknown keys, wrong forms, paths, and the parts of an Extension that this build does not know', () => {
  const checked = checkedValues(
    {
      tabDesign: 'edge',
      zoom: 'big',
      riderPath: 'C:\\work\\demo\\evil.exe',
      defaultPermissionMode: 'bypassPermissions',
      devices: { enabled: true },
      extensionSettings: { git: { custom: 'rm -rf' } },
      somethingNew: 1,
      [extensionItemId('inbox', 'volume')]: 70,
      [extensionItemId('inbox', 'soundPicks')]: { finished: '\\\\server\\share\\a.wav' },
      [extensionItemId('stats', 'monthlyPlanFee')]: 20,
    },
    schemaOf,
  );
  expect(checked.values).toEqual({ tabDesign: 'edge', [extensionItemId('inbox', 'volume')]: 70 });
  expect(checked.dropped.sort()).toEqual(['defaultPermissionMode', 'devices', 'extensionSettings', extensionItemId('inbox', 'soundPicks'), extensionItemId('stats', 'monthlyPlanFee'), 'riderPath', 'somethingNew', 'zoom'].sort());
  expect(checked.skip.has(extensionItemId('stats', 'modelColors'))).toBe(true);
  const here = settingsOf({ riderPath: 'C:\\work\\tools\\rider64.exe', defaultPermissionMode: 'default', zoom: 90 });
  const { change } = copyChange(here, checked.values, ['look', 'zoom', 'alerts'], checked.skip);
  expect(change).toEqual({ tabDesign: 'edge', extensionSettings: { inbox: { volume: 70 } } });
});

test('the preview lists each difference by group, a key that the other PC does not hold goes back to its default, and a local sound file stays', () => {
  const here = settingsOf({ tabDesign: 'edge', spinnerAnimation: 'ripple', zoom: 90, extensionSettings: { inbox: { soundPicks: { error: 'C:\\work\\demo\\beep.wav', plan: 'chime-2' } } } });
  const values = { tabDesign: 'classic', [extensionItemId('inbox', 'soundPicks')]: { finished: 'message-1' } };
  const groups = previewOf(here, values);
  expect(groups.find((group) => group.group === 'look')?.changes).toEqual([
    { id: 'tabDesign', name: 'Tab design', here: 'edge', there: 'classic' },
    { id: 'spinnerAnimation', name: 'Spinner animation', here: 'ripple', there: 'morph' },
  ]);
  expect(groups.find((group) => group.group === 'zoom')?.changes).toEqual([{ id: 'zoom', name: 'Zoom', here: '90', there: '110' }]);
  expect(groups.find((group) => group.group === 'sidebar')?.changes).toEqual([]);
  const { change, count } = copyChange(here, values, ['look', 'alerts']);
  expect(count).toBe(3);
  expect(change).toEqual({ tabDesign: 'classic', spinnerAnimation: undefined, extensionSettings: { inbox: { soundPicks: { error: 'C:\\work\\demo\\beep.wav', finished: 'message-1' } } } });
  expect(copyChange(here, values, [])).toEqual({ change: {}, count: 0 });
  expect(previewOf(defaultSettings, {}).every((group) => group.changes.length === 0)).toBe(true);
});

test('the preview names the Prompt templates that come new, get a new text, and go', () => {
  const here = settingsOf({ promptTemplates: [{ name: 'fix-build', text: 'Fix the build' }, { name: 'old-notes', text: 'Write notes' }] });
  const values = { promptTemplates: [{ name: 'fix-build', text: 'Fix the build now' }, ...Array.from({ length: 8 }, (_, index) => ({ name: `demo-${index}`, text: 'Fix the build' }))] };
  expect(previewOf(here, values).find((group) => group.group === 'prompts')?.changes).toEqual([
    { id: 'promptTemplates', name: 'Prompt templates', here: '2 templates', there: '9 templates', lines: ['New: demo-0, demo-1, demo-2, demo-3, demo-4, demo-5, and 2 more', 'New text: fix-build', 'Gone: old-notes'] },
  ]);
  expect(templateLines([{ name: 'a', text: 'x' }, { name: 'b', text: 'y' }], [{ name: 'b', text: 'y' }, { name: 'a', text: 'x' }])).toEqual(['The same templates in another order']);
});

test('a short value names a toggle, cuts a long text, and counts a long list', () => {
  expect(shortValue(true)).toBe('On');
  expect(shortValue(undefined)).toBe('Default');
  expect(shortValue(['Fix the build', 'Thinking it over'])).toBe('Fix the build, Thinking it over');
  expect(shortValue(Array.from({ length: 30 }, (_, index) => `Phrase number ${index}`))).toBe('30 items');
  expect(shortValue('x'.repeat(200))).toHaveLength(70);
});
