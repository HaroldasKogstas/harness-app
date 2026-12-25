import { defineServer } from '@harness/extension-api';
import { createDiskUse, startDelayMs, tables } from './disk.ts';
import { Filters, shared } from './shared.ts';

const page = 'storage.main';
const hourMs = 60 * 60 * 1000;

export default defineServer(
  shared,
  (api) => {
  const { sessions, marks, deletes, pageStates, states, sessionFiles, worktrees, harnessData, folderSizes } = api.core;
  const disk = createDiskUse({
    store: api.store,
    projects: () => [...new Map(sessions.list().flatMap((session) => (session.project === null ? [] : [[session.project.path.toLowerCase(), { path: session.project.path, name: session.project.name }] as const]))).values()],
    sessions: () => sessions.list().map((session) => ({ sessionId: session.sessionId, project: session.project?.path ?? null })),
    sessionSize: async (sessionId) => (await sessionFiles.list(sessionId)).size,
    folders: (project) => worktrees.folders(project),
    made: async () => (await worktrees.made()).map((row) => row.path),
    changed: () => api.changed('disk'),
    walk: (walk) => folderSizes.walk(walk),
    watch: (watch) => folderSizes.watch(watch),
  });
  sessions.subscribe((event) => {
    if (event.type !== 'session-removed') return disk.sessionChanged(event.session.sessionId);
    disk.sessionRemoved(event.sessionId);
    for (const fork of sessions.list()) if (fork.link?.kind === 'fork' && fork.link.source === event.sessionId) disk.sessionChanged(fork.sessionId);
  });
  states.subscribe((event) => {
    const project = sessions.get(event.sessionId)?.project?.path;
    if (project === undefined) return;
    if (event.type === 'turn-finished') void disk.turnEnded(project);
    else disk.running(project, event.sessionId, event.state.state !== 'idle' || event.state.busy);
  });
  setInterval(() => void disk.tick(), hourMs).unref();
  setTimeout(() => void disk.tick(), startDelayMs + 1000).unref();
  return {
    data: {
      disk: () => disk.view(),
      last: async () => {
        const parsed = Filters.safeParse(await pageStates.get(page));
        return parsed.success ? parsed.data : null;
      },
    },
    actions: {
      list: async () => {
        const listed = sessions.list();
        const plan = await deletes.plan(
          listed.map((session) => session.sessionId),
          { storage: true },
        );
        const planned = new Map(plan.sessions.map((item) => [item.sessionId, item]));
        const view = marks.all();
        return listed.map((session) => {
          const mark = view.sessions[session.sessionId];
          const projectMark = session.project === null ? undefined : view.projects[session.project.path];
          return {
            sessionId: session.sessionId,
            name: session.name,
            project: session.project,
            origin: session.origin,
            lastActivity: session.lastActivity,
            created: session.created,
            size: planned.get(session.sessionId)?.size ?? 0,
            archived: mark?.archived === true,
            unimportant: mark?.unimportant === true || projectMark?.unimportant === true,
            leftOut: planned.get(session.sessionId)?.refused ?? null,
          };
        });
      },
      plan: ({ sessionIds }) => deletes.plan(sessionIds, { storage: true }),
      run: ({ sessionIds }) => deletes.run(sessionIds, { storage: true }),
      remember: async (filters) => {
        await pageStates.set(page, filters);
        api.changed('last');
        return {};
      },
      refresh: async () => {
        void disk.refresh();
        return {};
      },
      harnessData: () => harnessData.sizes(),
    },
  };
  },
  { tables },
);
