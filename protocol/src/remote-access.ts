import type { ClientMessage, ServerMessage } from './index.ts';
import { shareClasses, type RemoteWindowView, type ShareClass, type ShareSet } from './devices.ts';
import type { PageKey } from './settings.ts';

export type Access = ShareClass | 'window' | 'never';

export const remoteAccess: Record<ClientMessage['type'], Access> = {
  'send-prompt': 'control',
  'save-draft': 'prompts',
  'draft-load': 'prompts',
  'draft-add': 'prompts',
  stop: 'control',
  'shell-stop': 'control',
  continue: 'control',
  'open-anyway': 'control',
  'shutdown-now': 'never',
  'shutdown-cancel': 'never',
  'send-now': 'control',
  'session-send': 'control',
  'session-resend': 'control',
  'account-read': 'settings',
  'queue-remove': 'control',
  'queue-edit': 'control',
  'queue-move': 'control',
  'queue-send-now': 'control',
  'queue-take': 'control',
  answer: 'control',
  'tab-new': 'window',
  'engine-stop': 'control',
  'incognito-end': 'control',
  fork: 'control',
  'ask-answer': 'control',
  'project-settings-load': 'sessions',
  'project-settings-save': 'terminal',
  'start-command-run': 'terminal',
  'folder-facts': 'control',
  'launch-change': 'control',
  'session-facts': 'sessions',
  'prompt-history': 'prompts',
  unsent: 'prompts',
  'prompt-search': 'prompts',
  'stash-load': 'prompts',
  mentions: 'files',
  'attach-mention': 'files',
  stash: 'prompts',
  'session-rename': 'control',
  'add-dir': 'control',
  'tab-new-session': 'window',
  'tab-page': 'window',
  'tab-page-state': 'window',
  history: 'window',
  'project-order': 'control',
  'project-view': 'control',
  'project-group': 'control',
  'project-join': 'control',
  'session-words': 'stats',
  'rewind-targets': 'sessions',
  'up-to-edit': 'control',
  'delete-plan': 'control',
  'delete-run': 'control',
  'move-check': 'control',
  'move-run': 'control',
  'import-retry': 'control',
  rewind: 'control',
  'pin-order': 'control',
  'project-action': 'never',
  'tab-close': 'window',
  'tab-close-others': 'window',
  'session-action': 'never',
  'path-action': 'never',
  'path-kind': 'files',
  'path-moves': 'files',
  'command-definition': 'plugins',
  'attach-data': 'files',
  'attach-path': 'never',
  'tab-activate': 'window',
  'tab-move': 'window',
  'tab-place': 'window',
  'tab-resize': 'window',
  'tab-reopen': 'window',
  'tab-reopen-last': 'window',
  'tab-lock': 'window',
  'open-session': 'window',
  'tab-window': 'never',
  'window-new': 'never',
  'window-close': 'never',
  'window-preset': 'never',
  'preset-save': 'never',
  'preset-icon': 'never',
  'preset-rename': 'never',
  'preset-delete': 'never',
  'find-hits': 'sessions',
  'ext-call': 'control',
  'ext-watch': 'control',
  'ext-unwatch': 'window',
  zoom: 'settings',
  'build-apply': 'never',
  'build-update': 'never',
  'build-update-check': 'never',
  'whats-new-seen': 'never',
  'build-roll-back': 'never',
  restart: 'never',
  'search-rebuild': 'search',
  'settings-change': 'settings',
  ping: 'window',
  'window-shown': 'window',
  'window-view': 'window',
  'session-seen': 'sessions',
  'keep-going': 'control',
  'admin-mode': 'terminal',
  'admin-log': 'never',
  'keep-warm': 'control',
  'remote-control': 'control',
  'compact-window': 'control',
  'side-load': 'sessions',
  'side-ask': 'control',
  'side-stop': 'control',
  'side-clear': 'control',
  'side-pick': 'control',
  'keep-warm-list': 'sessions',
  'set-mark': 'control',
  'chat-open': 'sessions',
  'chat-close': 'window',
  'chat-load': 'sessions',
  'chat-jump': 'sessions',
  'chat-scroll': 'sessions',
  'chat-view': 'sessions',
  'chat-ask-close': 'sessions',
  'tool-output': 'sessions',
  'tool-detail': 'sessions',
  'terminal-new': 'terminal',
  rail: 'settings',
  'rail-convert': 'settings',
  pane: 'window',
  'fallback-move': 'control',
  'fallback-back': 'control',
  'dialog-run': 'terminal',
  'terminal-wake': 'terminal',
  'terminal-input': 'terminal',
  'terminal-ack': 'terminal',
  'terminal-resize': 'terminal',
  'terminal-close': 'terminal',
  'terminal-title': 'terminal',
  'terminal-pane': 'terminal',
  'terminal-layout': 'terminal',
  'terminal-run': 'terminal',
  'terminal-tab': 'terminal',
  'terminal-open': 'terminal',
  'terminal-busy': 'terminal',
  'terminal-end': 'terminal',
  'recent-commands': 'terminal',
  'recent-command-remove': 'terminal',
  'devices-enable': 'never',
  'devices-refresh': 'devices',
  'device-pair-offer': 'never',
  'device-pair-cancel': 'never',
  'device-pair-join': 'never',
  'device-approve': 'devices',
  'device-remove': 'devices',
  'device-update': 'devices',
  'devices-shares': 'never',
  'device-ticket': 'window',
  'peer-send': 'sessions',
  'agent-call': 'agents',
  'open-remote': 'window',
  'phone-files': 'never',
  'phone-transfer-end': 'never',
  'device-settings-read': 'never',
  'device-settings-apply': 'never',
  'device-settings-undo': 'never',
};

