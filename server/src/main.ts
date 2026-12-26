import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { adminHelper, applyKeepRules, buildFolder, buildNumbers, builtInSounds, engineCopy, harnessPlugin, folderSizeHelper, gitHelper, processHelper, recycleBinHelper, readBuildInfo, systemStatsHelper, type BuildInfo } from '@harness/protocol/builds';
import { clearWhatsNewRecord } from '@harness/protocol/changelog';
import { isRemoteWindow, sharesFor } from '@harness/protocol/devices';
import { childEnvironment } from '@harness/protocol/environment';
import { draftOwner, isShell } from '@harness/protocol/draft';
import { ConfigError, defaultClaudeFolder, loadConfig, type HarnessConfig } from '@harness/protocol/config';
import type { LimitHitEvent } from '@harness/protocol';
import { createLog, keepRunning } from '@harness/protocol/log';
import { onDrive, type Networks } from '@harness/protocol/network-paths';
import { usageRunPrefix } from '@harness/protocol/pipe';
import { readToken } from '@harness/protocol/pipe-client';
import { raisePriority } from '@harness/protocol/priority';
import { offExtensions } from '@harness/protocol/settings';
import extensionEntries from 'virtual:harness-extensions';
import { openAppRecords } from './app-data/app-records.ts';
import { appDataFolder } from './app-data/place.ts';
import { followAppRewinds } from './app-data/rewinds.ts';
import { startEngineServer } from './app.ts';
import { adminStarter, adminTickMs, openAdminMode } from './admin.ts';
import { findSessions, harnessServer, openToolSessions, quietTools, sendPromptTool, type AgentToolDeps, type FindInput } from './agent-tools.ts';
import { createAgentDesk } from './agent-desk.ts';
import { createAgentCalls, createAgentReach, reachTickMs } from './agent-reach.ts';
import { readBuilds, recordOlderUpdate, watchBuilds } from './builds.ts';
import { chatRuns, openChats } from './chat/chats.ts';
import { openContext } from './context.ts';
import { openCompactWindows, startedCompact } from './compact-windows.ts';
import { createChatAsks, createChatScrolls, createChatViews } from './chat/scrolls.ts';
import { createDiskWatch, diskTickMs } from './disk-watch.ts';
import { createDrafts } from './drafts.ts';
import { createEngines } from './engines.ts';
import { startExtensions } from './extensions.ts';
import { createHarnessEvents } from './harness-events.ts';
import { watchHarnessSources } from './harness-sources.ts';
import { checkVersions } from './versions.ts';
import { connectControl, hostCommands, hostEngineLines, hostKeepsCommands, hostKeepsIncognito, hostKeepsWindows, hostMemory, hostOperations, hostProgram, hostRequest, hostSpawner, hostTerminals, listEngines, type ControlLink } from './host-link.ts';
import { createShells, shellOf } from './shells.ts';
import { readEngineSettings } from './engine-defaults.ts';
import { createTerminals } from './terminals.ts';
import { endLooseRuns, shownRuns } from './terminal-tabs.ts';
import { openRecentCommands } from './recent-commands.ts';
import { createDialogs } from './dialogs.ts';
import { readAccount } from './account.ts';
import { createFallbacks, type Fallbacks } from './fallbacks.ts';
import { openRailState } from './rail.ts';
import { openPanes } from './panes.ts';
import { withNote } from '@harness/protocol/directives';
import { fileLinkPrompt, folderLabel, permissionModes } from '@harness/protocol/launch';
import { frontMatter } from '@harness/protocol/slash';
import { createEngineFacts } from './engine-facts.ts';
import { createShutdown } from './shutdown.ts';
import { callEach } from './listeners.ts';
import { migrations } from './migrations.ts';
import { createPageStates } from './page-states.ts';
import { openProjectViews } from './project-views.ts';
import { openProjectGroups } from './project-groups.ts';
import { openRegistry } from './registry/registry.ts';
import { readProcesses } from './registry/processes.ts';
import { createGitHelper } from './git/helper.ts';
import { createOperations } from './git/operations.ts';
import { createOwnedPids, openAcceptedProcesses, openElsewhere } from './elsewhere.ts';
import { openSearchIndex } from './search/search-index.ts';
import { createCuts } from './cuts.ts';
import { createCommandList } from './commands.ts';
import { createCommandFiles } from './command-files.ts';
import { askEngineCommands, createCommandAsk } from './command-ask.ts';
import { createHistory } from './history/history.ts';
import { openChannels } from './devices/channel.ts';
import { openPeerLink, type PeerLink } from './devices/link/link.ts';
import { createNetworkFiles, testReads, type NetworkPeer } from './devices/network-files.ts';
import { createFileCopies } from './devices/file-copies.ts';
import { openNetworks, readDrives, readDrivesFile, readNamesFile } from './devices/networks.ts';
import { openSharedFolders, readSharesFile, systemShares } from './devices/shared-folders.ts';
import { createPathAsks, createPathLooks } from './path-moves.ts';
import { createStashes } from './stashes.ts';
import { createPromptRecords } from './prompts/prompt-records.ts';
import { promptTabs } from './prompts/prompt-tabs.ts';
import { createQueueStore } from './queue.ts';
import { createQueues } from './queues.ts';
import { createTurnRecords } from './turn-records.ts';
import { allowedToolsOf, createGrants } from './grants.ts';
import { createSessionActions } from './session-actions.ts';
import { findRider } from './rider.ts';
import { emptyDiffTemp, openRiderDiff } from './diffs/rider-diff.ts';
import { createAttachments } from './attachments.ts';
import { openLaunchStore, sessionLaunch } from './launch-store.ts';
import { announceMs, announcedModels, newModelsMs, openModelList, saveNewest, servedModels } from './models.ts';
import { createForks, forkLinkReader } from './fork.ts';
import { createRenames } from './rename.ts';
import { createImports, listedSoon } from './imports/imports.ts';
import { claudeConfigFile, openFolderTrust } from './trust.ts';
import { openSessionFolders, openWorktreeRecord, worktreeFolders } from './worktrees.ts';
import { createNewSessions } from './new-sessions.ts';
import { createSentPrompts, reachedEngine } from './sent-prompts.ts';
import { createCoreServices, recycleBinOf } from './services.ts';
import { createPrograms } from './programs.ts';
import { createClaudeAsk } from './claude-ask.ts';
import { agentSearchCaller, createAgentSearch } from './agent-search.ts';
import { createSession, hasTranscript, toolUseTime } from './session.ts';
import { createOutput } from './output.ts';
import { madeNameList, namingChats, openMadeNames } from './sessions/made-names.ts';
import { openSessionList } from './sessions/session-list.ts';
import { watchSettings } from './settings.ts';
import { openDevices } from './devices/devices.ts';
import { openPhoneFiles } from './devices/files/files.ts';
import { createSettingsCopy } from './settings-copy.ts';
import { openSettingsSync } from './settings-sync.ts';
import { createTailscale, fakeTailscale } from './devices/tailscale.ts';
import { shareLooks } from './devices/trust.ts';
import { openDeviceSearch } from './devices/search.ts';
import { openDevicePlaces } from './devices/places.ts';
import { gitWorktrees } from './git/git-facts.ts';
import { createProjectRepos } from './git/project-repos.ts';
import { createProjectHomes, openProjectJoins } from './project-joins.ts';
import { copySideStore, openSideStore } from './side-store.ts';
import { openIncognito } from './incognito/incognito.ts';
import { findInModel } from './incognito/find.ts';
import { joinSessions, joinTranscripts } from './incognito/joined.ts';
import { joinUsage } from './incognito/usage.ts';
import { isMemoryFile, memoryText } from './transcript/memory-files.ts';
import { placeOf } from './sessions/places.ts';
import { openExtensionStores } from './extension-stores.ts';
import { harnessDataSizes } from './harness-data.ts';
import { walkFolders, watchFolders } from './folder-sizes.ts';
import { createSystemStats } from './system/stats.ts';
import { openSessionStates } from './states/session-states.ts';
import { readPastEvents } from './states/past-events.ts';
import { openSeen } from './states/seen.ts';
import { openMarks } from './marks.ts';
import { createDeletes } from './deletes.ts';
import { createMoves, followFolder, moveTargetOf } from './moves.ts';
import { copiedPartOf } from './copied-part.ts';
import { sessionGuard, starterOf, turnRuns, type Project, type StartedBy } from '@harness/protocol/sessions';
import { cacheMs } from '@harness/protocol/keep-warm';
import { openRewindPoints, rewindTargets } from './rewind.ts';
import { createSearchList } from './search/search-list.ts';
import { bestFirst } from './search/score.ts';
import { openTabs } from './tabs.ts';
import { hideGitStatusOnce, openWindowPresets } from './window-presets.ts';
import { watchTranscripts } from './transcript/watcher.ts';
import { continueText, openLimitWaits } from './usage/limit-waits.ts';
import { engineAncestor, openKeepGoing, sessionIdle, sessionWait, shutdownBlock, stoppedText, tickMs } from './keep-going.ts';
import { fullMargin, openKeepWarm, pingCheck, stoppedText as keepWarmStoppedText } from './keep-warm.ts';
import { openRemoteControl } from './remote-control.ts';
import { openSideChat } from './side-chat.ts';
import { createSideRun } from './side-run.ts';
import { contextOf, type ContextSize } from './context-size.ts';
import { fileMemo } from './file-memo.ts';
import { readLastWords } from './last-words.ts';
import { limitHitOf, openLimitReadings, readingsOfRateLimit } from './usage/limits.ts';
import { budgetTickMs, openBudgets } from './budgets.ts';
import { openUsageReader } from './usage/usage-reader.ts';
import { openUsageRecord } from './usage/usage-record.ts';
import { openProjectSettings } from './project-settings.ts';
import { openLastUsed } from './last-used.ts';
import { hostStartRunner, startCheck, startLimitMs, startShell } from './start-commands.ts';
import { runUsage } from './usage/usage-run.ts';

