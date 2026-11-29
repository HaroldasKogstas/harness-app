import { choiceFits, claudeCodeChoice, defaultKeys, defaultSettingKeys, effortFor, lastUsedChoice, type EngineDefaults, type ModelList, type ProjectSettings } from '@harness/protocol/launch';
import type { Settings } from '@harness/protocol/settings';

export type DefaultsInput = {
  project: Pick<ProjectSettings, 'defaultModel' | 'defaultEffort' | 'defaultPermissionMode'>;
  global: Pick<Settings, 'defaultModel' | 'defaultEffort' | 'defaultPermissionMode'>;
  lastInProject: EngineDefaults | null;
  lastGlobal: EngineDefaults | null;
  engine: EngineDefaults;
  models: ModelList;
};

export function resolveDefaults(input: DefaultsInput): EngineDefaults {
  const { claudeEfforts, ...engine } = input.engine;
  const resolved: EngineDefaults = { ...engine };
  for (const key of defaultKeys) {
    const setting = defaultSettingKeys[key];
    const project = input.project[setting];
    const global = input.global[setting];
    const fromProject = project === null ? null : project === lastUsedChoice ? (input.lastInProject?.[key] ?? null) : project;
    const fromGlobal = global === claudeCodeChoice ? null : global === lastUsedChoice ? (input.lastGlobal?.[key] ?? null) : global;
    const picked = [fromProject, fromGlobal].find((value): value is string => value !== null && choiceFits(key, value, input.models));
    if (picked !== undefined) resolved[key] = picked;
    else if (key === 'effort' && claudeEfforts !== undefined) Object.assign(resolved, { effort: effortFor(resolved.model ?? 'default', input.engine, input.models), claudeEfforts });
  }
  return resolved;
}
