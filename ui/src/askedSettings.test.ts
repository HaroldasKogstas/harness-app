import { expect, test } from 'vitest';
import { defaultSettings, pageSettings, type PageSettings } from '@harness/protocol/settings';
import { askedWith, noneAsked, pickedWith, settingsWith, unanswered } from './askedSettings.ts';

const host = (values: Partial<PageSettings> = {}): PageSettings => ({ ...pageSettings(defaultSettings), ...values });

test('a change shows at once, two fast changes of one key keep the last one, and the older answer does not put the old value back', () => {
  const first = askedWith(noneAsked, 'extensionSettings', { inbox: { volume: 80 } });
  const second = askedWith(first, 'extensionSettings', { inbox: { volume: 80, agentSessions: false } });
  expect(settingsWith(host(), second).extensionSettings).toEqual({ inbox: { volume: 80, agentSessions: false } });

  const older = host({ extensionSettings: { inbox: { volume: 80 } } });
  expect(settingsWith(older, unanswered(second, older)).extensionSettings).toEqual({ inbox: { volume: 80, agentSessions: false } });
  const answered = host({ extensionSettings: { inbox: { volume: 80, agentSessions: false } } });
  expect(unanswered(second, answered).size).toBe(0);
});

test('a reset shows the default with no mark of a change, and an answer about another key keeps the change that waits', () => {
  const asked = askedWith(askedWith(noneAsked, 'zoom', undefined), 'spellCheck', false);
  const before = host({ zoom: 150 });
  expect([settingsWith(before, asked).zoom, settingsWith(before, asked).spellCheck]).toEqual([defaultSettings.zoom, false]);
  expect(pickedWith(['zoom', 'chatWrap'], asked)).toEqual(['chatWrap', 'spellCheck']);
  expect([...unanswered(asked, host()).keys()]).toEqual(['spellCheck']);
});

test('a value that the settings do not accept changes nothing, and with no open change the settings of the PC stay the same object', () => {
  expect(askedWith(noneAsked, 'zoom', 'huge')).toBe(noneAsked);
  const settings = host();
  expect(settingsWith(settings, noneAsked)).toBe(settings);
});
