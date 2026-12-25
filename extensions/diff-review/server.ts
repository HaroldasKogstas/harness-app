import { countsOf, defineServer } from '@harness/extension-api';
import { shared } from './shared.ts';

const keptWatches = 4;
const quietMs = 300;

export const tables = ['CREATE TABLE ext_diff_review_comments (session_id TEXT NOT NULL, id TEXT NOT NULL, position INTEGER NOT NULL, record TEXT NOT NULL, PRIMARY KEY (session_id, id))'];

export default defineServer(
  shared,
  (api) => {
    const { changes, git, sessions, transcripts } = api.core;
    const watches = new Map<string, { folder: string; stop(): void }>();
    const timers = new Map<string, ReturnType<typeof setTimeout>>();

    function watch(sessionId: string, folder: string): void {
      const known = watches.get(sessionId);
      watches.delete(sessionId);
      if (known?.folder === folder) watches.set(sessionId, known);
      else {
        known?.stop();
        watches.set(sessionId, { folder, stop: git.watch(folder, () => api.changed('git', sessionId)) });
      }
      for (const [oldest, old] of watches) {
        if (watches.size <= keptWatches) break;
        old.stop();
        watches.delete(oldest);
      }
    }

    const folders = new Map<string, string | null>();
    sessions.subscribe((event) => {
      if (event.type === 'session-removed') {
        folders.delete(event.sessionId);
        api.changed('git', event.sessionId);
        return;
      }
      const { sessionId, folder = null } = event.session;
      if (folders.has(sessionId) && folders.get(sessionId) === folder) return;
      folders.set(sessionId, folder);
      api.changed('git', sessionId);
    });

    transcripts.subscribe((event) => {
      if (event.type !== 'lines') return;
      const sessionId = event.file.sessionId;
      if (timers.has(sessionId)) return;
      timers.set(
        sessionId,
        setTimeout(() => {
          timers.delete(sessionId);
          api.changed('diffs', sessionId);
          api.changed('counts', sessionId);
        }, quietMs),
      );
    });

    return {
      data: {
        diffs: async (sessionId) => {
          const found = await changes.of(sessionId);
          const session = sessions.get(sessionId);
          return found === null ? null : { folder: session?.folder ?? null, ...(session?.incognito === true ? { incognito: true as const } : {}), ...found };
        },
        counts: async (sessionId) => {
          const found = await changes.of(sessionId);
          if (found === null) return null;
          return {
            session: { ...countsOf(found.session), names: found.session.map((file) => file.path) },
            turns: Object.fromEntries(found.turns.map((turn) => [turn.id, countsOf(turn.files)])),
          };
        },
        comments: async (sessionId) => (await api.store.all<{ record: string }>('SELECT record FROM ext_diff_review_comments WHERE session_id = ? ORDER BY position', [sessionId])).map((row) => JSON.parse(row.record)),
        git: async (sessionId) => {
          const folder = sessions.get(sessionId)?.folder ?? null;
          folders.set(sessionId, folder);
          if (folder === null) return null;
          watch(sessionId, folder);
          const uncommitted = await git.diff(folder, 'uncommitted');
          return uncommitted === null ? null : { uncommitted, branch: await git.diff(folder, 'branch') };
        },
      },
      actions: {
        saveComment: async ({ sessionId, comment }) => {
          await api.store.run(
            'INSERT INTO ext_diff_review_comments (session_id, id, position, record) VALUES (?, ?, ?, ?) ON CONFLICT (session_id, id) DO UPDATE SET record = excluded.record',
            [sessionId, comment.id, Date.now(), JSON.stringify(comment)],
          );
          api.changed('comments', sessionId);
          return null;
        },
        openInRider: async ({ sessionId, diff, file }) => ({ error: await changes.openInRider(sessionId, diff, file) }),
        rewindPreview: ({ sessionId, prompt }) => changes.rewind(sessionId, prompt),
        removeComments: async ({ sessionId, ids }) => {
          for (const id of ids) await api.store.run('DELETE FROM ext_diff_review_comments WHERE session_id = ? AND id = ?', [sessionId, id]);
          api.changed('comments', sessionId);
          return null;
        },
      },
    };
  },
  { tables, sessionTables: [{ table: 'ext_diff_review_comments', column: 'session_id' }] },
);