export const agentToolAccess: Record<string, Access> = {
  find_sessions: 'search',
  read_session: 'search',
  turn_state: 'search',
  list_devices: 'never',
  new_session: 'control',
  send_prompt: 'control',
  keep_warm: 'control',
  keep_going: 'control',
  move_session: 'control',
  budget: 'control',
  run_as_admin: 'terminal',
  admin_result: 'terminal',
  admin_stop: 'terminal',
  screen_prompts: 'never',
  press_prompt: 'never',
};

export type ExtensionAccess = { watch: Access; call: Access; actions?: Record<string, Access>; data?: Record<string, Access> };

const unknownExtension: ExtensionAccess = { watch: 'control', call: 'control' };

export const extensionAccess: Record<string, ExtensionAccess> = {
  'admin-rights': { watch: 'sessions', call: 'never' },
  agents: { watch: 'sessions', call: 'control' },
  'diff-review': { watch: 'sessions', call: 'control', data: { git: 'git' }, actions: { openInRider: 'never', rewindPreview: 'sessions' } },
  'export-import': { watch: 'sessions', call: 'never', actions: { content: 'sessions' } },
  'flame-chart': { watch: 'sessions', call: 'control' },
  'fork-tree': { watch: 'sessions', call: 'control', actions: { remember: 'window' } },
  git: { watch: 'git', call: 'git', actions: { mergeToolRun: 'never', toolRun: 'never', commandRun: 'terminal', commandSave: 'terminal', commandRemove: 'terminal', commandMove: 'terminal', commandAllow: 'terminal', messageFromClaude: 'control', explainWithClaude: 'control', reviewPrompt: 'control' } },
  inbox: { watch: 'sessions', call: 'control', data: { alerts: 'never', viewing: 'never' }, actions: { openFolder: 'never', list: 'sessions', soundFiles: 'settings', soundChoices: 'settings' } },
  'lot-map': { watch: 'sessions', call: 'control' },
  prompts: { watch: 'prompts', call: 'prompts' },
  'pulse-line': { watch: 'stats', call: 'stats' },
  search: { watch: 'search', call: 'search', actions: { device: 'never', agentFind: 'control', agentStop: 'control' } },
  'session-rail': { watch: 'sessions', call: 'control', data: { mcp: 'plugins' }, actions: { output: 'sessions', reconnect: 'plugins' } },
  stats: { watch: 'stats', call: 'stats' },
  'status-line': { watch: 'stats', call: 'settings', data: { git: 'git' } },
  storage: { watch: 'files', call: 'files', actions: { run: 'control' } },
  'system-monitor': { watch: 'stats', call: 'stats' },
  'tool-cards': { watch: 'sessions', call: 'control' },
  whip: { watch: 'control', call: 'control' },
};

