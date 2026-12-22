import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { compareVersions } from '@harness/protocol/changelog';
import { replaceFile } from '@harness/protocol/files';
import { plainModel, type ModelList, type ModelRow } from '@harness/protocol/launch';
import { compareText } from '@harness/protocol/list-sort';
import { callEach } from './listeners.ts';
import { models as priced } from './usage/prices.ts';

export const newModelsMs = 30 * 60_000;

export const announceMs = 20_000;

export type EngineModel = { value: string; resolvedModel?: string; description?: string };

const families = ['fable', 'opus', 'sonnet', 'haiku'];

const idPattern = /^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?$/;

const labelPattern = /^(?:Claude )?([A-Z][a-z]+) (\d+)(?:\.(\d{1,2}))?(?![.\w])/;

type Version = { family: string; major: number; minor: number; name: string };

function versionOf(id: string): Version | null {
  const [, family = '', major = '', minor] = idPattern.exec(id) ?? [];
  if (family === '') return null;
  const name = priced.find((facts) => facts.id === id)?.name ?? `${family.charAt(0).toUpperCase()}${family.slice(1)} ${major}${minor === undefined ? '' : `.${minor}`}`;
  return { family, major: Number(major), minor: Number(minor ?? 0), name };
}

function announcedId(option: unknown): string[] {
  const { value, label } = (option ?? {}) as { value?: unknown; label?: unknown };
  if (typeof value === 'string' && value.startsWith('claude-')) return [plainModel(value)];
  const [, family, major, minor] = labelPattern.exec(typeof label === 'string' ? label : '') ?? [];
  return family === undefined ? [] : [`claude-${family.toLowerCase()}-${major}${minor === undefined ? '' : `-${minor}`}`];
}

export function announcedModels(configFile: string): string[] | null {
  try {
    const options = (JSON.parse(fs.readFileSync(configFile, 'utf8')) as { additionalModelOptionsCache?: unknown }).additionalModelOptionsCache;
    return Array.isArray(options) ? options.flatMap(announcedId) : [];
  } catch {
    return null;
  }
}

type ServedModel = { id?: unknown; min_claude_code_version?: string; disabled?: unknown };

function filesOf(folder: string): string[] {
  try {
    return fs.readdirSync(folder).map((name) => path.join(folder, name));
  } catch {
    return [];
  }
}

export function servedModels(claudeFolder: string, engineVersion: string): string[] {
  let latest: { at: number; models: ServedModel[] } = { at: 0, models: [] };
  for (const file of filesOf(path.join(claudeFolder, 'cache', 'model-catalog')).filter((name) => name.endsWith('-cc.json'))) {
    try {
      const { fetchedAt, catalog } = JSON.parse(fs.readFileSync(file, 'utf8')) as { fetchedAt: number; catalog: { config: { models: ServedModel[] } } };
      if (fetchedAt > latest.at && Array.isArray(catalog.config.models)) latest = { at: fetchedAt, models: catalog.config.models };
    } catch {}
  }
  const runs = (model: ServedModel): boolean => !model.disabled && compareVersions(model.min_claude_code_version ?? '0.0.0', engineVersion) <= 0;
  return latest.models.flatMap((model) => (typeof model?.id === 'string' && runs(model) ? [plainModel(model.id)] : []));
}

export function newestModels(engine: readonly EngineModel[] | null, served: readonly string[]): Record<string, string> {
  const aliases = (engine ?? []).flatMap(({ value, resolvedModel = '' }) => (versionOf(plainModel(resolvedModel))?.family === value ? [plainModel(resolvedModel)] : []));
  const versions = [...aliases, ...served].flatMap((id) => {
    const version = versionOf(id);
    return version === null ? [] : [{ id, ...version }];
  });
  versions.sort((a, b) => a.major - b.major || a.minor - b.minor);
  return Object.fromEntries(versions.map(({ family, id }) => [family, id]));
}

export function saveNewest(file: string, newest: Readonly<Record<string, string>>): void {
  try {
    const next = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(next, JSON.stringify(newest));
    replaceFile(next, file);
  } catch {}
}

