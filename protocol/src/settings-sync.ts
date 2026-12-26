import { z } from 'zod';
import { DeviceId, type ShareSet } from './devices.ts';
import { allows, extensionSettingAccess, settingAccess, type Access } from './remote-access.ts';
import { defaultSettings, isDefault, Settings, type PageKey, type PromptTemplate } from './settings.ts';
import { copyItem, copyItems, groupNames, type CopyItem, type SchemaOf, type SettingClass, type SettingGroup } from './settings-copy.ts';

export const syncDefaults = {
  prompts: true,
  'new-session': true,
  helpers: true,
  stats: true,
  devices: true,
  alerts: false,
  extensions: false,
  look: null,
  zoom: null,
  sidebar: null,
  chat: null,
  rail: null,
  never: null,
} as const satisfies Record<SettingClass, boolean | null>;

export type SyncGroup = { [Group in SettingClass]: (typeof syncDefaults)[Group] extends null ? never : Group }[SettingClass];

export const syncGroups = (Object.keys(syncDefaults) as SettingClass[]).filter((group): group is SyncGroup => syncDefaults[group] !== null);

export const syncTexts: Record<SyncGroup, { name: string; line: string }> = {
  prompts: { name: groupNames.prompts, line: 'A new, changed, or deleted template, phrase, or message.' },
  'new-session': { name: groupNames['new-session'], line: 'The default model and effort, the Auto-compact window, and the Subagent limit.' },
  helpers: { name: groupNames.helpers, line: 'The times of Keep going and Keep warm, the notifications of Sessions that an agent started, and the models for Session names and the agent search.' },
  stats: { name: groupNames.stats, line: 'The monthly plan fee and the color of each model.' },
  devices: { name: groupNames.devices, line: 'The name, the icon, and the color of each Device.' },
  alerts: { name: groupNames.alerts, line: 'The volume, and the sound and the notification of each Alert kind. A sound file of your own stays on its PC.' },
  extensions: { name: groupNames.extensions, line: 'Which Extensions are on. The other PC uses the change after a restart.' },
};

const isSyncGroup = (group: SettingGroup): group is SyncGroup => syncDefaults[group] !== null;

export const syncOn = (sync: Readonly<Record<string, boolean>>, group: SettingGroup): boolean => isSyncGroup(group) && (Object.hasOwn(sync, group) ? sync[group] === true : syncDefaults[group]);

export function withSyncGroup(sync: Readonly<Record<string, boolean>>, group: SyncGroup, on: boolean): Record<string, boolean> {
  const { [group]: _old, ...rest } = sync;
  return on === syncDefaults[group] ? rest : { ...rest, [group]: on };
}

type Pair = readonly [string, unknown];

type Form = { split(value: unknown): Pair[]; join(pairs: readonly Pair[]): unknown };

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

const unique = (pairs: readonly Pair[]): Pair[] => [...new Map([...pairs].reverse()).entries()].reverse();

const templates: Form = {
  split: (value) => unique((Array.isArray(value) ? (value as PromptTemplate[]) : []).map(({ name, text }) => [name, text] as const)),
  join: (pairs) => pairs.map(([name, text]) => ({ name, text })),
};

const phrases: Form = {
  split: (value) => unique((Array.isArray(value) ? (value as string[]) : []).map((phrase) => [phrase, true] as const)),
  join: (pairs) => pairs.map(([phrase]) => phrase),
};

const record: Form = {
  split: (value) => (isRecord(value) ? Object.entries(value) : []),
  join: (pairs) => Object.fromEntries(pairs),
};

const forms: Readonly<Record<string, Form>> = {
  promptTemplates: templates,
  activityPhrases: phrases,
  deviceLooks: record,
  extensions: record,
  'extensionSettings.inbox.sounds': record,
  'extensionSettings.inbox.notifications': record,
  'extensionSettings.inbox.soundPicks': record,
};

export const syncItems: readonly CopyItem[] = copyItems.filter((item) => isSyncGroup(item.group));

export const syncIdLimit = 700;

export const syncValueLimit = 200_000;

export const SyncEntry = z.object({
  id: z.string().min(1).max(syncIdLimit),
  at: z.number().int().positive().max(8_640_000_000_000_000),
  by: DeviceId,
  value: z.unknown().transform((value) => value ?? null),
});

export type SyncEntry = z.infer<typeof SyncEntry>;

const partId = (item: CopyItem, name: string): string => `${item.id}/${name}`;

type Place = { item: CopyItem; form: Form | null; name: string };

function placeOf(id: string): Place | null {
  const slash = id.indexOf('/');
  const item = copyItem(slash === -1 ? id : id.slice(0, slash));
  if (item === undefined || !isSyncGroup(item.group)) return null;
  const form = Object.hasOwn(forms, item.id) ? (forms[item.id] ?? null) : null;
  return (form === null) === (slash === -1) ? { item, form, name: slash === -1 ? '' : id.slice(slash + 1) } : null;
}

export const syncGroupOf = (id: string): SyncGroup | null => (placeOf(id)?.item.group as SyncGroup | undefined) ?? null;

export const syncKeyOf = (id: string): keyof Settings | null => {
  const item = placeOf(id)?.item;
  return item === undefined ? null : (item.key ?? 'extensionSettings');
};

const accessOf = (item: CopyItem): Access => (item.extension === undefined ? (settingAccess[item.key as PageKey] ?? 'settings') : (extensionSettingAccess[item.extension]?.[item.setting] ?? 'never'));