export const settingAccess: Partial<Record<PageKey, Access>> = {
  devices: 'never',
  deviceLooks: 'devices',
  riderPath: 'never',
  defaultPermissionMode: 'never',
  keepGoingPrompt: 'control',
  promptTemplates: 'control',
  harnessCommands: 'control',
  fileLinkPrompt: 'never',
  defaultShell: 'terminal',
  extensions: 'plugins',
};

export const fieldAccess: Record<string, Record<string, Record<string, Access>>> = {
  git: { setRepoSettings: { globalName: 'control', globalEmail: 'control' } },
};

const view = 'settings';

export const extensionSettingAccess: Record<string, Record<string, Access>> = {
  agents: { flowPart: view },
  git: {
    maxCommits: view,
    commitOrder: view,
    layout: view,
    compactBranchLabels: view,
    fileListMode: view,
    localChangesListMode: view,
    branchSort: view,
    remoteBranchSort: view,
    tagSort: view,
    showWorktrees: view,
    diffLayout: view,
    diffContext: view,
    diffEntireFile: view,
    diffIgnoreWhitespace: view,
    diffShowWhitespace: view,
    diffWordWrap: view,
    diffChangeMarks: view,
    diffFontSize: view,
    diffTabWidth: view,
    syntaxColors: view,
    imageDiffHighlightPixels: view,
    statusRefreshSeconds: view,
    activityDetail: view,
    commitSubjectSoft: view,
    commitSubjectHard: view,
    commitPageGuide: view,
    commitSpellCheck: view,
    stashStageNewFiles: view,
    applyStashDelete: view,
    autoFetch: 'control',
    fetchAllRemotes: view,
    fetchAllTags: view,
    pullRebase: view,
    pullStashAndReapply: view,
    pushAllTags: view,
    pushOnCommit: 'control',
    createTagPush: view,
    createBranchCheckout: view,
    checkoutStashAndReapply: view,
    checkoutAndSyncStashAndReapply: view,
    updateSubmodulesOnCheckout: view,
    mergeType: view,
    rebaseAutostash: view,
    rebaseUpdateRefs: view,
    branchSpaceCharacter: view,
    verboseGitOutput: view,
    rebaseBackup: view,
    interactiveRebaseUpdateRefs: view,
    mergerLayout: view,
    externalDiffTools: 'never',
    externalMergeTools: 'never',
    gitFlow: view,
    repoSourceFolders: 'never',
    repoScanDepth: view,
    avatarsFromWeb: 'control',
  },
  inbox: { soundFolder: 'never', volume: view, sounds: view, notifications: view, soundPicks: view, agentSessions: view },
  'pulse-line': { lines: view, overlap: view, legend: view, sessionColor: view, allColor: view, sessionScale: view, allScale: view, pcs: view, allPcs: view },
  stats: { monthlyPlanFee: view, modelColors: view, pcs: view },
  'status-line': { usageOff: view, memoryPcs: view },
  'system-monitor': { bottom: view, rail: view, folded: view, cpuColor: view, memoryColor: view, gpuColor: view, networkColor: view, diskColor: view },
  whip: { messages: 'control' },
};

export const extensionSettingPicks: Record<string, readonly string[]> = { inbox: ['soundPicks'] };

const pickName = /^[a-z0-9][a-z0-9-]{0,60}$/;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

const partOf = (value: unknown, key: string): unknown => (isRecord(value) && Object.hasOwn(value, key) ? value[key] : undefined);

const changedKeys = (before: unknown, after: unknown): string[] =>
  [...new Set([...(isRecord(before) ? Object.keys(before) : []), ...(isRecord(after) ? Object.keys(after) : [])])].filter((key) => JSON.stringify(partOf(before, key)) !== JSON.stringify(partOf(after, key)));

const onlyNames = (before: unknown, after: unknown): boolean => {
  if (after !== undefined && !isRecord(after)) return false;
  return changedKeys(before, after).every((key) => {
    const pick = partOf(after, key);
    return pick === undefined || (typeof pick === 'string' && pickName.test(pick));
  });
};

