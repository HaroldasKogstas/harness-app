import type { Away, CoreServices, Marks, Search } from '@harness/extension-api';

export const noSeen: { away: Away; marks: Marks; search: Search; sessionFiles: CoreServices['sessionFiles']; deletes: CoreServices['deletes']; worktrees: CoreServices['worktrees']; harnessData: CoreServices['harnessData']; folderSizes: CoreServices['folderSizes']; imports: CoreServices['imports']; changes: CoreServices['changes']; liveEvents: CoreServices['liveEvents']; output: CoreServices['output']; elsewhere: CoreServices['elsewhere']; claudeFolder: string; repos: CoreServices['repos']; recycleBin: CoreServices['recycleBin']; repoLocks: CoreServices['repoLocks']; programs: CoreServices['programs']; claude: CoreServices['claude']; system: CoreServices['system'] } = {
  away: { get: () => false, subscribe: () => () => {} },
  liveEvents: { subscribe: () => () => {}, past: async () => [] },
  output: { subscribe: () => () => {} },
  elsewhere: { get: () => null },
  claudeFolder: '',
  repos: { read: async () => ({ ok: false, reason: 'no-git', code: null, stderr: '' }), stream: () => ({ done: Promise.resolve({ ok: false, reason: 'no-git', code: null, stderr: '' }), cancel: () => {} }), watch: () => ({ stop: () => {}, now: async () => {}, show: () => {} }), run: async () => Promise.reject(new Error('No git in this test.')), cancel: async () => {}, operations: () => [], subscribeOperations: () => () => {}, prompts: () => [], subscribePrompts: () => () => {}, answer: async () => {}, blobUrl: () => '' },
  recycleBin: { move: async (paths) => ({ moved: [], refused: paths.map((file) => ({ path: file, reason: 'No Recycle Bin in this test.' })) }) },
  repoLocks: { check: async () => null, remove: async () => ({ error: 'No git in this test.' }) },
  programs: { start: async () => ({ error: 'No programs in this test.', code: null }), read: async () => ({ ok: false, reason: 'failed', code: null, stderr: 'No programs in this test.' }) },
  claude: { ask: () => ({ done: Promise.resolve({ error: 'No Claude in this test.' }), cancel: () => {} }) },
  system: { state: () => ({ sample: null, error: 'No system sampler in this test.' }), history: async () => ({ start: 0, step: 1000, values: {}, counts: {} }), subscribe: () => () => {} },
  worktrees: { folders: async () => [], made: async () => [] },
  harnessData: { sizes: async () => [] },
  folderSizes: { walk: async () => [] },
  imports: { inspect: async () => Promise.reject(new Error('No import in this test.')), write: async () => Promise.reject(new Error('No import in this test.')) },
  changes: { of: async () => null, rewind: async () => null, openInRider: async () => null },
  sessionFiles: { list: async () => ({ files: [], size: 0 }), copiedPart: async () => [] },
  deletes: { plan: async () => ({ sessions: [], count: 0, size: 0 }), run: async () => ({ moved: [], kept: [], size: 0 }) },
  search: { list: async (request) => ({ results: [], total: 0, resultProjects: 0, part: request.part, projects: [] }), progress: () => ({ building: false, done: 0, total: 0 }), subscribe: () => () => {}, onChange: () => () => {} },
  marks: { all: () => ({ sessions: {}, projects: {} }), guard: () => ({ on: true }), set: () => {}, seen: () => {}, subscribe: () => () => {} },
};