const buildDir = path.join(import.meta.dirname, '..');
raisePriority();
let config: HarnessConfig;
let build: BuildInfo;
try {
  config = loadConfig(process.env);
  build = readBuildInfo(buildDir);
} catch (error) {
  if (!(error instanceof ConfigError)) throw error;
  process.stderr.write(`${error.message}\n`);
  process.exit(1);
}

const log = createLog(config.logsDir, 'server');
if (config.settingsProblem !== null) log('settings-defaults', { problem: config.settingsProblem });
const token = await readToken(config.tokenFile);
const startProgram = hostProgram(config.pipeName, token);
const enginePath = process.env.HARNESS_ENGINE ?? engineCopy(config.dataDir, build.versions.engine);
fs.mkdirSync(config.scratchFolder, { recursive: true });
const recording = process.env.HARNESS_RECORD_RUN;
const started = Date.now();
const record = (dir: 'in' | 'out', line: string): void => {
  if (recording !== undefined) fs.appendFileSync(recording, `${JSON.stringify({ t: Date.now() - started, dir, line: JSON.parse(line) })}\n`);
};

const storeFile = openSideStore(config.dataDir, migrations, log);
const claudeConfig = claudeConfigFile(config.claudeFolder, defaultClaudeFolder());
const hostSupported = await hostKeepsIncognito(config.pipeName, token);
const [hostEntries, hostEngines] = await Promise.all([hostSupported ? hostMemory(config.pipeName, token) : [], listEngines(config.pipeName, token)]);
const projectRepos = createProjectRepos();
const folderPlace = (folder: string): { project: Project; worktree: string | null } => {
  const { project, worktree } = placeOf(folder);
  const repo = projectRepos.of(project);
  return { project: { path: project, name: folderLabel(project), folderGone: !fs.existsSync(project), ...(repo === null ? {} : { repo }) }, worktree };
};
const incognito = await openIncognito({
  db: storeFile.db,
  host: { supported: hostSupported, entries: hostEntries, running: new Set(hostEngines.map((engine) => engine.session)), lines: (sessionId) => hostEngineLines(config.pipeName, token, sessionId) },
  dataDir: config.dataDir,
  claudeFolder: config.claudeFolder,
  configFile: claudeConfig,
  device: os.hostname(),
  placeOf: folderPlace,
  log,
});
const sideStore = { ...storeFile, db: incognito.rows.db };
const sentPrompts = createSentPrompts(sideStore.db);
const harnessEvents = createHarnessEvents(log, config.logsDir);
const transcripts = watchTranscripts({ claudeFolder: config.claudeFolder, db: sideStore.db, sentPrompts });
const allTranscripts = joinTranscripts(transcripts, incognito);
const appRecords = openAppRecords({ env: process.env, events: harnessEvents, log });
let rewound: ((moves: ReadonlyArray<{ from: string; to: string }>) => void) | null = null;
let limitWaits: ReturnType<typeof openLimitWaits> | null = null;
followAppRewinds(sideStore.db, appRecords, (moves) => {
  tabs.moved(moves);
  seen.reload();
  rewound?.(moves);
});
const imports = createImports({
  db: sideStore.db,
  claudeFolder: config.claudeFolder,
  rename: (sessionId, name, folder) => renames.rename(sessionId, name, folder),
  skip: (file, size) => usageRecord.skip(file, size),
  listed: (sessionId) => listedSoon(sessionList, sessionId),
});
const toolSessions = openToolSessions(sideStore.db);
let peerNameOf = (_deviceId: string, _sessionId: string): string | null => null;
const startedBy = (sessionId: string): StartedBy | null => {
  const by = toolSessions.startedBy(sessionId);
  const name = by?.device === undefined ? null : peerNameOf(by.device, by.sessionId);
  return by === null || name === null ? by : { ...by, name };
};
const sessionList = openSessionList({ repos: projectRepos, claudeFolder: config.claudeFolder, db: sideStore.db, transcripts, device: os.hostname(), sentPrompts, appRecords, forkLinks: forkLinkReader(sideStore.db), imports, startedBy, moved: (sessionId, folder) => followFolder(sideStore.db, sessionId, folder), log });
const allSessions = joinSessions(sessionList, incognito);
const renames = createRenames({ claudeFolder: config.claudeFolder, sessions: sessionList });
const usageRecord = openUsageRecord({
  db: sideStore.db,
  transcripts,
  sessions: sessionList,
  device: os.hostname(),
  claudeFolder: config.claudeFolder,
  appDataFolder: appDataFolder(process.env),
  events: harnessEvents,
  sentPrompts,
  running: (sessionId) => turnRuns(states.state(sessionId)),
  log,
});
const usageOfAll = joinUsage(usageRecord, { db: storeFile.db, device: os.hostname(), incognito, running: (sessionId) => turnRuns(states.state(sessionId)) });
const usageReads = openUsageReader({ file: path.join(config.dataDir, 'side-store.db'), version: usageRecord.version, log });
void usageRecord.ready.then(() => log('usage-record-ready', { ...usageRecord.progress(), ms: Date.now() - started }));
void transcripts.ready.then(() => log('transcripts-ready', { folder: path.join(config.claudeFolder, 'projects'), ms: Date.now() - started }));
void appRecords.ready.then(() => log('app-records-ready', { ms: Date.now() - started }));
void sessionList.ready.then(() => log('session-list-ready', { sessions: sessionList.list().length, ms: Date.now() - started }));
const registry = openRegistry({
  claudeFolder: config.claudeFolder,
  helper: { command: processHelper(buildDir), args: [] },
  claude: enginePath.endsWith('.ts') ? { command: process.execPath, args: [enginePath] } : { command: enginePath, args: [] },
  sessionHostPid: process.ppid,
  origins: sessionList,
  events: harnessEvents,
  log,
});
void registry.ready.then(() => log('registry-ready', { processes: registry.processes().length, ms: Date.now() - started }));
const states = openSessionStates({ transcripts, sessions: sessionList, registry, appRecords, endedAt: (sessionId) => records.endedAt(sessionId) });
const rewindPoints = openRewindPoints({ db: sideStore.db, transcripts });
const grants = createGrants(sideStore.db);
const ownedPids = createOwnedPids();
const owned = ownedPids.pids;
const enginePids = new Map<string, number>();
const refusedEngines = new Map<string, string>();
const elsewhere = openElsewhere({ registry, owned: () => owned, accepted: openAcceptedProcesses(sideStore.db) });
const records = createTurnRecords(sideStore.db);
const cuts = createCuts(records);
const queueStore = createQueueStore(sideStore.db);
const commandList = createCommandList(config.dataDir);
const newestFile = path.join(config.dataDir, 'newest-models.json');
const modelList = openModelList(sideStore.db, () => announcedModels(claudeConfig), () => servedModels(config.claudeFolder, build.versions.engine), (newest) => saveNewest(newestFile, newest));
setInterval(() => modelList.refresh(), newModelsMs).unref();
const shells = createShells({
  link: hostCommands(config.pipeName, token),
  shell: (command) => shellOf(readEngineSettings(config.claudeFolder).defaultShell)(command),
  respond: () => readEngineSettings(config.claudeFolder).respondToBashCommands !== false,
});
const gitHelperRoute = createGitHelper({ exe: gitHelper(buildDir), port: () => config.port });
const gitOperations = createOperations({ db: sideStore.db, host: hostOperations(config.pipeName, token), helper: gitHelperRoute, processes: () => readProcesses({ command: processHelper(buildDir), args: [] }) });
const engineFacts = createEngineFacts({ claudeFolder: config.claudeFolder, configFile: claudeConfig, version: build.versions.engine });
const mcpListeners = new Set<(sessionId: string) => void>();
const mcpOff = sideStore.db.prepare('SELECT server FROM session_mcp_off WHERE session_id = ?');
const setMcpOff = sideStore.db.prepare('INSERT INTO session_mcp_off (session_id, server) VALUES (?, ?) ON CONFLICT DO NOTHING');
const setMcpOn = sideStore.db.prepare('DELETE FROM session_mcp_off WHERE session_id = ? AND server = ?');
const taskListeners = new Set<(sessionId: string) => void>();
const taskStartOf = sideStore.db.prepare('SELECT started_at FROM task_starts WHERE session_id = ? AND task_id = ?');
const addTaskStart = sideStore.db.prepare('INSERT INTO task_starts (session_id, task_id, started_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING');
const taskStart = (sessionId: string, taskId: string): number => {
  addTaskStart.run(sessionId, taskId, Date.now());
  return Number(taskStartOf.get(sessionId, taskId)?.started_at);
};
const output = createOutput();
const pluginFolder = [harnessPlugin(buildDir), path.join(buildDir, '..', 'plugin')].find((folder) => fs.existsSync(folder));
const commandFiles = createCommandFiles({ claudeFolder: config.claudeFolder, managedFolder: path.join(process.env.ProgramFiles ?? 'C:\\Program Files', 'ClaudeCode'), harnessPlugin: () => pluginFolder });
const transcriptOf = (folder: string, sessionId: string): string => path.join(config.claudeFolder, 'projects', folder.replace(/[^a-zA-Z0-9]/g, '-'), `${sessionId}.jsonl`);
const findHere = (input: FindInput, on?: string): Promise<string> =>
  findSessions(
    input,
    {
      search: async (query) => bestFirst(await searchIndex.rank({ ...query, typos: false }), (sessionId) => sessionList.get(sessionId)?.lastActivity ?? null, Date.now()),
      sessions: sessionList,
      sentPrompts: (sessionId) => new Set(sentPrompts.of(sessionId)),
      building: () => {
        const progress = searchIndex.progress();
        return progress.building ? `The search index still builds (${progress.done} of ${progress.total} Sessions), so some hits can be missing.` : null;
      },
    },
    on,
  );
