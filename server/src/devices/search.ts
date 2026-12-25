import { z } from 'zod';
import type { DeviceSearch, DeviceSearchList } from '@harness/extension-api';
import { PeerSessionId, sharesFor } from '@harness/protocol/devices';
import { searchKinds, searchPartSize, searchSorts, type SearchList, type SearchListRequest, type SearchResult } from '@harness/protocol/search';
import type { Log } from '@harness/protocol/log';
import type { Settings } from '@harness/protocol/settings';
import type { ProjectHomes } from '../project-joins.ts';
import { sendJson, type DeviceRoutes } from './listener.ts';
import type { Signer } from './signed.ts';
import type { TrustStore } from './trust.ts';

export const deviceSearchPath = '/device/search';

export const deviceSearchVersion = 1;

export const deviceSearchMs = 5_000;

export const queryLimit = 2_000;

export const snippetLimit = 2_400;

export const whyLimit = 4_000;

export const answerLimit = 2 * 1024 * 1024;

const origins = ['app', 'cli', 'rider', 'harness'] as const;

const known =
  <T extends string>(values: readonly T[]) =>
  (list: readonly string[]): T[] =>
    list.filter((item): item is T => (values as readonly string[]).includes(item));

const Paths = z.array(z.string().max(1_000)).max(500);

export const DeviceSearchRequest = z.object({
  v: z.number().int().min(1),
  main: z.string().max(queryLimit),
  name: z.string().max(queryLimit).default(''),
  scope: z.array(z.string().max(40)).max(20).default([...searchKinds]).transform(known(searchKinds)),
  typos: z.boolean().default(true),
  sort: z
    .string()
    .max(40)
    .default('match')
    .transform((sort) => known(searchSorts)([sort])[0] ?? 'match'),
  reversed: z.boolean().default(false),
  near: z.boolean().default(false),
  part: z.number().int().min(0).max(1_000).default(0),
  filters: z
    .object({
      projects: Paths.nullable().default(null),
      offProjects: Paths.default([]),
      from: z.number().nullable().default(null),
      to: z.number().nullable().default(null),
      origins: z.array(z.string().max(40)).max(20).default([...origins]).transform(known(origins)),
      archived: z.boolean().default(true),
      unimportant: z.boolean().default(true),
    })
    .prefault({}),
});

export type DeviceSearchRequest = z.input<typeof DeviceSearchRequest>;

export function wireRequest(request: SearchListRequest): DeviceSearchRequest {
  const { query, filters } = request;
  return {
    v: deviceSearchVersion,
    main: query.main,
    name: query.name,
    scope: query.scope,
    typos: query.typos !== false,
    sort: request.sort,
    reversed: request.reversed,
    near: request.near === true,
    part: request.part,
    filters: { projects: filters.projects, offProjects: filters.offProjects, from: filters.from, to: filters.to, origins: filters.origins, archived: filters.archived, unimportant: filters.unimportant },
  };
}

export function listRequest(wire: z.output<typeof DeviceSearchRequest>): SearchListRequest {
  return {
    query: { main: wire.main, name: wire.name, scope: wire.scope.length === 0 ? [...searchKinds] : wire.scope, typos: wire.typos },
    filters: wire.filters,
    sort: wire.sort,
    reversed: wire.reversed,
    part: wire.part,
    ...(wire.near ? { near: true } : {}),
  };
}

type Mark = [number, number];

function fitMarks(marks: readonly Mark[], length: number): Mark[] {
  const kept: Mark[] = [];
  for (const [start, end] of [...marks].sort((a, b) => a[0] - b[0])) {
    if (start < 0 || end <= start || end > length) continue;
    if (kept.length > 0 && start < (kept.at(-1)?.[1] ?? 0)) continue;
    kept.push([start, end]);
  }
  return kept;
}

const WireSnippet = z.object({
  kind: z.enum(searchKinds),
  text: z.string().max(snippetLimit),
  marks: z.array(z.tuple([z.number().int(), z.number().int()])).max(200).default([]),
  sidePath: z.boolean().default(false),
  uuid: z.string().regex(/^[A-Za-z0-9_-]{1,100}$/).optional().catch(undefined),
});

const WireResult = z.object({
  sessionId: PeerSessionId,
  name: z.string().max(500).nullable().default(null),
  project: z.object({ path: z.string().max(1_000), name: z.string().max(300) }).nullable().default(null),
  origin: z.enum(origins).catch('cli'),
  archived: z.boolean().default(false),
  unimportant: z.boolean().default(false),
  created: z.number().nullable().default(null),
  lastActivity: z.number().nullable().default(null),
  length: z.number().min(0).default(0),
  size: z.number().min(0).default(0),
  hits: z.number().min(0).default(0),
  match: z.object({ score: z.number().min(0).max(1).catch(0), why: z.string().max(whyLimit).catch('') }).optional(),
  weak: z.boolean().optional(),
  lacks: z.array(z.string().max(queryLimit)).max(50).optional(),
  snippets: z
    .array(z.unknown())
    .max(10)
    .default([])
    .transform((list) =>
      list.flatMap((item) => {
        const read = WireSnippet.safeParse(item);
        if (!read.success) return [];
        const { uuid, ...snippet } = read.data;
        return [{ ...snippet, marks: fitMarks(snippet.marks, snippet.text.length), ...(uuid === undefined ? {} : { uuid }) }];
      }).slice(0, 2),
    ),
});

