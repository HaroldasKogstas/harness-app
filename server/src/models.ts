import type { DatabaseSync } from 'node:sqlite';
import { plainModel, type ModelList, type ModelRow } from '@harness/protocol/launch';
import { callEach } from './listeners.ts';
import { models as priced } from './usage/prices.ts';

export type EngineModel = { value: string; resolvedModel?: string; description?: string };

const families = ['fable', 'opus', 'sonnet', 'haiku'] as const;

const idPattern = /^claude-(fable|opus|sonnet|haiku)-(\d+)(?:-(\d{1,2}))?$/;

type Version = { family: number; major: number; minor: number; name: string };

function versionOf(id: string): Version | null {
  const [, family = '', major = '', minor] = idPattern.exec(id) ?? [];
  if (family === '') return null;
  const name = priced.find((facts) => facts.id === id)?.name ?? `${family.charAt(0).toUpperCase()}${family.slice(1)} ${major}${minor === undefined ? '' : `.${minor}`}`;
  return { family: families.indexOf(family as (typeof families)[number]), major: Number(major), minor: Number(minor ?? 0), name };
}

export function modelListOf(engine: readonly EngineModel[] | null, used: readonly string[]): ModelList {
  const notes = new Map<number, string>();
  const ids = new Set(priced.map((facts) => facts.id));
  for (const row of engine ?? []) {
    const target = row.resolvedModel ?? (row.value.startsWith('claude-') ? row.value : null);
    if (target === null) continue;
    ids.add(plainModel(target));
    const note = row.description?.split(' · ').slice(1).join(' · ') ?? '';
    const family = versionOf(plainModel(target))?.family;
    if (note !== '' && family !== undefined && !notes.has(family)) notes.set(family, note);
  }
  for (const model of used) if (!model.startsWith('<')) ids.add(plainModel(model));
  const rowOf = (id: string, name: string, note = ''): ModelRow => ({ id, name, note });
  const versions = [...ids].flatMap((id) => {
    const version = versionOf(id);
    return version === null ? [] : [{ id, ...version }];
  });
  versions.sort((a, b) => a.family - b.family || b.major - a.major || b.minor - a.minor);
  const newest = families.flatMap((_family, index) => versions.find((version) => version.family === index) ?? []);
  const resolve: Record<string, string> = {};
  for (const version of newest) resolve[families[version.family] ?? ''] = version.id;
  for (const row of engine ?? []) if (row.resolvedModel !== undefined) resolve[row.value] = plainModel(row.resolvedModel);
  if (resolve.default === undefined && resolve.opus !== undefined) resolve.default = resolve.opus;
  return {
    top: newest.map((version) => rowOf(version.id, version.name, notes.get(version.family))),
    more: [
      ...versions.filter((version) => !newest.includes(version)).map((version) => rowOf(version.id, version.name)),
      ...[...ids].filter((id) => versionOf(id) === null).sort().map((id) => rowOf(id, id)),
    ],
    resolve,
  };
}

export type ModelLists = { set(rows: readonly EngineModel[]): void; get(): ModelList; subscribe(listener: (list: ModelList) => void): () => void };

export function openModelList(db: DatabaseSync): ModelLists {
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
  const build = (): ModelList => modelListOf(stored(), usedModels.all().map((row) => String(row.model)));
  let list = build();
  return {
    set(rows) {
      upsert.run(JSON.stringify(rows.map(({ value, resolvedModel, description }) => ({ value, resolvedModel, description }))));
      const next = build();
      if (JSON.stringify(next) === JSON.stringify(list)) return;
      list = next;
      callEach(listeners, [list]);
    },
    get: () => list,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
