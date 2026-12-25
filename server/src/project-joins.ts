import type { DatabaseSync } from 'node:sqlite';
import { noNetworks, withPlaces, type Networks } from '@harness/protocol/network-paths';
import type { ListedSession } from '@harness/protocol/sessions';
import { folderKey, joinProjects, peerProjectKey, projectsOf, type PeerProject, type ProjectHome, type ProjectJoin } from '@harness/protocol/project-join';
import { callEach } from './listeners.ts';

export type ProjectJoins = {
  all(): ProjectJoin[];
  set(device: string, project: string, to: 'rule' | 'alone' | { path: string }): void;
  forget(gone: (device: string) => boolean): void;
  subscribe(listener: (joins: ProjectJoin[]) => void): () => void;
};

type Row = { device_id: string; project: string; joined: string | null };

export function openProjectJoins(db: DatabaseSync, now: () => number = Date.now): ProjectJoins {
  const listeners = new Set<(joins: ProjectJoin[]) => void>();
  const list = db.prepare('SELECT device_id, project, joined FROM project_joins ORDER BY device_id, project');
  const upsert = db.prepare('INSERT INTO project_joins (device_id, project, joined, set_at) VALUES (?, ?, ?, ?) ON CONFLICT (device_id, project) DO UPDATE SET joined = excluded.joined, set_at = excluded.set_at');
  const remove = db.prepare('DELETE FROM project_joins WHERE device_id = ? AND project = ?');
  const removeDevice = db.prepare('DELETE FROM project_joins WHERE device_id = ?');
  const all = (): ProjectJoin[] => (list.all() as Row[]).map((row) => ({ device: row.device_id, project: row.project, joined: row.joined }));
  return {
    all,
    set(device, project, to) {
      if (to === 'rule') remove.run(device, folderKey(project));
      else upsert.run(device, folderKey(project), to === 'alone' ? null : to.path, now());
      callEach(listeners, [all()]);
    },
    forget(gone) {
      const devices = [...new Set(all().map((join) => join.device))].filter(gone);
      if (devices.length === 0) return;
      for (const device of devices) removeDevice.run(device);
      callEach(listeners, [all()]);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

const homesMs = 1_000;

export type ProjectHomes = { of(device: string, project: string): ProjectHome | null; on(device: string, own: readonly string[]): string[] };

export function createProjectHomes(options: { sessions: () => readonly ListedSession[]; peers: () => readonly PeerProject[]; joins: () => readonly ProjectJoin[]; networks?: () => Networks }): ProjectHomes {
  let kept: { at: number; peers: readonly PeerProject[]; homes: ReadonlyMap<string, ProjectHome> } | null = null;
  const read = () => {
    if (kept !== null && Date.now() - kept.at < homesMs) return kept;
    const peers = options.peers();
    kept = { at: Date.now(), peers, homes: joinProjects(withPlaces(projectsOf(options.sessions()), options.networks?.() ?? noNetworks), peers, options.joins(), kept?.homes) };
    return kept;
  };
  return {
    of: (device, project) => read().homes.get(peerProjectKey(device, project)) ?? null,
    on(device, own) {
      const { peers, homes: known } = read();
      const wanted = new Set(own);
      const there = peers.filter((project) => project.device === device);
      const paths = new Set(there.map((project) => folderKey(project.path)));
      return [...there.filter((project) => wanted.has(known.get(peerProjectKey(device, project.path))?.path ?? '')).map((project) => project.path), ...own.filter((path) => !paths.has(folderKey(path)))];
    },
  };
}
