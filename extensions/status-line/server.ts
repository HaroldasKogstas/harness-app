import os from 'node:os';
import { defineServer, turnRuns } from '@harness/extension-api';
import { shared } from './shared.ts';

const keptWatches = 4;
const keptTotals = 8;

export default defineServer(shared, (api) => {
  const { sessions, git, usage, limits, states, context } = api.core;
  const watches = new Map<string, { folder: string; stop(): void }>();
  const shownTotals = new Set<string>();
  const find = (sessionId: string) => sessions.list().find((session) => session.sessionId === sessionId);

  function watch(sessionId: string, folder: string): void {
    const known = watches.get(sessionId);
    if (known?.folder !== folder) {
      known?.stop();
      watches.set(sessionId, { folder, stop: git.watch(folder, () => api.changed('git', sessionId)) });
    }
    const entry = watches.get(sessionId);
    watches.delete(sessionId);
    if (entry !== undefined) watches.set(sessionId, entry);
    for (const [oldest, old] of watches) {
      if (watches.size <= keptWatches) break;
      old.stop();
      watches.delete(oldest);
    }
  }

  const folders = new Map<string, string | null>();
  sessions.subscribe((event) => {
    const sessionId = event.type === 'session-removed' ? event.sessionId : event.session.sessionId;
    const folder = event.type === 'session-removed' ? undefined : event.session.folder;
    api.changed('session', sessionId);
    if (folder !== undefined && folders.get(sessionId) === folder) return;
    if (folder === undefined) folders.delete(sessionId);
    else folders.set(sessionId, folder);
    api.changed('git', sessionId);
  });
  usage.subscribe(() => {
    for (const sessionId of shownTotals) api.changed('totals', sessionId);
  });
  states.subscribe((event) => {
    if (shownTotals.has(event.sessionId)) api.changed('totals', event.sessionId);
  });
  limits.subscribe(() => api.changed('limits'));
  limits.subscribeRun(() => api.changed('usageRun'));
  context.subscribe((sessionId) => api.changed('context', sessionId));
  setInterval(() => api.changed('memory'), 10_000).unref();

  return {
    data: {
      session: (sessionId) => {
        const session = find(sessionId);
        return session === undefined ? null : { name: session.name, folder: session.folder };
      },
      git: async (sessionId) => {
        const folder = find(sessionId)?.folder;
        if (folder !== undefined) folders.set(sessionId, folder);
        if (folder === undefined || folder === null) return null;
        watch(sessionId, folder);
        return git.facts(folder);
      },
      memory: () => ({ used: os.totalmem() - os.freemem(), total: os.totalmem() }),
      totals: async (sessionId) => {
        shownTotals.delete(sessionId);
        shownTotals.add(sessionId);
        for (const oldest of shownTotals) if (shownTotals.size > keptTotals) shownTotals.delete(oldest);
        const { input, output, cached, total, cost, noPrice, workMs, words } = await usage.totals(sessionId);
        return { input, output, cached, total, cost, noPrice, workMs, words, running: turnRuns(states.state(sessionId)), at: Date.now() };
      },
      limits: () => limits.latest(),
      usageRun: async () => ({ failedAt: await limits.failedAt() }),
      context: (sessionId) => context.get(sessionId),
    },
    actions: {},
  };
});
