import { defineServer } from '@harness/extension-api';
import { entriesOf, filtered, projectsOf, rowOf, sorted, type Entry, type ProjectCount, type View } from './list.ts';
import { shared } from './shared.ts';

export const freshMs = 2000;

const viewsKept = 8;

type Snapshot = { version: number; at: number; stale: boolean; entries: Entry[]; projects: ProjectCount[]; views: Map<string, View> };

export default defineServer(shared, (api) => {
  const { prompts, sessions } = api.core;
  let changes = 0;
  let version = 0;
  let snapshot: Snapshot | null = null;
  let building: Promise<Snapshot> | null = null;
  prompts.subscribe(() => {
    if (snapshot !== null) snapshot.stale = true;
    changes++;
    api.changed('changes');
  });

  function current(fresh: boolean): Promise<Snapshot> {
    if (snapshot !== null && !(fresh && (snapshot.stale || Date.now() - snapshot.at > freshMs))) return Promise.resolve(snapshot);
    building ??= (async () => {
      try {
        const entries = entriesOf(await prompts.list(), (sessionId) => sessions.get(sessionId));
        snapshot = { version: ++version, at: Date.now(), stale: false, entries, projects: projectsOf(entries), views: new Map() };
        return snapshot;
      } finally {
        building = null;
      }
    })();
    return building;
  }

  return {
    data: {
      changes: () => changes,
    },
    actions: {
      list: async ({ filters, sort, from, count, fresh }) => {
        const shot = await current(fresh);
        const key = JSON.stringify([filters, sort]);
        let view = shot.views.get(key);
        if (view === undefined) {
          view = sorted(filtered(shot.entries, filters), sort);
          shot.views.set(key, view);
          for (const old of shot.views.keys()) if (shot.views.size > viewsKept) shot.views.delete(old);
        }
        return { version: shot.version, total: view.rows.length, sent: view.sent, drafts: view.drafts, from, rows: view.rows.slice(from, from + count).map(rowOf), groups: view.groups, projects: shot.projects };
      },
    },
  };
});