const agentToolDeps: Omit<AgentToolDeps, 'reach'> = {
  keepWarm: (input) => keepWarm.request(input),
  keepGoing: (input) => keepGoing.request({ ...input, pid: process.pid }),
  move: (sessionId, target) => {
    const found = moveTargetOf(target, sessionList.list());
    if ('error' in found) return found;
    const refused = moves.whenIdle(sessionId, found.folder);
    return refused === null ? found : { error: refused };
  },
  budget: (input) => budgets.request(input),
  admin: { run: (sessionId, input, signal) => adminMode.run(sessionId, input, signal), ask: (sessionId, request) => adminMode.ask(sessionId, request), folderOf: (sessionId) => sessionLaunch(launches, newSessions, sessionId).cwd, away: (input, caller, signal) => agentReach.runAsAdmin(input, caller, signal) },
};
const incognitoOf = (sessionId: string | undefined): { env: Record<string, string>; over: boolean } | undefined => {
  const env = sessionId === undefined ? null : incognito.environment(sessionId);
  return sessionId === undefined || env === null ? undefined : { env, over: !incognito.running(sessionId) };
};
const engines = createEngines(({ id, launch, attach, resume }) =>
  createSession({
    enginePath,
    id,
    incognito: incognitoOf(id ?? attach?.sessionId ?? resume?.sessionId),
    cwd: attach?.cwd ?? launch?.cwd ?? config.scratchFolder,
    launch,
    attach: attach?.sessionId,
    attachIdle: attach?.idle,
    attachCompact: attach?.compact,
    mcpOff: () => (attach?.sessionId ?? resume?.sessionId) === undefined ? [] : mcpOff.all(attach?.sessionId ?? resume?.sessionId ?? '').map((row) => String(row.server)),
    taskStart,
    onTasks: (sessionId) => callEach(taskListeners, [sessionId]),
    lostPrompt: () => {
      if (attach === undefined) return null;
      const last = sentPrompts.last(attach.sessionId);
      if (last === null || isShell(last.parts)) return null;
      if (incognito.isSession(attach.sessionId)) return incognito.reached(attach.sessionId, last.uuid) ? null : { parts: last.parts };
      const file = sessionList.get(attach.sessionId)?.file ?? path.join(config.claudeFolder, 'projects', (attach.cwd ?? config.scratchFolder).replace(/[^a-zA-Z0-9]/g, '-'), `${attach.sessionId}.jsonl`);
      let transcript = '';
      try {
        transcript = fs.readFileSync(file, 'utf8');
      } catch {}
      const text = last.parts.find((part) => part.kind === 'text' && part.text.trim() !== '');
      if (reachedEngine(transcript, { uuid: last.uuid, at: last.at, text: text?.kind === 'text' ? (text.text.trim().split('\n')[0] ?? '') : '' })) return null;
      log('prompt-lost', { session: attach.sessionId });
      return { parts: last.parts };
    },
    askedAt: (sessionId, toolUseId) => {
      const file = allSessions.known.get(sessionId)?.file;
      if (file === undefined) return null;
      if (isMemoryFile(file)) return toolUseTime(memoryText(file), toolUseId);
      try {
        const handle = fs.openSync(file, 'r');
        try {
          const size = fs.fstatSync(handle).size;
          const chunk = Buffer.alloc(Math.min(size, 4 * 1024 * 1024));
          fs.readSync(handle, chunk, 0, chunk.length, size - chunk.length);
          return toolUseTime(chunk.toString('utf8'), toolUseId);
        } finally {
          fs.closeSync(handle);
        }
      } catch {
        return null;
      }
    },
    resume: resume?.sessionId,
    hasTranscript: (sessionId) => hasTranscript(config.claudeFolder, sessionId),
    resumeAt: resume === undefined ? undefined : rewindPoints.get(resume.sessionId),
    allowedTools: [...(resume?.allowedTools ?? []), ...(launch === undefined ? [] : folderTrust.allowRules(launch.cwd))],
    appendSystemPrompt: settings.current().fileLinkPrompt ? fileLinkPrompt : undefined,
    subagentLimit: settings.current().subagentLimit,
    ...(settings.current().harnessCommands && incognitoOf(id ?? attach?.sessionId ?? resume?.sessionId) === undefined ? { plugin: pluginFolder, newestFile, tools: { server: (sessionId: string) => harnessServer({ ...agentToolDeps, reach: agentReach }, sessionId), quiet: quietTools } } : {}),
    cut: resume?.cut,
    records,
    onTurnEdge: (sessionId, edge) => {
      queues.edge(sessionId, edge);
      if (incognito.isSession(sessionId)) return;
      keepGoing.edge(sessionId, edge);
      if (!keepWarm.quiet(sessionId)) madeNames.want(sessionId, edge === 'end' ? 'turn-end' : 'reply');
      keepWarm.edge(sessionId, edge);
    },
    onLaunchChange: (sessionId, change) => launches.save(sessionId, { ...sessionLaunch(launches, newSessions, sessionId), ...change }),
    onCommands: (commands, cwd) => {
      commandList.set(cwd, commands, incognitoOf(id ?? attach?.sessionId ?? resume?.sessionId) === undefined ? 'session' : 'incognito');
    },
    onModels: (models) => {
      modelList.set(models);
      setTimeout(() => modelList.refresh(), announceMs).unref();
    },
    onModel: (sessionId, model) => limitWaits?.model(sessionId, model),
    onAccount: (account) => engineFacts.seen(account),
    onShell: (sessionId, command, cwd) => shells.start(sessionId, command, cwd),
    promptNote: (sessionId, text) => incognito.isSession(sessionId) ? null : [budgets.prompt(sessionId, text), adminMode.note(sessionId, text)].filter((note) => note !== null).join('\n') || null,
    toolTarget: (tool, input) => (tool === sendPromptTool && typeof input.sessionId === 'string' ? agentReach.nameOf(input.sessionId) : null),
    onContextUsage: (sessionId, usage) => context.record(sessionId, usage),
    compactWindow: (sessionId) => compactWindows.of(sessionId),
    onCut: (sessionId) => {
      log('cut-off', { session: sessionId });
      cuts.add(sessionId, Date.now());
    },
    onWritesLost: (sessionId, transcript) => {
      const detail = transcript ? 'Claude Code could not save the last part of this Session, because the drive was full. Free some space. Claude does not know that part when the Session goes on.' : 'Claude Code could not save its own settings, because the drive was full. Free some space.';
      server.notice(sessionId, detail);
      harnessEvents.emit({ kind: 'disk', detail: detail.replace('this Session', 'a Session') });
    },
    onGone: (sessionId) => void engines.stop(sessionId, false).then(() => limitWaits?.resume()),
    onLeft: (sessionId, messages) => shells.keep(sessionId, messages),
    goneHint: (sessionId) => {
      const listed = sessionList.get(sessionId);
      if (listed === undefined) return '';
      if (listed.origin !== 'app') return ' "Move to Project" in the Session menu gives the Session another folder.';
      return listed.project !== null && fs.existsSync(listed.project.path) ? ` A Fork of the Session runs in ${listed.project.path}.` : '';
    },
    onStuck: (sessionId) => server.notice(sessionId, 'Claude did not stop yet. If it does not stop soon, type /stop. The Session stays.'),
    sentPrompts,
    grants,
    states: states.harness,
    spawn: (options, sessionId, attach, cut) => {
      let letGo = (): void => {};
      const spawned = hostSpawner(
        config.pipeName,
        token,
        incognito.isSession(sessionId)
          ? (dir, line) => {
              record(dir, line);
              incognito.take(sessionId, dir, line);
            }
          : record,
        (pid) => {
          letGo = ownedPids.own(pid);
          enginePids.set(sessionId, pid);
          refusedEngines.delete(sessionId);
        },
        (reason) => refusedEngines.set(sessionId, reason),
        incognito.isSession(sessionId),
      )(options, sessionId, attach, cut);
      const known = attach === true ? enginePids.get(sessionId) : undefined;
      if (known !== undefined) letGo = ownedPids.own(known);
      spawned.once('exit', () => letGo());
      return spawned;
    },
    lastWords: async (sessionId) => refusedEngines.get(sessionId) ?? (incognito.isSession(sessionId) ? null : readLastWords(path.join(config.logsDir, `engine-${sessionId}-${enginePids.get(sessionId)}.log`))),
    onStart: (sessionId) => {
      if (!incognito.isSession(sessionId)) sessionList.recordOrigin(sessionId, 'harness');
    },
    onMessage: (sessionId, message) => {
      output.message(sessionId, message);
      limitWaits?.message(sessionId, message);
      if (message.type === 'result' && !incognito.isSession(sessionId)) keepWarm.result(sessionId, message.usage, message.is_error || message.subtype !== 'success');
      remoteControl.message(sessionId, message);
      if (message.type === 'system' && message.subtype === 'init') commandFiles.seen(message.plugins);
    },
    onRateLimit: (info, sessionId) => {
      limits.add(readingsOfRateLimit(info, Date.now()));
      const hit = limitHitOf(info, sessionId, Date.now());
      if (hit !== null) usageRecord.addHit(hit);
    },
  }),
);
const queues = createQueues({ store: queueStore, sessions: engines, paused: (sessionId) => shutdown.holds() || states.state(sessionId).limitWait !== undefined, starts: (sessionId, message) => agentDesk.starts(sessionId, message) });
let link: ControlLink | null = null;
let fallbacks: Fallbacks | null = null;
let uiBuild: number | null = null;
const shutdown = createShutdown({
  engines: {
    ids: () => [...new Set([...Object.keys(engines.states()), ...(fallbacks?.all() ?? [])])],
    hold: (sessionId) => engines.get(sessionId)?.hold() ?? (incognito.running(sessionId) ? 'incognito' : null) ?? fallbacks?.busy(sessionId) ?? null,
    waiting: (sessionId) => (engines.get(sessionId)?.view().waits.length ?? 0) > 0,
    queued: (sessionId) => queues.pending(sessionId),
    over: (sessionId) => engines.get(sessionId)?.view().state === 'stopped',
    stop: (sessionId) => engines.stop(sessionId, false).then(() => limitWaits?.resume()),
    subscribe: (listener) => {
      const stopEngines = engines.subscribe((sessionId) => listener(sessionId));
      const stopRegistry = registry.subscribe(() => listener(''));
      return () => {
        stopEngines();
        stopRegistry();
      };
    },
  },
  commands: () => terminals.commands(),
  operations: gitOperations,
  lastInput: () => seen.lastInput(),
  toHost: (message) => {
    log('shutdown-done', { message: message.__host });
    const cut = (message.__host === 'quit' || message.__host === 'full-restart') && message.cut !== undefined ? message.cut.filter((sessionId) => !incognito.isSession(sessionId)) : undefined;
    const handedOver = adminMode.handOver().catch((error: unknown) => log('admin-handover-failed', { error: String(error) }));
    const ended = Promise.all([devices.close().catch(() => {}), handedOver, incognito.endAll()]);
    void Promise.race([ended, new Promise((resolve) => setTimeout(resolve, 10_000))]).then(() => link?.send(cut === undefined ? message : { ...message, cut } as typeof message));
  },
});
const limits = openLimitReadings({
  record: usageRecord,
  runUsage: (signal) => runUsage({ enginePath, folder: path.join(config.dataDir, 'tmp', 'usage'), spawn: hostSpawner(config.pipeName, token), signal }),
  log,
});
hideGitStatusOnce(sideStore.db);
const tabs = openTabs(sideStore.db, Date.now, (sessionId) => engines.get(sessionId) !== undefined || incognito.isSession(sessionId) || sessionList.list().some((session) => session.sessionId === sessionId), incognito.holdsTab);
sessionList.subscribe((event) => {
  if (event.type === 'session-removed') tabs.gone(event.sessionId);
});
const seen = openSeen({ db: sideStore.db, states, transcripts: allTranscripts, sessions: allSessions.known, appRecords, tabs, phoneWindow: (window) => isRemoteWindow(window) && devices.trust.get(window.split(':')[1] ?? '')?.kind === 'phone' });
seen.subscribeAway((away) => limits.away(away));
const marks = openMarks({ db: sideStore.db, transcripts: allTranscripts, mutedFromStart: () => (agentAlerts ? [] : [...toolSessions.all(), ...sessionList.list().flatMap((session) => (session.link?.kind === 'child' ? [session.sessionId] : []))]) });
const dialogRun = sideStore.db.prepare('SELECT session_id FROM dialog_runs WHERE session_id = ?');
const fileSize = (file: string): number => {
  try {
    return fs.statSync(file).size;
  } catch {
    return 0;
  }
};
const searchIndex = openSearchIndex({ dataDir: config.dataDir, claudeFolder: config.claudeFolder, log, transcripts, hidden: (session) => dialogRun.get(session) !== undefined && sessionList.get(session) === undefined,
  sentPrompts: () => [...sentPrompts.all()],
  madeNames: () => madeNameList(sideStore.db),
  readOptions: (session) => {
    const rewindPoint = rewindPoints.get(session);
    return { sentPrompts: [...sentPrompts.of(session)], olderFiles: [...sessionList.olderFiles(session)], ...(rewindPoint === undefined ? {} : { rewindPoint }) };
  },
});
const unwatchIndex = searchIndex.subscribe((progress) => {
  if (progress.building) return;
  unwatchIndex();
  log('search-index-built', { sessions: progress.total, ms: Date.now() - started });
});
const promptRecords = createPromptRecords({ db: incognito.rows.apart, claudeFolder: config.claudeFolder, index: searchIndex, sessions: sessionList, tabs: () => promptTabs(tabs, (state) => newSessions.launchOf(state).cwd) });
const settings = watchSettings(config.settingsFile);
const agentAlertsNow = (): boolean => settings.current().extensionSettings.inbox?.agentSessions !== false;
let agentAlerts = agentAlertsNow();
settings.subscribe(() => {
  if (agentAlerts === agentAlertsNow()) return;
  agentAlerts = !agentAlerts;
  marks.refresh();
});
sessionList.subscribe((event) => {
  if (!agentAlerts && event.type === 'session-added' && starterOf(event.session) !== null) marks.refresh();
});
const devices = openDevices({ dataDir: config.dataDir, claudeFolder: config.claudeFolder, db: sideStore.db, settings, tailscale: process.env.HARNESS_DATA_DIR === undefined || process.env.HARNESS_DEV_REAL_TAILSCALE === '1' ? createTailscale() : fakeTailscale(), hostName: os.hostname(), log });
const sideChat = openSideChat({ db: sideStore.db });
const sideRun = createSideRun({ enginePath, claudeFolder: config.claudeFolder, spawn: hostSpawner(config.pipeName, token) });
const claudeAsk = createClaudeAsk({ enginePath, folder: path.join(config.dataDir, 'tmp', 'claude-ask'), spawn: hostSpawner(config.pipeName, token) });
const agentSearch = createAgentSearch({ enginePath, folder: path.join(config.dataDir, 'tmp', 'agent-search'), spawn: hostSpawner(config.pipeName, token), find: (input) => agentReach.find(input, agentSearchCaller), sessions: sessionList, elsewhere: (sessionId, uuid) => agentReach.hit(sessionId, uuid), sentPrompts: (sessionId) => new Set(sentPrompts.of(sessionId)), pick: () => settings.current().agentSearch });
const madeNames = openMadeNames({
  db: sideStore.db,
  sessions: sessionList,
  sentPrompts: (sessionId) => sentPrompts.of(sessionId),
  ask: (request) => claudeAsk.ask({ folder: '', input: '', ...request }).done,
  settings: () => ({ on: settings.current().sessionNames, model: settings.current().sessionNameModel }),
  onMade: (sessionId, name) => searchIndex.madeName(sessionId, name),
  log,
});
const disk = createDiskWatch([config.claudeFolder, config.dataDir], (detail) => harnessEvents.emit({ kind: 'disk', detail }));
void disk.check();
if (storeFile.restored !== null) {
  const day = /^side-store-(\d{4}-\d{2}-\d{2})/.exec(storeFile.restored)?.[1];
  harnessEvents.emit({ kind: 'disk', detail: `The file with your Tabs, marks, and Drafts was damaged. ${day === undefined ? 'The Harness started with a new one' : `The Harness uses its copy from ${day}, so newer changes are gone`}. Your Sessions are complete.` });
}
setInterval(() => void disk.check(), diskTickMs).unref();
watchHarnessSources({ emit: harnessEvents.emit, dataDir: config.dataDir, settings, watchBuilds, crash: process.env.HARNESS_SERVER_CRASH });
recordOlderUpdate(config.dataDir);
if (process.env.HARNESS_DATA_DIR === undefined) {
  void checkVersions({ db: sideStore.db, fetchJson: async (url) => (await fetch(url)).json(), emit: harnessEvents.emit, log }).check();
}
const off = offExtensions(settings.current());
const hitListeners = new Set<(event: LimitHitEvent) => void>();
const limitHits = {
  list: () => usageRecord.limitHits(),
  subscribe(listener: (event: LimitHitEvent) => void) {
    hitListeners.add(listener);
    return () => hitListeners.delete(listener);
  },
};
usageRecord.onHit((hit) => callEach(hitListeners, [{ type: 'limit-hit', hit }]));
const context = openContext({
  db: sideStore.db,
  readSession: (file) => core.transcripts.readSession(file),
  fileOf: (sessionId) => allSessions.known.get(sessionId)?.file ?? null,
  launchOf: (sessionId) => {
    const stored = launches.row(sessionId);
    return stored === null ? null : { model: stored.options.model, effort: stored.options.effort, fastMode: stored.options.fastMode === true, savedAt: stored.savedAt };
  },
});
allTranscripts.subscribe((event) => {
  if (event.type === 'lines' && event.file.agentId === undefined) context.lines(event.file.sessionId, event.lines);
});
const worktreeRecord = openWorktreeRecord(sideStore.db);
const sessionFolders = openSessionFolders(sideStore.db);
emptyDiffTemp(config.dataDir);
const binHelper =
  process.env.HARNESS_RECYCLE_BIN_HELPER === undefined
    ? { command: recycleBinHelper(buildDir), args: [] }
    : { command: process.execPath, args: [process.env.HARNESS_RECYCLE_BIN_HELPER, path.join(config.dataDir, 'fake-recycle-bin')] };