export function modelListOf(engine: readonly EngineModel[] | null, used: readonly string[], announced: readonly string[] = []): ModelList {
  const notes = new Map<string, string>();
  const ids = new Set(priced.map((facts) => facts.id));
  for (const row of engine ?? []) {
    const target = row.resolvedModel ?? (row.value.startsWith('claude-') ? row.value : null);
    if (target === null) continue;
    ids.add(plainModel(target));
    const note = row.description?.split(' · ').slice(1).join(' · ') ?? '';
    const family = versionOf(plainModel(target))?.family;
    if (note !== '' && family !== undefined && !notes.has(family)) notes.set(family, note);
  }
  for (const id of announced) ids.add(id);
  const current = new Set([...families, ...[...ids].flatMap((id) => versionOf(id)?.family ?? [])]);
  for (const model of used) if (!model.startsWith('<')) ids.add(plainModel(model));
  const known = (id: string): Version | null => {
    const version = versionOf(id);
    return version !== null && current.has(version.family) ? version : null;
  };
  const rowOf = (id: string, name: string, note = ''): ModelRow => ({ id, name, note });
  const versions = [...ids].flatMap((id) => {
    const version = known(id);
    return version === null ? [] : [{ id, ...version }];
  });
  versions.sort((a, b) => families.indexOf(a.family) - families.indexOf(b.family) || compareText(a.family, b.family) || b.major - a.major || b.minor - a.minor);
  const newest = versions.filter((version, index) => versions[index - 1]?.family !== version.family);
  const resolve: Record<string, string> = {};
  for (const version of newest) resolve[version.family] = version.id;
  for (const row of engine ?? []) if (row.resolvedModel !== undefined) resolve[row.value] = plainModel(row.resolvedModel);
  if (resolve.default === undefined && resolve.opus !== undefined) resolve.default = resolve.opus;
  return {
    top: newest.map((version) => rowOf(version.id, version.name, notes.get(version.family))),
    more: [
      ...versions.filter((version) => !newest.includes(version)).map((version) => rowOf(version.id, version.name)),
      ...[...ids].filter((id) => known(id) === null).sort().map((id) => rowOf(id, id)),
    ],
    resolve,
  };
}

export type ModelLists = { set(rows: readonly EngineModel[]): void; refresh(): void; get(): ModelList; newest(model: string): string; subscribe(listener: (list: ModelList) => void): () => void };

export function openModelList(db: DatabaseSync, announced: () => string[] | null = () => [], served: () => string[] = () => [], save: (newest: Record<string, string>) => void = () => {}): ModelLists {
  const select = db.prepare('SELECT models FROM engine_models WHERE id = 1');
  const upsert = db.prepare('INSERT INTO engine_models (id, models) VALUES (1, ?) ON CONFLICT (id) DO UPDATE SET models = excluded.models');
  const usedModels = db.prepare('SELECT DISTINCT model FROM usage_replies WHERE model IS NOT NULL');
  const listeners = new Set<(list: ModelList) => void>();
  const stored = (): EngineModel[] | null => {
    const row = select.get();
    if (row === undefined) return null;
    try {
      return JSON.parse(String(row.models)) as EngineModel[];
    } catch {
      return null;
    }
  };
  let news: string[] = [];
  const build = (): ModelList => {
    news = announced() ?? news;
    return modelListOf(stored(), usedModels.all().map((row) => String(row.model)), news);
  };
  let list = build();
  let newest = newestModels(stored(), served());
  save(newest);
  const refresh = (): void => {
    const latest = newestModels(stored(), served());
    if (JSON.stringify(latest) !== JSON.stringify(newest)) save((newest = latest));
    const next = build();
    if (JSON.stringify(next) === JSON.stringify(list)) return;
    list = next;
    callEach(listeners, [list]);
  };
  return {
    set(rows) {
      upsert.run(JSON.stringify(rows.map(({ value, resolvedModel, description }) => ({ value, resolvedModel, description }))));
      refresh();
    },
    refresh,
    get: () => list,
    newest: (model) => (Object.hasOwn(newest, model) ? newest[model] : undefined) ?? model,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
