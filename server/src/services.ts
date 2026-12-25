import path from 'node:path';
import type { Away, ClaudeAsk, ContextDetail, CoreServices, Programs, PromptRecords, RecycleBin, McpServers, BackgroundTasks, Marks, Search, HarnessEvents, LimitHitEvent, LimitHitView, PageStates, SessionList, SessionPlace, SessionRegistry, SessionStates, Worktrees, HarnessData, FolderSizes, LiveEvents, OutputEvents, PeerAlerts, SystemStats } from '@harness/extension-api';
import { incognitoOff } from '@harness/protocol/incognito';
import type { Context } from './context.ts';
import type { SentPrompts } from './sent-prompts.ts';
import type { CoreSessionList } from './sessions/session-list.ts';
import { emptySession, missingFile, readSession } from './transcript/reader.ts';
import { editedFiles, fileSides, rewindPreview, sessionChanges } from './diffs/changes.ts';
import type { DiffSide } from './diffs/rider-diff.ts';
import { diskFile, diskFiles } from './diffs/disk.ts';
import { gitBaseText, gitDiff } from './diffs/git-diff.ts';
import { gitFacts, watchGit } from './git/git-facts.ts';
import { gitService } from './git/git-service.ts';
import { createRepos } from './git/repos-service.ts';
import { createOperations, type Operations } from './git/operations.ts';
import { createClaudeAsk } from './claude-ask.ts';
import { createAgentSearch } from './agent-search.ts';
import { moveToRecycleBin, type RecycleBinHelper } from './recycle-bin.ts';
import type { TranscriptWatcher } from './transcript/watcher.ts';
import type { LimitReadings } from './usage/limits.ts';
import type { UsageReader } from './usage/usage-reader.ts';
import type { UsageRecord } from './usage/usage-record.ts';

export type StatsServices = {
  reads?: Pick<UsageReader, 'sums' | 'wordSums' | 'stats' | 'heatmap' | 'ranks'>;
  usage: Pick<UsageRecord, 'totals' | 'sums' | 'wordSums' | 'stats' | 'heatmap' | 'ranks' | 'partialBefore' | 'progress' | 'onChange'>;
  limits: Pick<LimitReadings, 'latest' | 'subscribe' | 'failedAt' | 'subscribeRun'>;
  pageStates: PageStates;
  hits: { list(): LimitHitView[]; subscribe(listener: (event: LimitHitEvent) => void): () => void };
  context: Pick<Context, 'get' | 'subscribe'>;
};

const missingWaitMs = 200;

const missingLimitMs = 3000;

const noSearch: Search = { list: async (request) => ({ results: [], total: 0, resultProjects: 0, part: request.part, projects: [] }), progress: () => ({ building: false, done: 0, total: 0 }), subscribe: () => () => {}, onChange: () => () => {} };

const noPrompts: PromptRecords = { list: async () => [], subscribe: () => () => {} };

const noRecycleBin: RecycleBin = { move: async (paths) => ({ moved: [], refused: paths.map((file) => ({ path: file, reason: 'The Recycle Bin is not in this build.' })) }) };

const noPrograms: Programs = {
  start: async () => ({ error: 'Programs are not in this build.', code: null }),
  read: async () => ({ ok: false, reason: 'failed', code: null, stderr: 'Programs are not in this build.' }),
};

const noSystem: SystemStats = { state: () => ({ sample: null, error: 'This version cannot read the numbers of the PC.' }), history: async () => ({ start: 0, step: 1000, values: {}, counts: {} }), subscribe: () => () => {} };

const binReasons: Record<string, string> = { stopped: 'The Recycle Bin did not take it.', missing: 'The file is not there.', gone: 'The file was deleted, and the Recycle Bin did not keep it.', skipped: 'The Recycle Bin skipped it.' };