export function extensionSettingsAccess(current: unknown, next: unknown): Access {
  let access: Access = view;
  for (const name of changedKeys(current, next)) {
    const rows = Object.hasOwn(extensionSettingAccess, name) ? extensionSettingAccess[name] : undefined;
    const picks = Object.hasOwn(extensionSettingPicks, name) ? (extensionSettingPicks[name] ?? []) : [];
    const before = partOf(current, name);
    const after = partOf(next, name);
    for (const key of changedKeys(before, after)) {
      const row = rows !== undefined && Object.hasOwn(rows, key) ? (rows[key] ?? 'never') : 'never';
      if (row === 'never' || (picks.includes(key) && !onlyNames(partOf(before, key), partOf(after, key)))) return 'never';
      if (row !== view) access = access === view || access === row ? row : 'control';
    }
  }
  return access;
}

const signInDialogs: ReadonlySet<string> = new Set(['login', 'logout', 'mcp-login']);

function extensionOf(name: string): ExtensionAccess {
  return Object.hasOwn(extensionAccess, name) ? (extensionAccess[name] ?? unknownExtension) : unknownExtension;
}

export function accessOf(message: ClientMessage, extensionSettings?: unknown): Access {
  switch (message.type) {
    case 'ext-call': {
      const extension = extensionOf(message.extension);
      const fields = Object.hasOwn(fieldAccess, message.extension) && Object.hasOwn(fieldAccess[message.extension] ?? {}, message.action) ? (fieldAccess[message.extension]?.[message.action] ?? {}) : {};
      const input = typeof message.input === 'object' && message.input !== null ? (message.input as Record<string, unknown>) : {};
      const field = Object.keys(fields).find((name) => Object.hasOwn(input, name) && input[name] !== undefined);
      if (field !== undefined) return fields[field] ?? 'never';
      return extension.actions !== undefined && Object.hasOwn(extension.actions, message.action) ? (extension.actions[message.action] ?? 'never') : extension.call;
    }
    case 'ext-watch': {
      const extension = extensionOf(message.extension);
      return extension.data !== undefined && Object.hasOwn(extension.data, message.data) ? (extension.data[message.data] ?? 'never') : extension.watch;
    }
    case 'settings-change':
      if (message.key === 'extensionSettings') return extensionSettingsAccess(extensionSettings, message.value);
      return Object.hasOwn(settingAccess, message.key) ? (settingAccess[message.key] ?? 'never') : remoteAccess['settings-change'];
    case 'admin-mode':
      if (message.sessionId === null && message.tab === undefined) return 'never';
      return message.on ? remoteAccess['admin-mode'] : 'control';
    case 'device-update':
      return message.shares !== undefined || message.deviceId === 'self' ? 'never' : remoteAccess['device-update'];
    case 'dialog-run':
      return signInDialogs.has(message.kind) ? 'never' : remoteAccess['dialog-run'];
    default:
      return remoteAccess[message.type];
  }
}

export const givesAdmin = (message: ClientMessage): boolean => (message.type === 'admin-mode' && message.on) || (message.type === 'send-prompt' && message.admin === true);

export const fromPc = (view: Pick<RemoteWindowView, 'via' | 'phone'>): boolean => view.via === null && view.phone !== true;

export const mayGiveAdmin = (view: Pick<RemoteWindowView, 'via' | 'phone' | 'shares'>): boolean => fromPc(view) && allows(remoteAccess['admin-mode'], view.shares);

export function needsOf(message: ClientMessage, extensionSettings?: unknown): Access[] {
  const access = accessOf(message, extensionSettings);
  if (message.type === 'send-prompt' && message.admin === true) return [access, remoteAccess['admin-mode']];
  return message.type === 'agent-call' ? [access, Object.hasOwn(agentToolAccess, message.tool) ? (agentToolAccess[message.tool] ?? 'never') : 'never'] : [access];
}

export const remoteRoutes: Record<string, Access> = {
  '/': 'window',
  '/index.html': 'window',
  '/assets/': 'window',
  '/attachment': 'files',
  '/tool-media': 'files',
  '/tool-file': 'files',
  '/prompt-media': 'files',
  '/chat-file': 'files',
  '/path-preview': 'files',
  '/git-blob': 'git',
  '/git-helper': 'never',
  '/keep-going': 'never',
  '/window-facts': 'never',
  '/shutdown-now': 'never',
  '/shutdown-cancel': 'never',
};