export function syncAllowed(id: string, shares: ShareSet): boolean {
  const item = placeOf(id)?.item;
  return item !== undefined && allows('settings', shares) && allows(accessOf(item), shares);
}

const rawOf = (settings: Settings, item: CopyItem): unknown => (item.extension === undefined ? settings[item.key] : settings.extensionSettings[item.extension]?.[item.setting]);

const cleanOf = (item: CopyItem, value: unknown): unknown => (item.extension !== undefined && item.part.clean !== undefined ? item.part.clean(value) : value);

export type SyncValues = ReadonlyMap<string, unknown>;

export function syncValues(settings: Settings): Map<string, unknown> {
  const values = new Map<string, unknown>();
  for (const item of syncItems) {
    const raw = rawOf(settings, item);
    const form = forms[item.id];
    if (form !== undefined) for (const [name, value] of form.split(cleanOf(item, raw))) values.set(partId(item, name), value);
    else if (raw !== undefined && !(item.extension === undefined && isDefault(item.key, raw))) values.set(item.id, raw);
  }
  return values;
}

export const sameValue = (first: unknown, second: unknown): boolean => JSON.stringify(first ?? null) === JSON.stringify(second ?? null);

export const syncChanges = (before: SyncValues, after: SyncValues): string[] => [...new Set([...before.keys(), ...after.keys()])].filter((id) => !sameValue(before.get(id), after.get(id)));

export const newer = (first: Pick<SyncEntry, 'at' | 'by'>, second: Pick<SyncEntry, 'at' | 'by'> | undefined): boolean => second === undefined || first.at > second.at || (first.at === second.at && first.by > second.by);

function validPart({ item, form, name }: Place, schema: z.ZodType, value: unknown): boolean {
  if (form === null) return false;
  const joined = cleanOf(item, form.join([[name, value]]));
  const parsed = joined === undefined ? undefined : schema.safeParse(joined);
  return parsed?.success === true && sameValue(form.split(parsed.data), [[name, value]]);
}

function withParts(item: CopyItem, form: Form, raw: unknown, changes: ReadonlyMap<string, unknown>): unknown {
  const pairs = form.split(raw);
  const known = new Set(pairs.map(([name]) => name));
  const shared = new Set(form.split(cleanOf(item, raw)).map(([name]) => name));
  const added = [...changes].filter(([name, value]) => value !== null && !known.has(name));
  const next = pairs.flatMap((pair): Pair[] => {
    const [name] = pair;
    const value = changes.get(name);
    if (value === undefined || (value === null && !shared.has(name))) return [pair];
    if (value !== null) return [[name, value]];
    const instead = added.shift();
    return instead === undefined ? [] : [instead];
  });
  return form.join([...next, ...added]);
}

const sameSet = (form: Form, first: unknown, second: unknown): boolean => sameValue(form.split(first).map((pair) => JSON.stringify(pair)).sort(), form.split(second).map((pair) => JSON.stringify(pair)).sort());

export function withSynced(settings: Settings, entries: readonly { id: string; value: unknown }[], extensionSchema: SchemaOf): { change: Partial<Settings>; taken: string[] } {
  const parts = new Map<CopyItem, Map<string, unknown>>();
  const change: Record<string, unknown> = {};
  const taken: string[] = [];
  let extensionSettings = settings.extensionSettings;
  const put = (item: CopyItem, value: unknown): void => {
    if (item.extension === undefined) {
      change[item.key] = value;
      return;
    }
    const { [item.setting]: _old, ...rest } = extensionSettings[item.extension] ?? {};
    const part = value === undefined ? rest : { ...rest, [item.setting]: value };
    const { [item.extension]: _part, ...others } = extensionSettings;
    extensionSettings = Object.keys(part).length === 0 ? others : { ...others, [item.extension]: part };
    change.extensionSettings = Object.keys(extensionSettings).length === 0 ? undefined : extensionSettings;
  };
  for (const { id, value: given } of entries) {
    const value = given ?? null;
    const place = placeOf(id);
    const { item, form, name } = place ?? {};
    if (place === null || item === undefined) continue;
    const schema = item.extension === undefined ? (Settings.shape[item.key] as z.ZodType) : extensionSchema(item.extension, item.setting);
    if (schema === undefined) continue;
    if (form != null && name !== undefined) {
      if (value !== null && !validPart(place, schema, value)) continue;
      parts.set(item, (parts.get(item) ?? new Map<string, unknown>()).set(name, value));
    } else {
      const parsed = value === null ? undefined : schema.safeParse(value);
      if (parsed !== undefined && !parsed.success) continue;
      const next = parsed === undefined || (item.extension === undefined && isDefault(item.key, parsed.data)) ? undefined : parsed.data;
      if (!sameValue(next ?? (item.extension === undefined ? defaultSettings[item.key] : null), rawOf(settings, item))) put(item, next);
    }
    taken.push(id);
  }
  for (const [item, changes] of parts) {
    const form = forms[item.id];
    if (form === undefined) continue;
    const raw = rawOf(settings, item);
    const next = withParts(item, form, raw, changes);
    if (sameSet(form, raw, next)) continue;
    const none = item.extension === undefined ? sameSet(form, next, defaultSettings[item.key]) : form.split(next).length === 0;
    put(item, none ? undefined : next);
  }
  return { change: change as Partial<Settings>, taken };
}
