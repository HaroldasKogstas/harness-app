import fs from 'node:fs';
import path from 'node:path';
import { parseJson } from '@harness/protocol/files';
import { effortFor, noModels, permissionModes, type EngineDefaults, type ModelList } from '@harness/protocol/launch';

export type EngineSettings = EngineDefaults & { defaultShell: string | null; respondToBashCommands: boolean | null; cleanupPeriodDays: number | null };

const text = (value: unknown): string | null => (typeof value === 'string' && value !== '' ? value : null);

const record = (value: unknown): Record<string, unknown> => (typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {});

function readValues(claudeFolder: string, name = 'settings.json'): Record<string, unknown> {
  try {
    return record(parseJson(fs.readFileSync(path.join(claudeFolder, name), 'utf8')));
  } catch {
    return {};
  }
}

export function readEngineSettings(claudeFolder: string): EngineSettings {
  const values = readValues(claudeFolder);
  return {
    model: text(values.model),
    effort: text(values.effortLevel),
    permissionMode: text(record(values.permissions).defaultMode),
    defaultShell: text(values.defaultShell),
    respondToBashCommands: typeof values.respondToBashCommands === 'boolean' ? values.respondToBashCommands : null,
    cleanupPeriodDays: typeof values.cleanupPeriodDays === 'number' ? values.cleanupPeriodDays : null,
  };
}

export function readFolderMode(folder: string): string | null {
  const [own, shared] = ['settings.local.json', 'settings.json'].map((name) => text(record(readValues(path.join(folder, '.claude'), name).permissions).defaultMode));
  return permissionModes.find((mode) => mode === (own ?? shared)) ?? null;
}

export function readEngineDefaults(claudeFolder: string, models: ModelList = noModels): EngineDefaults {
  const values = readValues(claudeFolder);
  const efforts = Object.entries(record(values.modelSettings)).flatMap(([id, item]) => {
    const effort = text(record(item).effortLevel);
    return effort === null ? [] : [[id, effort] as const];
  });
  const defaults: EngineDefaults = { model: text(values.model), effort: text(values.effortLevel), permissionMode: text(record(values.permissions).defaultMode) };
  if (efforts.length === 0) return defaults;
  const claudeEfforts = { global: defaults.effort, models: Object.fromEntries(efforts) };
  return { ...defaults, effort: effortFor(defaults.model ?? 'default', { ...defaults, claudeEfforts }, models), claudeEfforts };
}