const phoneFiles = openPhoneFiles({ devices, dataDir: config.dataDir, log });
const projectJoins = openProjectJoins(sideStore.db);
const projectHomes = createProjectHomes({ sessions: () => sessionList.list(), peers: () => peers.projects(), joins: projectJoins.all, networks: () => networks.all() });
devices.subscribe(() => projectJoins.forget((deviceId) => devices.trust.get(deviceId)?.state === 'removed'));
const sharedFolders = openSharedFolders({ read: process.env.HARNESS_DATA_DIR === undefined ? systemShares(os.hostname()) : async () => readSharesFile(path.join(config.dataDir, 'shared-folders.json')) });
void sharedFolders.refresh();
const peers: PeerLink = openPeerLink({ sharedFolders, onRepos: sessionList.onRepos, projectName: (deviceId, project) => projectHomes.of(deviceId, project)?.name ?? null, devices, files: phoneFiles.waits, db: incognito.rows.apart, settings, sessions: sessionList, states: seen, lastInput: seen.lastInput, looks: seen, marks, waiting: { of: (sessionId) => (engines.get(sessionId)?.view().waits.length ?? 0) > 0, subscribe: (listener) => engines.subscribe((sessionId) => listener(sessionId)) }, ready: sessionList.ready, version: build.version ?? null, build: build.number, log });
peerNameOf = (deviceId, sessionId) => peers.list(deviceId).sessions.find((session) => session.sessionId === sessionId)?.name ?? null;
const channels = openChannels({ devices, log });
const networkPeers = (): NetworkPeer[] =>
  devices.trust.list().flatMap((device) => {
    const network = device.state === 'trusted' && device.kind === 'pc' ? peers.network(device.deviceId) : null;
    return network === null ? [] : [{ device: device.deviceId, name: device.name, network, origin: device.origin, online: peers.online(device.deviceId) }];
  });