export const DeviceSearchAnswer = z.object({
  v: z.number().int().min(1),
  total: z.number().int().min(0),
  weak: z.number().int().min(0).default(0),
  near: z.number().int().min(0).default(0),
  top: z.number().min(0).optional().catch(undefined),
  resultProjects: z.number().int().min(0).default(0),
  results: z.array(WireResult).max(searchPartSize),
});

export function readAnswer(body: unknown): DeviceSearchList | null {
  const parsed = DeviceSearchAnswer.safeParse(body);
  if (!parsed.success) return null;
  const { total, weak, near, top, resultProjects, results } = parsed.data;
  return { total, weak, near, top: top ?? null, resultProjects, results };
}

const cutSnippet = (snippet: SearchResult['snippets'][number]): SearchResult['snippets'][number] => ({ ...snippet, text: snippet.text.slice(0, snippetLimit), marks: fitMarks(snippet.marks, Math.min(snippet.text.length, snippetLimit)) });

export function answerOf(list: SearchList): z.input<typeof DeviceSearchAnswer> {
  return {
    v: deviceSearchVersion,
    total: list.total,
    weak: list.weak ?? 0,
    near: list.near ?? 0,
    ...(list.top === undefined ? {} : { top: list.top }),
    resultProjects: list.resultProjects,
    results: list.results.slice(0, searchPartSize).map((result) => ({
      sessionId: result.sessionId,
      name: result.name === null ? null : result.name.slice(0, 500),
      project: result.project === null ? null : { path: result.project.path.slice(0, 1_000), name: result.project.name.slice(0, 300) },
      origin: result.origin,
      archived: result.archived,
      unimportant: result.unimportant,
      created: result.created,
      lastActivity: result.lastActivity,
      length: result.length,
      size: result.size,
      hits: result.hits,
      ...(result.match === undefined ? {} : { match: { score: result.match.score, why: result.match.why.slice(0, whyLimit) } }),
      ...(result.weak === undefined ? {} : { weak: result.weak }),
      ...(result.lacks === undefined ? {} : { lacks: result.lacks.slice(0, 50) }),
      snippets: result.snippets.slice(0, 2).map(cutSnippet),
    })),
  };
}

const jsonOf = (body: Buffer): unknown => {
  try {
    return JSON.parse(body.toString('utf8'));
  } catch {
    return undefined;
  }
};

async function readLimited(answer: Response, limit: number): Promise<string | null> {
  const reader = answer.body?.getReader();
  if (reader === undefined) return '';
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString('utf8');
}

export type DeviceSearchOptions = {
  routes: DeviceRoutes;
  trust: Pick<TrustStore, 'trusted'>;
  signer: () => Signer;
  settings: () => Settings['devices'];
  on: () => boolean;
  list: (request: SearchListRequest) => Promise<SearchList>;
  homes?: ProjectHomes;
  log?: Log;
};

export type DeviceSearchLink = { ask(deviceId: string, request: SearchListRequest): Promise<DeviceSearch>; close(): void };

export function openDeviceSearch(options: DeviceSearchOptions): DeviceSearchLink {
  const remove = options.routes.add({
    path: deviceSearchPath,
    methods: ['POST'],
    proof: 'signed',
    handle: async (_req, res, context) => {
      if (context.device === null) return sendJson(res, 401, { error: 'The request has no signature.' });
      const shares = sharesFor(context.device.kind, options.settings().shares, context.device.shares);
      if (!shares.sessions || !shares.search) return sendJson(res, 403, { error: 'This PC does not share Search with the Device.' });
      const parsed = DeviceSearchRequest.safeParse(jsonOf(context.body));
      if (!parsed.success) return sendJson(res, 400, { error: 'The request has a wrong form.' });
      sendJson(res, 200, answerOf(await options.list(listRequest(parsed.data))));
    },
  });
  return {
    async ask(deviceId, request) {
      const device = options.trust.trusted(deviceId);
      if (!options.on() || device === null || device.kind !== 'pc' || device.origin === null) return { state: 'off' };
      try {
        const { filters } = request;
        const there = options.homes === undefined ? request : { ...request, filters: { ...filters, projects: filters.projects === null ? null : options.homes.on(deviceId, filters.projects), offProjects: options.homes.on(deviceId, filters.offProjects) } };
        const answer = await options.signer().signedFetch(device, 'POST', deviceSearchPath, wireRequest(there), deviceSearchMs);
        if (answer.status === 403) {
          await answer.body?.cancel();
          return { state: 'refused' };
        }
        const text = answer.status === 200 ? await readLimited(answer, answerLimit) : null;
        if (answer.status !== 200) await answer.body?.cancel();
        const list = text === null ? null : readAnswer(JSON.parse(text));
        if (list === null) options.log?.('device-search-dropped', { device: deviceId, status: answer.status });
        if (list === null) return { state: 'silent' };
        return { state: 'ok', list: { ...list, results: list.results.map((result) => (result.project === null ? result : { ...result, project: { ...result.project, name: options.homes?.of(deviceId, result.project.path)?.name ?? result.project.name } })) } };
      } catch (error) {
        options.log?.('device-search-failed', { device: deviceId, error: error instanceof Error ? error.name : 'error' });
        return { state: 'silent' };
      }
    },
    close: remove,
  };
}