export function recycleBinOf(helper: RecycleBinHelper): RecycleBin {
  return {
    async move(paths) {
      const absolute = paths.filter((file) => path.isAbsolute(file));
      const refused = paths.filter((file) => !path.isAbsolute(file)).map((file) => ({ path: file, reason: 'The path is not absolute.' }));
      if (absolute.length === 0) return { moved: [], refused };
      try {
        const results = await moveToRecycleBin(helper, absolute);
        return {
          moved: results.flatMap((item) => (item.result === 'recycled' ? [item.path] : [])),
          refused: [...refused, ...results.flatMap((item) => (item.result === 'recycled' ? [] : [{ path: item.path, reason: item.result === 'failed' ? item.error : (binReasons[item.result] ?? item.result) }]))],
        };
      } catch (error) {
        return { moved: [], refused: [...refused, ...absolute.map((file) => ({ path: file, reason: `The Recycle Bin helper stopped: ${error instanceof Error ? error.message : String(error)}` }))] };
      }
    },
  };
}

export function createCoreServices(
  watcher: TranscriptWatcher,
  sessions: SessionList & Pick<CoreSessionList, 'olderFiles'>,
  sentPrompts: Pick<SentPrompts, 'of'>,
  harnessEvents: HarnessEvents,
  registry: SessionRegistry,
  states: SessionStates,
  stats: StatsServices,
  seen: { away: Away; marks: Marks; rewindPoint?: (sessionId: string) => string | undefined; search?: Search; prompts?: PromptRecords; sessionFiles?: CoreServices['sessionFiles']; deletes?: CoreServices['deletes']; place?: SessionPlace; mcp?: McpServers; tasks?: BackgroundTasks; contextDetail?: (sessionId: string) => Promise<ContextDetail | null>; worktrees?: Worktrees; harnessData?: HarnessData; folderSizes?: FolderSizes; imports?: CoreServices['imports']; liveEvents?: LiveEvents; output?: OutputEvents; recycleBin?: RecycleBin; programs?: Programs; claude?: ClaudeAsk; agentSearch?: CoreServices['agentSearch']; riderDiff?: (name: string, left: DiffSide, right: DiffSide) => Promise<string | null>; elsewhere?: CoreServices['elsewhere']; claudeFolder?: string; builtInSounds?: string; operations?: Operations; system?: SystemStats; peerAlerts?: PeerAlerts },
): CoreServices {
  const usage = stats.reads ?? stats.usage;
  const { locks, ...operations } = seen.operations ?? createOperations();
  const read: CoreServices['transcripts']['readSession'] = async (file, options) => {
    const sessionId = path.basename(file, '.jsonl');
    const from = (place: string) => {
      const rewindPoint = seen.rewindPoint?.(sessionId);
      return readSession(place, { olderFiles: sessions.olderFiles(sessionId), ...(rewindPoint === undefined ? {} : { rewindPoint }), ...options, sentPrompts: sentPrompts.of(sessionId) });
    };
    for (let tries = 0; ; tries++) {
      const place = sessions.get(sessionId)?.file ?? file;
      try {
        return await from(tries === 0 ? file : place);
      } catch (error) {
        if (!missingFile(error)) throw error;
        if (tries * missingWaitMs >= missingLimitMs || sessions.get(sessionId) === undefined) return emptySession(file);
        if (place === file || tries > 0) await new Promise((resolve) => setTimeout(resolve, missingWaitMs));
      }
    }
  };
  return {
    transcripts: { readSession: read, subscribe: watcher.subscribe },
    changes: {
      of: async (sessionId) => {
        const session = sessions.get(sessionId);
        if (session === undefined) return null;
        const model = await read(session.file);
        return sessionChanges(model, await diskFiles(editedFiles(model)));
      },
      rewind: async (sessionId, prompt) => {
        const session = sessions.get(sessionId);
        if (session === undefined) return null;
        const model = await read(session.file);
        return rewindPreview(model, prompt, await diskFiles(editedFiles(model)));
      },
      openInRider: async (sessionId, diff, file) => {
        const session = sessions.get(sessionId);
        if (session === undefined) return `The Session ${sessionId} is not in the Session list.`;
        if (session.incognito === true) return `${incognitoOff.rider}.`;
        if (seen.riderDiff === undefined) return 'Open in Rider is not in this build.';
        if (diff === 'uncommitted' || diff === 'branch') {
          const left = session.folder === null ? null : await gitBaseText(session.folder, diff, file);
          return left === null ? 'The old text is not in git.' : seen.riderDiff(file, { text: left }, { file });
        }
        const sides = fileSides(await read(session.file), diff, file, diskFile);
        if (sides === null || sides.left === null || (!sides.disk && sides.right === null)) return 'The transcript does not hold the old text of this file.';
        return seen.riderDiff(file, { text: sides.left }, sides.disk ? { file } : { text: sides.right as string });
      },
    },
    sessions: { list: sessions.list, get: sessions.get, links: sessions.links, subscribe: sessions.subscribe, ...(sessions.ready === undefined ? {} : { ready: sessions.ready }) },
    registry: { processes: registry.processes, subscribe: registry.subscribe },
    states: { state: states.state, all: states.all, subscribe: states.subscribe, ...(states.ready === undefined ? {} : { ready: states.ready }) },
    liveEvents: seen.liveEvents ?? { subscribe: () => () => {}, past: async () => [] },
    output: seen.output ?? { subscribe: () => () => {} },
    elsewhere: seen.elsewhere ?? { get: () => null },
    claudeFolder: seen.claudeFolder ?? '',
    builtInSounds: seen.builtInSounds ?? '',
    away: seen.away,
    marks: seen.marks,
    search: seen.search ?? noSearch,
    prompts: seen.prompts ?? noPrompts,
    sessionFiles: seen.sessionFiles ?? { list: async () => ({ files: [], size: 0 }), copiedPart: async () => [] },
    deletes: seen.deletes ?? { plan: async () => ({ sessions: [], count: 0, size: 0 }), run: async () => ({ moved: [], kept: [], size: 0 }) },
    harnessEvents: { list: harnessEvents.list, subscribe: harnessEvents.subscribe },
    usage: {
      totals: async (sessionId) => stats.usage.totals(sessionId),
      sums: async (query) => usage.sums(query),
      wordSums: async (query) => usage.wordSums(query),
      stats: async (range) => usage.stats(range),
      heatmap: async () => usage.heatmap(),
      ranks: async () => usage.ranks(),
      partialBefore: async () => stats.usage.partialBefore(),
      progress: async () => stats.usage.progress(),
      subscribe: (listener) => stats.usage.onChange(listener),
    },
    limits: {
      latest: async () => stats.limits.latest(),
      subscribe: (listener) => stats.limits.subscribe(listener),
      failedAt: async () => stats.limits.failedAt(),
      subscribeRun: (listener) => stats.limits.subscribeRun(listener),
      hits: async () => stats.hits.list(),
      subscribeHits: (listener) => stats.hits.subscribe(listener),
    },
    pageStates: stats.pageStates,
    git: gitService({ facts: gitFacts, watch: watchGit, diff: gitDiff }),
    repos: { ...createRepos(), ...operations },
    repoLocks: locks,
    recycleBin: seen.recycleBin ?? noRecycleBin,
    programs: seen.programs ?? noPrograms,
    claude: seen.claude ?? createClaudeAsk(),
    agentSearch: seen.agentSearch ?? createAgentSearch(),
    system: seen.system ?? noSystem,
    peerAlerts: seen.peerAlerts ?? { subscribe: () => () => {}, subscribeEnds: () => () => {} },
    context: { get: async (sessionId) => stats.context.get(sessionId), detail: async (sessionId) => (await seen.contextDetail?.(sessionId)) ?? null, subscribe: (listener) => stats.context.subscribe(listener) },
    mcp: seen.mcp ?? { status: async () => null, reconnect: async () => {}, toggle: async () => {}, subscribe: () => () => {} },
    tasks: seen.tasks ?? { list: async () => null, stop: async () => {}, output: async () => '', subscribe: () => () => {} },
    place: seen.place ?? { of: async () => ({ extraFolders: [], engine: null }), subscribe: () => () => {} },
    worktrees: seen.worktrees ?? { folders: async () => [], made: async () => [] },
    harnessData: seen.harnessData ?? { sizes: async () => [] },
    folderSizes: seen.folderSizes ?? { walk: async () => [], watch: () => ({ take: async () => [], stop: () => {} }) },
    imports: seen.imports ?? {
      inspect: async () => {
        throw new Error('Import is not in this build.');
      },
      write: async () => {
        throw new Error('Import is not in this build.');
      },
    },
  };
}