const networkFiles = createNetworkFiles({ own: sharedFolders.own, peers: networkPeers, drive: (text) => onDrive(text, networks.all()), ...(process.env.HARNESS_DATA_DIR === undefined ? {} : { proven: () => true, reads: testReads(() => networks.all()) }) });
const networks = openNetworks({ shares: sharedFolders, read: process.env.HARNESS_DATA_DIR === undefined ? readDrives : async () => readDrivesFile(path.join(config.dataDir, 'mapped-drives.json')), peers: networkPeers, onPeers: peers.subscribe, ...(process.env.HARNESS_DATA_DIR === undefined ? { tailnet: async () => (await devices.tailnet()).peers } : { tailnet: async () => readNamesFile(path.join(config.dataDir, 'tailnet-names.json')), proven: () => true }) });
void networks.refresh();
const seenNetworks = (sees: (device: string) => boolean): Networks => {
  const all = networks.all();
  return { ...all, pcs: networkPeers().flatMap(({ device, network }) => (sees(device) ? [all.pcs.find((pc) => pc.device === device) ?? { device, network }] : [])) };
};
const askPath = createPathAsks(channels);
const core = createCoreServices(allTranscripts, allSessions.known, sentPrompts, harnessEvents, registry, seen, { usage: usageOfAll, reads: usageReads, limits, pageStates: createPageStates(sideStore.db), hits: limitHits, context }, {
  away: { get: seen.away, subscribe: seen.subscribeAway, focused: seen.focused, lastInput: seen.lastInput },
  elsewhere: { get: (sessionId) => elsewhere.get(sessionId) },
  claudeFolder: config.claudeFolder,
  builtInSounds: builtInSounds(buildDir),
  output: { subscribe: output.subscribe },
  liveEvents: { subscribe: seen.subscribeEvents, past: (since) => readPastEvents(path.join(config.claudeFolder, 'projects'), since, [...sentPrompts.all()]) },
  marks: { all: marks.all, guard: marks.guard, set: marks.set, seen: seen.mark, subscribe: marks.subscribe },
  peerAlerts: { subscribe: peers.subscribeAlerts, subscribeEnds: peers.subscribeAlertEnds },
  rewindPoint: rewindPoints.get,
  worktrees: { folders: worktreeFolders, made: async () => worktreeRecord.list() },
  harnessData: { sizes: () => harnessDataSizes(config.dataDir) },
  folderSizes: { walk: (walk) => walkFolders({ command: folderSizeHelper(buildDir), args: [] }, walk), watch: (watch) => watchFolders({ command: folderSizeHelper(buildDir), args: [] }, watch) },
  system: createSystemStats({ helper: { command: systemStatsHelper(buildDir), args: [] } }),
  recycleBin: recycleBinOf(binHelper),
  operations: gitOperations,
  programs: createPrograms({
    start: startProgram,
    rider: () => {
      const exe = settings.current().riderPath ?? riderFound();
      return exe === null ? null : { command: exe, args: [] };
    },
    env: () => Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined && !entry[0].toUpperCase().startsWith('GIT_'))),
  }),
  imports: { inspect: imports.inspect, write: (input) => imports.write(input) },
  claude: claudeAsk,
  agentSearch,
  riderDiff: (name, left, right) => {
    const exe = settings.current().riderPath ?? riderFound();
    const env = Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined));
    return openRiderDiff(exe === null ? null : { command: exe, args: [] }, config.dataDir, name, left, right, env, startProgram);
  },
  sessionFiles: { list: (sessionId) => deletes.files(sessionId), copiedPart: (sessionId) => copiedPartOf(sessionList, (file, options) => core.transcripts.readSession(file, options), sessionId) },
  deletes: { plan: (sessionIds, options) => deletes.plan(sessionIds, options), run: (sessionIds, options) => deletes.run(sessionIds, options) },
  mcp: {
    status: async (sessionId) => (await engines.get(sessionId)?.mcp()) ?? null,
    reconnect: async (sessionId, name) => {
      await engines.get(sessionId)?.mcpReconnect(name);
      callEach(mcpListeners, [sessionId]);
    },
    toggle: async (sessionId, name, enabled) => {
      await engines.get(sessionId)?.mcpToggle(name, enabled);
      if (enabled) setMcpOn.run(sessionId, name);
      else setMcpOff.run(sessionId, name);
      callEach(mcpListeners, [sessionId]);
    },
    subscribe: (listener) => {
      mcpListeners.add(listener);
      const stop = engines.subscribe((sessionId) => listener(sessionId));
      return () => {
        mcpListeners.delete(listener);
        stop();
      };
    },
  },
  tasks: {
    list: async (sessionId) => engines.get(sessionId)?.tasks() ?? null,
    stop: async (sessionId, taskId) => {
      await engines.get(sessionId)?.stopTask(taskId);
    },
    output: async (sessionId, taskId) => (await engines.get(sessionId)?.taskOutput(taskId)) ?? '',
    subscribe: (listener) => {
      taskListeners.add(listener);
      const stop = engines.subscribe((sessionId) => listener(sessionId));
      return () => {
        taskListeners.delete(listener);
        stop();
      };
    },
  },
  contextDetail: async (sessionId) => (await engines.get(sessionId)?.contextDetail()) ?? null,
  place: {
    of: async (sessionId) => ({ extraFolders: sessionLaunch(launches, newSessions, sessionId).additionalDirectories, engine: engines.get(sessionId) === undefined ? null : build.versions.engine }),
    subscribe: (listener) => engines.subscribe((sessionId) => listener(sessionId)),
  },
  search: {
    list: createSearchList({ index: searchIndex, sessions: sessionList, marks: marks.all, size: fileSize, older: (sessionId) => sessionList.olderFiles(sessionId).map((file) => path.basename(file, '.jsonl')) }),
    progress: () => searchIndex.progress(),
    subscribe: (listener) => searchIndex.subscribe(listener),
    onChange: (listener) => searchIndex.onChange((change) => listener(change.sessions)),
    device: (deviceId, request) => deviceSearch.ask(deviceId, request),
  },
  prompts: promptRecords,
});
const agentCalls = createAgentCalls(channels);
const agentDesk = createAgentDesk({
  db: sideStore.db,
  own: () => devices.summary(),
  sessions: sessionList,
  engine: (sessionId) => (incognito.isSession(sessionId) ? undefined : engines.get(sessionId)),
  state: (sessionId) => states.state(sessionId),
  launch: (sessionId) => sessionLaunch(launches, newSessions, sessionId),
  adminViews: () => adminMode.views(),
  runAsAdmin: (sessionId, input, signal) => adminMode.run(sessionId, input, signal),
  leftAway: (id) => adminMode.leftAway(id),
  notice: (sessionId, text) => server.notice(sessionId, text),
  deleted: (sessionId) => deletes.deleted(sessionId),
  queue: (sessionId) => queueStore.list(sessionId),
  read: (file) => core.transcripts.readSession(file),
  find: findHere,
  start: (input, caller) => server.startSession(input, caller),
  transcriptOf,
  prompt: (sessionId, text, id, refusal) => server.promptSession(sessionId, text, id, refusal),
  ...agentToolDeps,
});
const agentReach = createAgentReach({
  db: sideStore.db,
  desk: agentDesk,
  own: () => ({ ...devices.summary(), version: build.version ?? null }),
  on: () => settings.current().devices.agentsReach,
  peers: () =>
    !settings.current().devices.enabled
      ? []
      : devices.trust.list().flatMap((device) => (device.state === 'trusted' && device.kind === 'pc' ? [{ deviceId: device.deviceId, name: device.name, version: device.version, agents: peers.agents(device.deviceId), ...peers.list(device.deviceId) }] : [])),
  call: agentCalls.call,
  sessions: sessionList.list,
  states: states.all,
  factsOf: (sessionId) => {
    const listed = sessionList.get(sessionId);
    return { name: listed?.name ?? null, mode: agentDesk.modeOf(sessionId), admin: adminMode.views()[sessionId]?.state === 'on', fromTool: toolSessions.fromTool(sessionId), parent: toolSessions.parent(sessionId), project: listed?.project ?? null };
  },
  start: (input, caller) => server.startSession(input, caller),
  transcriptOf,
  folderOf: (value) => {
    const found = moveTargetOf(value, sessionList.list());
    return 'error' in found || fs.existsSync(found.folder) ? found : { error: 'The folder does not exist on this PC.' };
  },
  networks: () => networks.all(),
  openTab: (device, sessionId, near) => tabs.openBeside(sessionId, near, { device, view: 'session', sessionId }),
  tell: (sessionId, text) => {
    const engine = engines.get(sessionId);
    const live = engine !== undefined && engine.view().state !== 'stopped';
    if (deletes.deleted(sessionId) || (!live && !tabs.all().some((tab) => tab.sessionId === sessionId))) return 'drop';
    const parts = [{ kind: 'text' as const, text }];
    if (engine?.view().state === 'running') return engine.send(parts, 'steer') ? 'sent' : 'later';
    if (queues.pending(sessionId) || blockedNow(sessionId) !== null) return 'later';
    if (live) return engine.send(parts, 'steer') ? 'sent' : 'later';
    server.resume(sessionId, text, 'harness');
    return 'sent';
  },
});
openDevicePlaces({
  routes: devices.routes,
  settings: () => settings.current().devices,
  projects: () => [...new Set(sessionList.list().flatMap((session) => (session.project === null || session.project.folderGone ? [] : [session.project.path])))],
  worktrees: gitWorktrees,
});
const deviceSearch = openDeviceSearch({ homes: projectHomes, routes: devices.routes, trust: devices.trust, signer: devices.signer, settings: () => settings.current().devices, on: () => devices.link().state === 'on', list: (request) => core.search.list(request), log });
const launches = openLaunchStore(sideStore.db);
launches.subscribe((sessionId) => context.changed(sessionId));
const history = createHistory({ db: incognito.rows.apart, claudeFolder: config.claudeFolder, sessions: sessionList, devices: () => peers.prompts() });
const newSessions = createNewSessions({ claudeFolder: config.claudeFolder, scratchFolder: config.scratchFolder, sessions: sessionList, models: modelList.get });
const folderTrust = openFolderTrust({ db: sideStore.db, configFile: claudeConfig });
const commandAsk = createCommandAsk(
  commandList,
  async (folder) => {
    const asked = Date.now();
    const commands = await askEngineCommands({ enginePath, claudeFolder: config.claudeFolder, plugin: () => (settings.current().harnessCommands ? pluginFolder : undefined), spawn: hostSpawner(config.pipeName, token) }, folder);
    log('engine-commands', { commands: commands?.length ?? null, ms: Date.now() - asked });
    return commands;
  },
  () => {
    const folder = newSessions.stateFor(null).folder;
    return folder === null || folderTrust.needsAsk(folder, folder) ? config.scratchFolder : folder;
  },
);
const terminals = await createTerminals({
  db: sideStore.db,
  link: hostTerminals(config.pipeName, token),
  folderOf: (sessionId) => sessionLaunch(launches, newSessions, sessionId).cwd,
  programFiles: process.env.ProgramFiles ?? 'C:\\Program Files',
  systemRoot: process.env.SystemRoot,
  outputDir: path.join(config.dataDir, 'terminal-output'),
  keepsWindows: hostKeepsWindows(config.pipeName, token),
});
const claudeCli = enginePath.endsWith('.ts') ? { command: process.execPath, args: [enginePath] } : { command: enginePath, args: [] };
const dialogs = createDialogs({
  db: sideStore.db,
  cli: claudeCli,
  home: os.homedir(),
  folderOf: (sessionId) => sessionLaunch(launches, newSessions, sessionId).cwd,
  terminals,
  engines: { get: (sessionId) => engines.get(sessionId), ids: () => Object.keys(engines.states()) },
  onSignIn: () => engineFacts.changed(),
});
const attachments = createAttachments(config.dataDir, incognito.filesFolder);
try {
  const named = ['SELECT data AS t FROM drafts', 'SELECT data AS t FROM sent_prompts', 'SELECT parts AS t FROM queued_prompts', 'SELECT parts AS t FROM unsent_drafts', 'SELECT parts AS t FROM stashes']
    .map((sql) => sideStore.db.prepare(sql).all().map((row) => String(row.t ?? '')).join('\n'))
    .join('\n');
  attachments.sweep((file) => named.includes(JSON.stringify(file).slice(1, -1)));
} catch (error) {
  log('attachments-sweep-failed', { error: String(error) });
}
const sessionHeld = (sessionId: string): string | null => {
  const answer = sessionGuard(elsewhere.get(sessionId), fallbacks?.all().includes(sessionId) === true)('delete');
  return answer.on ? null : answer.reason;
};
const sessionBusy = (sessionId: string): boolean => engines.get(sessionId)?.busy() === true || states.state(sessionId).busy;
const sessionRefusal = (sessionId: string): string | null => sessionHeld(sessionId) ?? (sessionBusy(sessionId) ? 'The Session is busy' : null);
const deletes = createDeletes({
  db: sideStore.db,
  claudeFolder: config.claudeFolder,
  temp: process.env.TEMP ?? os.tmpdir(),
  dataDir: config.dataDir,
  helper: binHelper,
  sessions: { get: sessionList.get, list: sessionList.list, olderFiles: sessionList.olderFiles, forks: (sessionId) => sessionList.links(sessionId).forks, relist: sessionList.relist, removing: sessionList.removing },
  refusal: sessionRefusal,
  storageRefusal: (sessionId) => (tabs.all().some((tab) => tab.sessionId === sessionId) ? 'It is in a Tab' : marks.all().sessions[sessionId]?.pinned === true ? 'It is pinned' : null),
  stopEngine: (sessionId) => engines.stop(sessionId),
  copiedPart: (forkId, sourceId) => copiedPartOf(sessionList, (file, options) => core.transcripts.readSession(file, options), forkId, sourceId),
});
const moves = createMoves({
  db: sideStore.db,
  claudeFolder: config.claudeFolder,
  helper: binHelper,
  sessions: sessionList,
  refusal: sessionHeld,
  busy: sessionBusy,
  idle: (sessionId) => {
    const engine = engines.get(sessionId);
    return sessionIdle(engine !== undefined && engine.view().state !== 'stopped' && engine.busy(), states.state(sessionId));
  },
  changes: (listener) => {
    const stopEngines = engines.subscribe((sessionId) => listener(sessionId));
    const stopStates = states.subscribe((event) => event.type === 'session-state' && listener(event.sessionId));
    return () => {
      stopEngines();
      stopStates();
    };
  },
  notice: (sessionId, text) => server.notice(sessionId, text),
  stopEngine: (sessionId) => engines.stop(sessionId),
});
const cleanup = (): void => {
  deletes.cleanup();
  seen.reload();
};
void sessionList.ready.then(cleanup);
setInterval(cleanup, 24 * 60 * 60 * 1000).unref();
fallbacks = createFallbacks({
  db: sideStore.db,
  cli: claudeCli,
  terminals,
  engines: { hold: (sessionId) => engines.get(sessionId)?.hold() ?? null, waiting: (sessionId) => (engines.get(sessionId)?.view().waits.length ?? 0) > 0, stop: (sessionId) => engines.stop(sessionId) },
  elsewhere: (sessionId) => elsewhere.get(sessionId) !== null,
  launchOf: (sessionId) => sessionLaunch(launches, newSessions, sessionId),
  grantsOf: (sessionId) => allowedToolsOf(grants.of(sessionId)),
  compactWindow: (sessionId) => compactWindows.of(sessionId),
  registry,
  owned,
  transcriptOf: (sessionId) => sessionList.get(sessionId)?.file ?? null,
  saveLaunch: (sessionId, changes) => {
    const mode = permissionModes.find((item) => item === changes.permissionMode);
    launches.save(sessionId, { ...sessionLaunch(launches, newSessions, sessionId), ...(changes.model === undefined ? {} : { model: changes.model }), ...(mode === undefined ? {} : { permissionMode: mode }) });
  },
});
const panes = openPanes(sideStore.db);
rewound = (moves) => {
  const owners = new Set(terminals.state().terminals.map((terminal) => terminal.sessionId));
  for (const { from, to } of moves) if (owners.has(from)) terminals.adopt(from, to);
  panes.moved(moves);
  fallbacks?.moved(moves);
};
const idleNow = (sessionId: string): boolean => {
  const engine = engines.get(sessionId);
  return sessionIdle(engine !== undefined && engine.view().state !== 'stopped' && engine.busy(), states.state(sessionId));
};
const blockedNow = (sessionId: string): string | null => {
  const held = shutdownBlock(shutdown);
  if (held !== null) return held;
  const answer = sessionGuard(elsewhere.get(sessionId), fallbacks?.all().includes(sessionId) === true, imports.record(sessionId)?.resumeFailed ?? null)('engine');
  if (!answer.on) return answer.reason;
  if (incognito.isSession(sessionId) ? !incognito.running(sessionId) : sessionList.get(sessionId) === undefined && engines.get(sessionId) === undefined) return 'The Session has no transcript yet';
  return sessionWait((engines.get(sessionId)?.view().waits.length ?? 0) > 0, states.state(sessionId));
};
const keepGoing = openKeepGoing({
  db: sideStore.db,
  settings: () => ({ minutes: settings.current().keepGoingMinutes, prompt: settings.current().keepGoingPrompt }),
  readings: () => limits.latest(),
  idle: idleNow,
  blocked: blockedNow,
  send: (sessionId, text) => {
    const note = adminMode.note(sessionId, text);
    server.resume(sessionId, note === null ? text : withNote(text, note), 'harness');
  },
  onStopped: (sessionId) => harnessEvents.emit({ kind: 'keep-going', sessionId, detail: stoppedText }),
  known: (sessionId) => sessionList.get(sessionId) !== undefined || (engines.get(sessionId) !== undefined && !incognito.isSession(sessionId)),
  nameOf: (sessionId) => sessionList.get(sessionId)?.name ?? null,
  findSession: async (pid, enginePid) => {
    const [table, running] = await Promise.all([readProcesses({ command: processHelper(buildDir), args: [] }), listEngines(config.pipeName, token)]);
    return engineAncestor(table, pid, new Map(running.filter((engine) => !engine.session.startsWith(usageRunPrefix)).map((engine) => [engine.pid, engine.session])), enginePid);
  },
});
engines.subscribe((sessionId) => keepGoing.touch(sessionId));
const adminMode = openAdminMode({
  db: sideStore.db,
  dataDir: config.dataDir,
  logsDir: config.logsDir,
  host: process.ppid,
  build: build.number,
  start: adminStarter(adminHelper(buildDir)),
  needsRights: process.env.HARNESS_DATA_DIR === undefined,
  notice: (sessionId, text) => server.notice(sessionId, text),
  tell: (sessionId, text) => {
    const engine = engines.get(sessionId);
    return engine?.view().state === 'running' && engine.send([{ kind: 'text', text }], 'steer');
  },
  toolsOn: () => settings.current().harnessCommands,
  nameOf: (sessionId) => sessionList.get(sessionId)?.name ?? null,
  place: () => devices.card().name,
  deviceName: (deviceId) => devices.trust.get(deviceId)?.name ?? null,
  mayTurnOn: (deviceId) => {
    const device = devices.trust.trusted(deviceId);
    return device?.kind === 'pc' && sharesFor(device.kind, settings.current().devices.shares, device.shares).terminal;
  },
  deleted: deletes.deleted,
  event: log,
});
const skillText = (name: string): string => {
  try {
    return frontMatter(fs.readFileSync(path.join(pluginFolder ?? '', 'skills', name, 'SKILL.md'), 'utf8')).body.trim();
  } catch {
    return '';
  }
};
const directiveTexts = { role: skillText('overseer'), rules: skillText('budget') };
const budgets = openBudgets({
  db: sideStore.db,
  readings: () => limits.latest(),
  active: (sessionId) => {
    const engine = engines.get(sessionId);
    return engine !== undefined && engine.view().state !== 'stopped' && (!idleNow(sessionId) || keepGoing.on(sessionId));
  },
  tell: (sessionId, text) => engines.get(sessionId)?.send([{ kind: 'text', text }], 'steer') ?? false,
  notice: (sessionId, text) => server.notice(sessionId, text),
  hold: (on) => limits.hold(on),
  texts: () => directiveTexts,
});
limits.subscribe(() => budgets.check());
const cacheMemo = fileMemo<ContextSize | null>(50, null);
const keepWarm = openKeepWarm({
  db: sideStore.db,
  settings: () => ({ hours: settings.current().keepWarmHours, minutes: settings.current().keepWarmMinutes }),
  readings: () => limits.latest(),
  idle: idleNow,
  blocked: (sessionId) => {
    const reason = blockedNow(sessionId);
    return reason === null ? null : `${reason.charAt(0).toLowerCase()}${reason.slice(1)}`;
  },
  cache: async (sessionId) => {
    const file = sessionList.get(sessionId)?.file;
    const [facts, view] = await Promise.all([file === undefined ? null : cacheMemo(file, () => contextOf(file)), context.get(sessionId)]);
    return { at: facts?.cacheAt ?? null, full: view !== null && view.length !== null && view.point !== null && view.length + fullMargin >= view.point };
  },
  check: async (sessionId) => {
    server.resume(sessionId);
    const engine = engines.get(sessionId);
    return pingCheck(() => engine?.usage() ?? Promise.resolve(null), (await context.get(sessionId))?.length ?? null);
  },
  send: (sessionId, text) => server.resume(sessionId, text, 'harness'),
  onStopped: (sessionId) => harnessEvents.emit({ kind: 'keep-warm', sessionId, detail: keepWarmStoppedText }),
  known: (sessionId) => sessionList.get(sessionId) !== undefined || (engines.get(sessionId) !== undefined && !incognito.isSession(sessionId)),
  nameOf: (sessionId) => sessionList.get(sessionId)?.name ?? null,
  recent: async () => {
    const at = Date.now();
    const live = engines.states();
    const written = (file: string): Promise<boolean> => fs.promises.stat(file).then(({ mtimeMs }) => at - mtimeMs < cacheMs, () => false);
    const all = sessionList.list();
    const warm = await Promise.all(all.map(async (session) => live[session.sessionId] !== undefined || (await written(session.file))));
    const listed = all.filter((_, index) => warm[index] === true);
    return Promise.all(
      listed.map(async (session) => {
        const facts = await cacheMemo(session.file, () => contextOf(session.file));
        const held = !sessionGuard(elsewhere.get(session.sessionId), fallbacks?.all().includes(session.sessionId) === true, imports.record(session.sessionId)?.resumeFailed ?? null)('engine').on;
        return { sessionId: session.sessionId, cacheAt: facts?.cacheAt ?? null, size: facts?.size ?? 0, held };
      }),
    );
  },
});
const remoteControl = openRemoteControl({ db: sideStore.db, notice: (sessionId, text) => server.notice(sessionId, text) });
const compactWindows = openCompactWindows({
  db: sideStore.db,
  context,
  global: () => settings.current().autoCompactWindow,
  engine: (sessionId) => engines.get(sessionId),
  running: () => Object.keys(engines.states()),
  held: (sessionId) => remoteControl.ids().includes(sessionId) || incognito.isSession(sessionId),
  retire: (sessionId) => engines.retire(sessionId, 'compact'),
  unretire: (sessionId) => engines.unretire(sessionId, 'compact'),
});
settings.subscribe(() => compactWindows.globalChanged());
engines.subscribe((sessionId) => compactWindows.settle(sessionId));
remoteControl.subscribe(() => {
  for (const sessionId of Object.keys(engines.states())) compactWindows.settle(sessionId);
});
engines.subscribe((sessionId, engine) => {
  if (engine === null || engine.state === 'stopped') remoteControl.ended(sessionId);
});
engines.subscribe((sessionId) => queues.recheck(sessionId));
engines.subscribe((sessionId) => adminMode.touch(sessionId));
adminMode.subscribe(() => {
  for (const sessionId of Object.keys(queues.all())) queues.recheck(sessionId);
});
const riderFound = (): string | null => findRider({ programFiles: [process.env.ProgramFiles ?? 'C:\\Program Files', process.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)'], localAppData: process.env.LOCALAPPDATA ?? '' });
const projectViews = openProjectViews(sideStore.db);
const extensionHost = startExtensions(extensionEntries, { isOn: (name) => !off.includes(name), core, settings, stores: openExtensionStores(sideStore.db, () => copySideStore(storeFile.db, path.join(config.dataDir, 'side-store-copies'), sideStore.version, log)), log });
const settingsCopy = createSettingsCopy({ devices, settings, settingsFile: config.settingsFile, version: build.version ?? String(build.number), extensionSchema: (extension, name) => extensionHost.settingSchema?.(extension, name) });
peers.follow({ keepGoing, keepWarm, adminMode });
const settingsSync = openSettingsSync({ db: sideStore.db, settings, self: () => devices.identity().deviceId, extensionSchema: (extension, name) => extensionHost.settingSchema?.(extension, name), log });
shareLooks(devices.trust, settings);
void Promise.resolve(extensionHost.ready).then(() => peers.sync(settingsSync));
const server = await startEngineServer({
  log,
  devices,
  agentCall: async (call) => {
    const device = devices.trust.get(call.deviceId);
    return device?.kind === 'pc' ? agentDesk.serve({ ...call, caller: { ...call.caller, device: device.name } }) : { text: 'Only a PC sends the calls of agents.', error: true };
  },
  settingsCopy,
  toolSessions,
  riderFound,
  rail: openRailState(sideStore.db),
  panes,
  terminals,
  fallbacks,
  dialogs,
  engineFacts,
  account: () => readAccount(claudeCli, childEnvironment(process.env, { claudeFolder: config.claudeFolder, defaultClaudeFolder: defaultClaudeFolder(), named: {} })),
  shutdown,
  system: () => core.system.state().sample,
  shells,
  attachments,
  port: config.port,
  token,
  gitHelper: gitHelperRoute,
  uiDir: () => path.join(uiBuild === null ? buildDir : buildFolder(config.dataDir, uiBuild), 'ui'),
  olderUi: () => buildNumbers(config.dataDir).map((build) => path.join(buildFolder(config.dataDir, build), 'ui')),
  engines,
  tabs,
  presets: openWindowPresets(sideStore.db),
  projectViews,
  projectGroups: openProjectGroups(sideStore.db, projectViews),
  projectJoins,
  onRepos: sessionList.onRepos,
  newSessions,
  launches,
  records,
  cuts,
  queues,
  commands: commandList,
  commandFiles,
  wantCommands: (folder) => commandAsk.want(folder),
  models: modelList,
  history,
  peers,
  channels,
  networkFiles,
  networks,
  fileCopies: createFileCopies({ folder: path.join(os.tmpdir(), 'harness-opened'), file: channels.file }),
  pathLooks: ({ viewer, sees, allowed }) => createPathLooks({ networks: () => seenNetworks(sees), files: networkFiles, ask: (device, file) => (sees(device) ? askPath(device, viewer, file) : Promise.reject(new Error('This window does not see the other PC.'))), allowed }),
  phoneFiles,
  stashes: createStashes(sideStore.db, history),
  onCutOff: (sessionId, told) => states.harness(sessionId).stopped('cut-off', undefined, told),
  grants,
  forks: createForks({ claudeFolder: config.claudeFolder, db: sideStore.db, sessions: sessionList, readSession: core.transcripts.readSession, launches, grants, newSessions, sentPrompts, compactWindows, sessionFolders }),
  renames,
  imports: {
    record: imports.record,
    resumeFailed: (sessionId, reason) => {
      imports.resumeFailed(sessionId, reason);
      sessionList.relist(sessionId);
    },
    engineVersion: build.versions.engine,
  },
  folderTrust,
  worktrees: worktreeRecord,
  sessionFolders,
  elsewhere,
  sessionActions: createSessionActions({
    claude: enginePath.endsWith('.ts') ? { command: process.execPath, args: [enginePath] } : { command: enginePath, args: [] },
    explorer: { command: path.join(process.env.SystemRoot ?? 'C:\\Windows', 'explorer.exe'), args: [] },
    rider: () => {
      const exe = settings.current().riderPath ?? riderFound();
      return exe === null ? null : { command: exe, args: [] };
    },
    sessions: sessionList,
    processEnv: process.env,
    claudeFolder: config.claudeFolder,
    start: startProgram,
  }),
  drafts: createDrafts(sideStore.db),
  settings,
  disk,
  extensions: extensionHost,
  sessions: allSessions.shown,
  incognito,
  registry,
  states: seen,
  seen,
  marks,
  words: (sessionId) => usageOfAll.words(sessionId),
  sentPrompts,
  deletes,
  deleted: deletes.deleted,
  moves,
  rewinds: {
    async targets(sessionId) {
      const file = sessionList.get(sessionId)?.file;
      return file === undefined ? [] : rewindTargets(await core.transcripts.readSession(file));
    },
    set: rewindPoints.set,
  },
  limits,
  limitHits,
  keepGoing,
  adminMode,
  keepWarm,
  remoteControl,
  compactWindows,
  sideChat,
  sideRun,
  hasTranscript: (sessionId) => hasTranscript(config.claudeFolder, sessionId),
  restart: (part) => link?.send({ __host: 'restart', part }),
  update: () => link?.send({ __host: 'update' }),
  updateCheck: () => link?.send({ __host: 'update-check' }),
  projectSettings: openProjectSettings(sideStore.db),
  recentCommands: openRecentCommands(sideStore.db),
  lastUsed: openLastUsed(sideStore.db),
  startCommands: hostStartRunner(hostCommands(config.pipeName, token), (command) => startShell(settings.current().defaultShell, { programFiles: process.env.ProgramFiles ?? 'C:\\Program Files', systemRoot: process.env.SystemRoot ?? 'C:\\Windows' }, command)),
  startCheck: startCheck(() => hostKeepsCommands(config.pipeName, token)),
  startLimitMs: Number(process.env.HARNESS_TEST_START_LIMIT_MS ?? startLimitMs),
  testSlowMs: process.env.HARNESS_DATA_DIR === undefined ? 0 : Number(process.env.HARNESS_TEST_SLOW_MS ?? 0),
  sessionsReady: sessionList.ready,
  rebuildIndex: () => searchIndex.rebuild(),
  builds: {
    list: () => readBuilds(config.dataDir),
    subscribe: (listener) => watchBuilds(config.dataDir, listener),
    request: (message) => hostRequest(config.pipeName, token, message),
    seen: () => clearWhatsNewRecord(config.dataDir),
  },
  chats: namingChats(openChats({
    sessions: allSessions.known,
    transcripts: core.transcripts,
    scrolls: createChatScrolls(sideStore.db),
    views: createChatViews(sideStore.db),
    asks: createChatAsks(sideStore.db),
    prompts: sentPrompts,
    settings,
    live: engines.live,
    states: {
      running: (sessionId) => chatRuns(states.state(sessionId)),
      background: (sessionId) => engines.get(sessionId)?.tasks()?.running ?? null,
      subscribe: (listener) => {
        taskListeners.add(listener);
        const stop = states.subscribe((event) => event.type === 'session-state' && listener(event.sessionId));
        return () => {
          taskListeners.delete(listener);
          stop();
        };
      },
    },
    starting: (sessionId) => engines.get(sessionId) !== undefined,
    projectOf: (sessionId) => {
      const folder = launches.row(sessionId)?.options.cwd;
      return folder === undefined ? null : folderPlace(folder).project;
    },
    network: networkFiles,
    listed: sessionList.ready,
    search: {
      searchSession: async (sessionId, query) => {
        const file = incognito.get(sessionId)?.file;
        return file === undefined ? searchIndex.searchSession(sessionId, query) : findInModel(await core.transcripts.readSession(file), query);
      },
    },
    log,
    extraFolders: (sessionId) => sessionLaunch(launches, newSessions, sessionId).additionalDirectories,
    warm: keepWarm,
    side: sideChat,
    sending: (sessionId) => {
      const queued = new Set(queueStore.list(sessionId).map((item) => item.uuid));
      return engines.get(sessionId)?.sending().filter((prompt) => !queued.has(prompt.id)) ?? [];
    },
  }), madeNames),
});
link = await connectControl(
  config.pipeName,
  token,
  () => {
    log('host-gone');
    process.exit(0);
  },
  (message) => {
    if (message.__host === 'ui-build') {
      uiBuild = message.build;
      devices.remote.refresh();
    }
    if (message.__host === 'part-crashed') harnessEvents.emit({ kind: 'crashed', part: message.part, detail: message.detail });
    if (message.__host !== 'shutdown-wait') return;
    log('shutdown-wait', { kind: message.kind, quiet: message.quiet });
    shutdown.start(message.kind, message.quiet);
  },
);
incognito.keepAt((message) => link?.send(message));
engines.subscribe((sessionId, engine) => {
  if (engine === null || engine.state === 'stopped') incognito.over(sessionId);
});
incognito.connect({
  tabs,
  stop: (sessionId) => engines.stop(sessionId),
  ended: (names) => {
    for (const name of names) {
      shells.stop(name);
      terminals.endOwner(name);
    }
  },
  left: (folder) => {
    const active = tabs.state().tabs.find((tab) => tab.id === tabs.state().active);
    if (active !== undefined) server.notice(draftOwner(active), `One folder of an incognito Session is still there, because another program uses it: ${folder}. The Harness removes it at its next start.`);
  },
});
const attached = new Set<string>();
for (const running of (await listEngines(config.pipeName, token)).filter((engine) => !engine.session.startsWith(usageRunPrefix))) {
  const hidden = incognito.isSession(running.session);
  if (running.incognito === true && !hidden) {
    log('incognito-engine-loose', { pid: running.pid });
    hostSpawner(config.pipeName, token)({ command: '', args: [], env: {}, signal: new AbortController().signal }, running.session, true).kill('SIGTERM');
    continue;
  }
  log('engine-reattach', { session: hidden ? 'incognito' : running.session, pid: running.pid });
  attached.add(running.session);
  owned.add(running.pid);
  enginePids.set(running.session, running.pid);
  engines.attach(running.session, running.cwd, !records.open().some((turn) => turn.sessionId === running.session), startedCompact(running.command));
  if (!hidden && !running.command.some((part) => path.resolve(part).toLowerCase() === path.resolve(enginePath).toLowerCase())) engines.retire(running.session);
}
for (const { sessionId } of incognito.list()) if (!attached.has(sessionId)) engines.resume(sessionId, sessionLaunch(launches, newSessions, sessionId), []);
remoteControl.forget(attached);
for (const sessionId of attached) {
  const session = engines.get(sessionId);
  if (session !== undefined) remoteControl.reattach(sessionId, session);
  compactWindows.settle(sessionId);
}
const originOf = sideStore.db.prepare('SELECT origin FROM session_origins WHERE session_id = ?');
limitWaits = openLimitWaits({
  hits: usageRecord,
  readings: limits,
  sessions: engines,
  states,
  flush: (sessionId) => queues.flush(sessionId),
  onReset: (sessionId) => callEach(hitListeners, [{ type: 'limit-reset', sessionId }]),
  ours: (sessionId) => incognito.isSession(sessionId) || originOf.get(sessionId)?.origin === 'harness' && !deletes.deleted(sessionId),
  resolve: () => modelList.get().resolve,
  resume: (sessionId) => server.resume(sessionId, continueText),
});
server.continueCuts(attached);
void sessionList.ready.then(() => tabs.dropGone());
setInterval(() => keepGoing.tick(), tickMs).unref();
setInterval(() => budgets.check(), budgetTickMs).unref();
setInterval(() => adminMode.tick(), adminTickMs).unref();
setInterval(() => void agentReach.tick(), reachTickMs).unref();
setInterval(() => void keepWarm.tick(), tickMs).unref();
await shells.reattach();
setInterval(() => {
  endLooseRuns(tabs.pages(), terminals);
  void terminals.sweep(new Set([...tabs.held(), ...tabs.all().map((tab) => `tab:${tab.id}`), ...shownRuns(tabs.all())]));
  for (const sessionId of engines.sweep(Date.now(), new Set([...tabs.held(), ...remoteControl.ids(), ...incognito.list().map((session) => session.sessionId)]))) engines.resume(sessionId, sessionLaunch(launches, newSessions, sessionId), allowedToolsOf(grants.of(sessionId)));
}, 60_000).unref();
link.ready(server.port);
void sessionList.ready.then(() => commandAsk.run());
log('ready', { port: server.port, engine: path.basename(enginePath), node: process.version, exe: process.execPath, main: process.argv[1], build: build.number });
keepRunning(log);

function keep(): void {
  try {
    applyKeepRules(config.dataDir);
  } catch (error) {
    log('keep-rules-failed', { error: String(error) });
  }
}
keep();
setInterval(keep, 24 * 60 * 60 * 1000).unref();
