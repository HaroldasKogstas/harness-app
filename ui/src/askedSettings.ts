import { defaultSettings, Settings, type PageKey, type PageSettings } from '@harness/protocol/settings';

export type Asked = ReadonlyMap<PageKey, { value: unknown; picked: boolean }>;

export const noneAsked: Asked = new Map();

export const answerMs = 4000;

const same = (one: unknown, other: unknown): boolean => JSON.stringify(one) === JSON.stringify(other);

export function askedWith(asked: Asked, key: PageKey, value: unknown): Asked {
  if (value === undefined) return new Map(asked).set(key, { value: defaultSettings[key], picked: false });
  const checked = Settings.shape[key].safeParse(value);
  return checked.success ? new Map(asked).set(key, { value: checked.data, picked: true }) : asked;
}

export function unanswered(asked: Asked, host: PageSettings): Asked {
  const left = [...asked].filter(([key, { value }]) => !same(host[key], value));
  return left.length === asked.size ? asked : new Map(left);
}

export const settingsWith = (host: PageSettings, asked: Asked): PageSettings => (asked.size === 0 ? host : ({ ...host, ...Object.fromEntries([...asked].map(([key, { value }]) => [key, value])) } as PageSettings));

export const pickedWith = (host: string[] | undefined, asked: Asked): string[] | undefined =>
  host === undefined || asked.size === 0 ? host : [...host.filter((key) => !asked.has(key as PageKey)), ...[...asked].flatMap(([key, { picked }]) => (picked ? [key] : []))];
