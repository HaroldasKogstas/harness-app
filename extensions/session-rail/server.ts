import fs from 'node:fs';
import os from 'node:os';
import { defineServer } from '@harness/extension-api';
import { outputsOf } from './outputs.ts';
import { shared } from './shared.ts';

const keptWatches = 4;
const keptWaits = 50;

export default defineServer(shared, (api) => {
  const { core } = api;
  const noDetail = new Set<string>();
  const watched = new Map<string, { folder: string; stop(): void }>();
  const watchGit = (sessionId: string, folder: string): void => {
    const known = watched.get(sessionId);
    watched.delete(sessionId);
    if (known?.folder === folder) watched.set(sessionId, known);
    else {
      known?.stop();
      watched.set(sessionId, { folder, stop: core.git.watch(folder, () => api.changed('environment', sessionId)) });
    }
    for (const [oldest, old] of watched) {
      if (watched.size <= keptWatches) break;
      old.stop();
      watched.delete(oldest);
    }
  };

  core.place.subscribe((sessionId) => {
    api.changed('environment', sessionId);
    api.changed('context', sessionId);
  });
  core.context.subscribe((sessionId, pointMoved) => {
    api.changed('context', sessionId);
    api.changed('mcp', sessionId);
    if (pointMoved || noDetail.has(sessionId)) api.changed('contextDetail', sessionId);
  });
  core.mcp.subscribe((sessionId) => api.changed('mcp', sessionId));
  core.tasks.subscribe((sessionId) => api.changed('tasks', sessionId));
  core.states.subscribe((event) => {
    if (event.type === 'turn-finished') api.changed('contextDetail', event.sessionId);
  });
  core.sessions.subscribe((event) => {
    if (event.type === 'session-changed') {
      api.changed('environment', event.session.sessionId);
      api.changed('outputs', event.session.sessionId);
    }
  });

  return {
    data: {
      mcp: (sessionId) => core.mcp.status(sessionId),
      tasks: (sessionId) => core.tasks.list(sessionId),
      async context(sessionId) {
        const view = await core.context.get(sessionId);
        return view === null ? null : { length: view.length, window: view.window, percent: view.percent, usable: view.usable, point: view.point };
      },
      async contextDetail(sessionId) {
        const detail = await core.context.detail(sessionId);
        noDetail.delete(sessionId);
        if (detail === null) noDetail.add(sessionId);
        if (noDetail.size > keptWaits) noDetail.delete(noDetail.values().next().value ?? sessionId);
        return detail;
      },
      async environment(sessionId) {
        const listed = core.sessions.get(sessionId);
        if (listed === undefined) return null;
        const folder = listed.worktree ?? listed.folder ?? listed.project?.path ?? null;
        if (folder !== null) watchGit(sessionId, folder);
        const git = folder === null ? null : await core.git.facts(folder);
        const place = await core.place.of(sessionId);
        return {
          pc: os.hostname(),
          project: listed.project === null ? null : { name: listed.project.name, path: listed.project.path },
          folder,
          extraFolders: place.extraFolders,
          branch: git?.branch ?? null,
          worktree: git?.worktree ?? null,
          engine: place.engine,
        };
      },
      async outputs(sessionId) {
        const listed = core.sessions.get(sessionId);
        if (listed === undefined) return [];
        const model = await core.transcripts.readSession(listed.file);
        const root = listed.project?.path ?? null;
        const git = root === null ? null : await core.git.facts(root);
        return outputsOf(model.lines, { gitRoot: git === null ? null : root, root, exists: (file) => fs.existsSync(file) });
      },
    },
    actions: {
      async reconnect({ sessionId, name }) {
        await core.mcp.reconnect(sessionId, name);
        return {};
      },
      async toggle({ sessionId, name, enabled }) {
        await core.mcp.toggle(sessionId, name, enabled);
        return {};
      },
      async stop({ sessionId, taskId }) {
        await core.tasks.stop(sessionId, taskId);
        return {};
      },
      async output({ sessionId, taskId }) {
        return { text: await core.tasks.output(sessionId, taskId) };
      },
    },
  };
});
