import type { DatabaseSync } from 'node:sqlite';
import type { TranscriptEvent } from '@harness/extension-api';
import type { GuardAnswer, MarkName, MarksView, MarkTarget } from '@harness/protocol/sessions';
import { callEach } from './listeners.ts';

export type Marks = {
  all(): MarksView;
  guard(target: MarkTarget, mark: MarkName): GuardAnswer;
  set(target: MarkTarget, mark: MarkName, on: boolean): void;
  order(sessionIds: readonly string[]): void;
  refresh(): void;
  subscribe(listener: (view: MarksView) => void): () => void;
  close(): void;
};

type SessionRow = { session_id: string; pinned: number; unimportant: number; archived_at: number | null; position: number | null; notify: number | null };
type ProjectRow = { project: string; pinned: number; unimportant: number };

export function openMarks(options: { db: DatabaseSync; transcripts: { subscribe(listener: (event: TranscriptEvent) => void): () => void }; mutedFromStart?: () => readonly string[]; now?: () => number }): Marks {
  const { db } = options;
  const now = options.now ?? Date.now;
  const listeners = new Set<(view: MarksView) => void>();
  const sessionRow = db.prepare('SELECT session_id, pinned, unimportant, archived_at, position, notify FROM session_marks WHERE session_id = ?');
  const place = db.prepare('INSERT INTO session_marks (session_id, position) VALUES (?, ?) ON CONFLICT (session_id) DO UPDATE SET position = excluded.position');
  const writeNotify = db.prepare('INSERT INTO session_marks (session_id, notify) VALUES (?, ?) ON CONFLICT (session_id) DO UPDATE SET notify = excluded.notify');
  const projectRow = db.prepare('SELECT project, pinned, unimportant FROM project_marks WHERE project = ?');
  const writeSession = db.prepare(
    'INSERT INTO session_marks (session_id, pinned, unimportant, archived_at) VALUES (?, ?, ?, ?) ON CONFLICT (session_id) DO UPDATE SET pinned = excluded.pinned, unimportant = excluded.unimportant, archived_at = excluded.archived_at',
  );
  const writeProject = db.prepare('INSERT INTO project_marks (project, pinned, unimportant) VALUES (?, ?, ?) ON CONFLICT (project) DO UPDATE SET pinned = excluded.pinned, unimportant = excluded.unimportant');

  function all(): MarksView {
    const silent = new Set(options.mutedFromStart?.() ?? []);
    const sessions = (db.prepare('SELECT session_id, pinned, unimportant, archived_at, position, notify FROM session_marks WHERE pinned = 1 OR unimportant = 1 OR archived_at IS NOT NULL OR notify IS NOT NULL OR (position IS NOT NULL AND session_id LIKE \'peer:%\')').all() as SessionRow[]).map(
      (row) => [row.session_id, { pinned: row.pinned === 1, unimportant: row.unimportant === 1, archived: row.archived_at !== null, ...((row.notify === null ? silent.has(row.session_id) : row.notify === 0) ? { muted: true } : {}), ...((row.pinned === 1 || row.session_id.startsWith('peer:')) && row.position !== null ? { position: row.position } : {}) }] as const,
    );
    const rows = new Set(sessions.map(([sessionId]) => sessionId));
    const fromStart = [...silent].filter((sessionId) => !rows.has(sessionId)).map((sessionId) => [sessionId, { pinned: false, unimportant: false, archived: false, muted: true }] as const);
    const projects = (db.prepare('SELECT project, pinned, unimportant FROM project_marks WHERE pinned = 1 OR unimportant = 1').all() as ProjectRow[]).map(
      (row) => [row.project, { pinned: row.pinned === 1, unimportant: row.unimportant === 1 }] as const,
    );
    return { sessions: Object.fromEntries([...sessions, ...fromStart]), projects: Object.fromEntries(projects) };
  }

  const changed = (): void => callEach(listeners, [all()]);

  const guard = (target: MarkTarget, mark: MarkName): GuardAnswer => ('project' in target && (mark === 'archived' || mark === 'muted') ? { on: false, reason: `Only a Session can be ${mark}` } : { on: true });

  function setSession(sessionId: string, mark: MarkName, on: boolean): void {
    if (mark === 'muted') {
      const fromStart = options.mutedFromStart?.().includes(sessionId) === true;
      return void writeNotify.run(sessionId, on === fromStart ? null : on ? 0 : 1);
    }
    const row = (sessionRow.get(sessionId) as SessionRow | undefined) ?? { session_id: sessionId, pinned: 0, unimportant: 0, archived_at: null, position: null, notify: null };
    if (mark === 'archived') row.archived_at = on ? now() : null;
    else {
      row[mark] = on ? 1 : 0;
      if (on) row[mark === 'pinned' ? 'unimportant' : 'pinned'] = 0;
    }
    writeSession.run(sessionId, row.pinned, row.unimportant, row.archived_at);
    if (row.pinned === 0 && row.position !== null) place.run(sessionId, null);
    if (mark === 'pinned' && on && row.position === null) {
      const last = db.prepare('SELECT MAX(position) AS last FROM session_marks WHERE pinned = 1').get() as { last: number | null };
      place.run(sessionId, (last.last ?? -1) + 1);
    }
  }

  function setProject(project: string, mark: 'pinned' | 'unimportant', on: boolean): void {
    const row = (projectRow.get(project) as ProjectRow | undefined) ?? { project, pinned: 0, unimportant: 0 };
    row[mark] = on ? 1 : 0;
    if (on) row[mark === 'pinned' ? 'unimportant' : 'pinned'] = 0;
    writeProject.run(project, row.pinned, row.unimportant);
  }

  function onLines(event: TranscriptEvent): void {
    if (event.type !== 'lines' || event.file.kind !== 'transcript') return;
    const row = sessionRow.get(event.file.sessionId) as SessionRow | undefined;
    if (row?.archived_at == null) return;
    const archivedAt = row.archived_at;
    if (!event.lines.some((line) => line.kind === 'prompt' && line.isSidechain !== true && Date.parse(line.timestamp ?? '') > archivedAt)) return;
    setSession(row.session_id, 'archived', false);
    changed();
  }

  const unsubscribe = options.transcripts.subscribe(onLines);

  return {
    all,
    guard,
    set(target, mark, on) {
      if (!guard(target, mark).on) return;
      if ('session' in target) setSession(target.session, mark, on);
      else setProject(target.project, mark as 'pinned' | 'unimportant', on);
      changed();
    },
    order(sessionIds) {
      sessionIds.forEach((sessionId, position) => place.run(sessionId, position));
      changed();
    },
    refresh: changed,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    close: unsubscribe,
  };
}