export function routeAccess(pathname: string): Access {
  if (Object.hasOwn(remoteRoutes, pathname)) return remoteRoutes[pathname] ?? 'never';
  const prefix = Object.keys(remoteRoutes).find((route) => route.endsWith('/') && route !== '/' && pathname.startsWith(route));
  return prefix === undefined ? 'never' : (remoteRoutes[prefix] ?? 'never');
}

export const bothShares = (first: ShareSet, second: ShareSet): ShareSet => Object.fromEntries(shareClasses.map((share) => [share, first[share] && second[share]])) as ShareSet;

export function allows(access: Access, shares: ShareSet): boolean {
  return access !== 'never' && shares.sessions && (access === 'window' || shares[access]);
}

export const serverAccess: Record<ServerMessage['type'], Access> = {
  snapshot: 'sessions',
  windows: 'never',
  'window-front': 'never',
  presets: 'never',
  'preset-saved': 'never',
  'keep-going': 'sessions',
  'admin-mode': 'sessions',
  'keep-warm': 'sessions',
  'remote-control': 'control',
  'compact-window': 'sessions',
  'side-chat': 'sessions',
  'keep-warm-list': 'sessions',
  cuts: 'sessions',
  'sessions-ready': 'sessions',
  queue: 'sessions',
  shells: 'terminal',
  commands: 'plugins',
  'command-definition': 'plugins',
  models: 'sessions',
  'prompt-history': 'prompts',
  mentions: 'files',
  'prompt-search': 'prompts',
  stash: 'prompts',
  'session-facts': 'sessions',
  'session-launch': 'sessions',
  engine: 'sessions',
  tabs: 'window',
  'open-at': 'window',
  ask: 'sessions',
  elsewhere: 'sessions',
  shutdown: 'sessions',
  'folder-facts': 'control',
  'project-settings': 'sessions',
  'start-command-result': 'terminal',
  'project-views': 'sessions',
  'project-groups': 'sessions',
  'project-joins': 'sessions',
  'project-repos': 'sessions',
  marks: 'sessions',
  'session-words': 'stats',
  'rewind-targets': 'sessions',
  notice: 'sessions',
  'delete-plan': 'control',
  'delete-result': 'control',
  'rewind-result': 'control',
  'fork-result': 'control',
  'session-action-result': 'sessions',
  'explorer-show': 'never',
  'path-kind': 'files',
  'path-moves': 'files',
  networks: 'files',
  attached: 'files',
  'session-rename-result': 'control',
  'settings-notice': 'settings',
  settings: 'settings',
  builds: 'never',
  terminals: 'terminal',
  'engine-facts': 'settings',
  account: 'settings',
  'terminal-show': 'terminal',
  'sign-in-end': 'never',
  fallbacks: 'sessions',
  rail: 'window',
  pane: 'sessions',
  pong: 'window',
  got: 'window',
  'terminal-output': 'terminal',
  'terminal-busy': 'terminal',
  'recent-commands': 'terminal',
  zoom: 'window',
  'status-line': 'window',
  draft: 'prompts',
  'tab-activated': 'window',
  'spell-check': 'window',
  hits: 'sessions',
  'ext-data': 'sessions',
  'ext-result': 'sessions',
  chat: 'sessions',
  'tool-output': 'sessions',
  'tool-detail': 'sessions',
  registry: 'sessions',
  states: 'sessions',
  limit: 'stats',
  'limit-hit': 'stats',
  'limit-reset': 'stats',
  'session-state': 'sessions',
  'turn-finished': 'sessions',
  'session-added': 'sessions',
  'session-changed': 'sessions',
  'session-removed': 'sessions',
  devices: 'sessions',
  'peer-sessions': 'sessions',
  'peer-states': 'sessions',
  'peer-message': 'sessions',
  'peer-channel': 'sessions',
  'agent-call-result': 'agents',
  'device-result': 'devices',
  'device-ticket-result': 'window',
  'remote-refused': 'window',
  'phone-files': 'never',
  'phone-transfers': 'never',
  'device-settings': 'never',
  'device-settings-done': 'never',
};

export const sendsTo = (message: Pick<ServerMessage, 'type'>, shares: ShareSet): boolean => allows(Object.hasOwn(serverAccess, message.type) ? (serverAccess[message.type] ?? 'never') : 'never', shares);
