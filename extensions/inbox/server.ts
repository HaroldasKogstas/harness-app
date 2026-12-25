import { alertText, compareText, countsOf, day, defineServer, incognitoAlert, incognitoName, limitName, noText, resetTime, sortRows, type DiffCounts, type ListSort, type HarnessEvent, type LimitHitView, type LimitView, type LiveEvent, type SessionState, type TurnStart } from '@harness/extension-api';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { alertKinds, audioTypes, blockKinds, keepMs, muteForever, soundKinds, type Alert, type BuiltInSound, type SoundKind, chipKinds, eventSorts, Filters, ListRequest, kindNames, otherKinds, peerNotice, shared, waitKinds, type Kind, type List, type Row } from './shared.ts';

export const tables = [
  'CREATE TABLE ext_inbox_events (id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, session_id TEXT, at INTEGER NOT NULL, text TEXT NOT NULL, open INTEGER NOT NULL DEFAULT 0, outcome TEXT)',
  'CREATE INDEX ext_inbox_events_at ON ext_inbox_events (at)',
  'ALTER TABLE ext_inbox_events ADD COLUMN event_key TEXT',
  'CREATE UNIQUE INDEX ext_inbox_events_key ON ext_inbox_events (event_key)',
  'ALTER TABLE ext_inbox_events ADD COLUMN turn_start TEXT',
  'ALTER TABLE ext_inbox_events ADD COLUMN late INTEGER NOT NULL DEFAULT 0',
  'ALTER TABLE ext_inbox_events ADD COLUMN start_read INTEGER NOT NULL DEFAULT 0',
  'CREATE TABLE ext_inbox_marks (name TEXT PRIMARY KEY, value INTEGER NOT NULL)',
  'ALTER TABLE ext_inbox_events ADD COLUMN target TEXT',
  'ALTER TABLE ext_inbox_events ADD COLUMN sessions TEXT',
  'ALTER TABLE ext_inbox_events ADD COLUMN reminded INTEGER NOT NULL DEFAULT 0',
  'ALTER TABLE ext_inbox_events ADD COLUMN counts TEXT',
];

type Stored = { id: number; kind: Kind; session_id: string | null; sessions: string | null; at: number; text: string; open: number; outcome: string | null; turn_start: TurnStart | null; late: number; start_read: number; event_key: string | null; target: string | null; counts: string | null };

const minute = 60 * 1000;
export const lateMs = 2 * minute;
export const lookMs = minute;
const sameTurnMs = 1000;
const longestTimerMs = 2 ** 31 - 1;
export const bumpMs = 150;
export const aliveMs = 5000;
const page = 'inbox.main';
const columns = 'id, kind, session_id, sessions, at, text, open, outcome, turn_start, late, start_read, event_key, target, counts';
const waits = `(${waitKinds.map((kind) => `'${kind}'`).join(', ')})`;
const alerting = `(${alertKinds.map((kind) => `'${kind}'`).join(', ')})`;
const waitNames = { permission: 'Permission prompt', question: 'Question', plan: 'Plan' } as const;
export const incognitoTexts = { finished: 'An incognito Session finished', error: 'An incognito Session stopped with an error' } as const;

export const unreadOf = (row: Pick<Stored, 'kind' | 'at' | 'start_read'>, state: SessionState | null): boolean =>
  alertKinds.includes(row.kind) && row.start_read === 0 && (state === null || (state.viewing !== true && (state.seenAt == null || row.at > state.seenAt)));

const crashTexts: Record<string, string> = {
  'Session host': 'The Harness crashed and restarted. Your running Sessions stopped.',
  'UI page': 'The window crashed and opened again.',
};

export function harnessRow(event: HarnessEvent): { text: string; key: string; target: string | null } {
  const place = event.place ?? null;
  switch (event.kind) {
    case 'version':
      return { text: `${event.product} ${event.version} is out`, key: `version:${event.product}:${event.version}`, target: event.url };
    case 'rolled-back':
      return { text: `Build ${event.build} failed and rolled back: ${event.detail}`, key: `rolled-back:${event.build}:${event.at}`, target: 'builds' };
    case 'updated':
      return { text: event.ok ? event.detail : `The update failed: ${event.detail}`, key: `updated:${event.at}`, target: 'updates' };
    case 'crashed':
      return { text: crashTexts[event.part] ?? 'The Harness crashed and restarted. Your Sessions kept running.', key: `crashed:${event.part}:${event.at}`, target: place };
    case 'settings':
      return { text: event.detail, key: `settings:${event.at}:${event.detail}`, target: 'settings' };
    case 'disk':
      return { text: event.detail, key: `disk:${event.at}`, target: null };
    case 'keep-going':
      return { text: event.detail, key: `keep-going:${event.sessionId}:${event.at}`, target: null };
    case 'keep-warm':
      return { text: event.detail, key: `keep-warm:${event.sessionId}:${event.at}`, target: null };
    default:
      return { text: event.detail, key: `format-changed:${event.format}:${event.at}`, target: place };
  }
}

export const reminderMs = 10 * 60 * 1000;
const alertsKept = 50;
const audio = new RegExp(`\\.(${audioTypes.join('|')})$`, 'i');

export function soundFilesIn(folder: string): string[] {
  try {
    return fs
      .readdirSync(folder, { withFileTypes: true })
      .filter((entry) => entry.isFile() && audio.test(entry.name))
      .map((entry) => path.join(folder, entry.name))
      .sort();
  } catch {
    return [];
  }
}

const soundName = (id: string): string => (id.charAt(0).toUpperCase() + id.slice(1)).replace(/[-_]+/g, ' ');

export function builtInSoundsIn(folder: string): BuiltInSound[] {
  return soundFilesIn(folder).map((file) => {
    const id = path.parse(file).name;
    return { id, name: soundName(id), file };
  });
}

function isFile(file: string): boolean {
  try {
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
}

export function soundsFor(root: string, kind: SoundKind, pick: string | null, builtIn: readonly BuiltInSound[]): { files: string[]; missing: boolean } {
  const named = pick === null ? null : (builtIn.find((sound) => sound.id === pick)?.file ?? (path.isAbsolute(pick) && audio.test(pick) && isFile(pick) ? pick : null));
  if (named !== null) return { files: [named], missing: false };
  const own = soundFilesIn(path.join(root, kind));
  const top = own.length > 0 ? own : soundFilesIn(root);
  return { files: top.length > 0 ? top : builtIn.map((sound) => sound.file), missing: pick !== null };
}

const windowOf = (resetsAt: number | null): string => (resetsAt === null ? 'none' : String(Math.round(resetsAt / minute) * minute));

const taskText = (tasks: number): string => (tasks === 1 ? '1 task runs' : `${tasks} tasks run`);

type Added = { open?: boolean; key?: string | undefined; start?: TurnStart; read?: boolean; target?: string | null | undefined; sessions?: readonly string[] };

export default defineServer(
  shared,
  (api) => {
    const { store, core } = api;
    let changes = 0;
    const run = randomUUID();
    let seq = 0;
    let heard = 0;
    let muteTimer: NodeJS.Timeout | undefined;
    const muteEndsAt = (until: number): void => {
      clearTimeout(muteTimer);
      if (until >= muteForever) return;
      const wait = until - Date.now() + 1000;
      muteTimer = setTimeout(() => (wait > longestTimerMs ? muteEndsAt(until) : api.changed('muted')), Math.min(wait, longestTimerMs));
      muteTimer.unref?.();
    };
    const alerts: Alert[] = [];
    const ended = new Set<string>();
    const turnCounts = new Map<string, Promise<Map<string, DiffCounts> | null>>();
    const counted = new Set<number>();
    let counting = Promise.resolve();
    let bumpTimer: NodeJS.Timeout | undefined;

    let caughtUp = false;
    let aliveAt = 0;
    const alive = async (): Promise<void> => {
      if (!caughtUp) return;
      aliveAt = Date.now();
      await store.run("INSERT INTO ext_inbox_marks (name, value) VALUES ('alive', ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value", [aliveAt]);
    };

    function bump(): void {
      changes += 1;
      api.changed('changes');
      api.changed('viewing');
      api.changed('unread');
      api.changed('view');
    }

    const failed = (error: unknown): void => console.error('The Inbox step failed:', error);
    const started = lastRun();
    let chain = started.then(() => {}).catch(failed);
    const later = (step: () => Promise<void>): void => {
      chain = chain
        .then(step)
        .catch(failed)
        .then(async () => {
          if (Date.now() - aliveAt >= aliveMs) await alive();
          bump();
        })
        .catch(failed);
    };

    const isIncognito = (sessionId: string): boolean => core.sessions.get(sessionId)?.incognito === true;
    const closeWaits = (sessionId: string, until = Number.MAX_SAFE_INTEGER): Promise<void> => store.run(`UPDATE ext_inbox_events SET open = 0 WHERE session_id = ? AND open = 1 AND at <= ? AND kind IN ${waits}`, [sessionId, until]);
    const closeErrors = (sessionId: string, until = Number.MAX_SAFE_INTEGER): Promise<void> => store.run("UPDATE ext_inbox_events SET open = 0 WHERE session_id = ? AND open = 1 AND at <= ? AND kind = 'error'", [sessionId, until]);
    async function pushAlert(id: number, kind: SoundKind, sessionId: string | null, at: number, text: string, start: TurnStart | undefined, reminder: boolean, open: boolean, target: string | null): Promise<void> {
      const listed = sessionId === null ? undefined : core.sessions.get(sessionId);
      const project = listed?.project ?? null;
      const incognito = listed?.incognito === true;
      const marks = core.marks.all();
      const [prompt] = kind === 'finished' && noText.test(text) ? await store.all<{ text: string }>("SELECT text FROM ext_inbox_events WHERE session_id = ? AND kind = 'prompt' AND at <= ? ORDER BY at DESC, id DESC LIMIT 1", [sessionId, at]) : [];
      alerts.push({
        run,
        seq: ++seq,
        id,
        kind,
        sessionId,
        project: incognito ? null : (project?.name ?? null),
        name: incognito ? incognitoName : (listed?.name ?? (sessionId === null ? 'Limits' : sessionId.slice(0, 8))),
        text: alertText(kind, text, at, prompt?.text, Date.now()),
        at,
        seen: sessionId !== null && core.states.state(sessionId).viewing === true && Date.now() - (core.away.lastInput?.() ?? Date.now()) < lookMs,
        elsewhere: sessionId !== null && core.elsewhere.get(sessionId) !== null,
        unimportant: sessionId !== null && (marks.sessions[sessionId]?.unimportant === true || (project !== null && marks.projects[project.path]?.unimportant === true)),
        mutedSession: sessionId !== null && marks.sessions[sessionId]?.muted === true,
        quiet: kind === 'finished' && (start === 'scheduled' || start === 'monitor'),
        late: at < Date.now() - lateMs,
        reminder,
        away: core.away.get(),
        focused: core.away.focused?.() ?? false,
        open,
        target,
      });
      if (alerts.length > alertsKept) alerts.shift();
      api.log?.('alert', { seq, id, kind, session: incognito ? 'incognito' : sessionId, reminder });
      api.changed('alerts');
      if (!reminder && waitKinds.includes(kind) && sessionId !== null) {
        setTimeout(() => later(() => remind(id, kind, sessionId, text)), reminderMs).unref?.();
      }
    }

    async function remind(id: number, kind: SoundKind, sessionId: string, text: string): Promise<void> {
      const [row] = await store.all<Stored & { reminded: number }>(`SELECT ${columns}, reminded FROM ext_inbox_events WHERE id = ?`, [id]);
      if (row === undefined || row.open !== 1 || row.reminded === 1 || !unreadOf(row, core.states.state(sessionId))) return;
      await store.run('UPDATE ext_inbox_events SET reminded = 1 WHERE id = ?', [id]);
      await pushAlert(id, kind, sessionId, Date.now(), text, undefined, true, true, row.target ?? row.event_key);
    }

    async function add(kind: Kind, sessionId: string | null, at: number, text: string, added: Added): Promise<number | null> {
      const [inserted] = await store.all<{ id: number }>('INSERT INTO ext_inbox_events (kind, session_id, at, text, open, event_key, turn_start, late, start_read, target, sessions) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (event_key) DO NOTHING RETURNING id', [
        kind,
        sessionId,
        at,
        text,
        added.open === true ? 1 : 0,
        added.key ?? null,
        added.start ?? null,
        at < Date.now() - lateMs ? 1 : 0,
        added.read === true ? 1 : 0,
        added.target ?? null,
        added.sessions === undefined ? null : JSON.stringify(added.sessions),
      ]);
      const sound = soundKinds.find((item) => item === kind);
      if (sound !== undefined && added.read !== true && inserted !== undefined) await pushAlert(Number(inserted.id), sound, sessionId, at, text, added.start, false, added.open === true, added.target ?? added.key ?? null);
      return inserted === undefined ? null : Number(inserted.id);
    }

    async function count(id: number, sessionId: string, target: string): Promise<void> {
      const read = turnCounts.get(sessionId) ?? core.changes.of(sessionId).then((found) => (found === null ? null : new Map(found.turns.map((turn) => [turn.id, countsOf(turn.files)]))));
      turnCounts.set(sessionId, read);
      const counts = await read.catch((error: unknown) => {
        turnCounts.delete(sessionId);
        throw error;
      });
      if (counts === null) {
        turnCounts.delete(sessionId);
        return;
      }
      await store.run('UPDATE ext_inbox_events SET counts = ? WHERE id = ?', [JSON.stringify(counts.get(target) ?? null), id]);
    }

    function fill(rows: readonly Row[]): void {
      const todo = rows.filter((row) => !counted.has(row.id));
      if (todo.length === 0) return;
      for (const row of todo) counted.add(row.id);
      counting = counting
        .then(async () => {
          for (const row of todo) if (row.sessionId !== null && row.target !== null) await count(row.id, row.sessionId, row.target).catch(failed);
          bump();
        })
        .catch(failed);
    }

    const turnWaits = (sessionId: string, kind: Kind): Promise<Stored[]> =>
      store.all<Stored>(
        `SELECT ${columns} FROM ext_inbox_events WHERE session_id = ? AND kind = ? AND outcome IS NULL AND at >= (SELECT COALESCE(MAX(at), 0) FROM ext_inbox_events WHERE session_id = ? AND kind NOT IN ${waits}) ORDER BY id DESC`,
        [sessionId, kind, sessionId],
      );

    async function wait(sessionId: string, kind: Kind, at: number, text: string, target?: string): Promise<void> {
      const same = (await turnWaits(sessionId, kind)).find((row) => row.text === text && (text !== incognitoAlert || row.target === (target ?? null)));
      if (same !== undefined) await store.run('UPDATE ext_inbox_events SET open = 1 WHERE id = ?', [same.id]);
      else await add(kind, sessionId, at, text, { open: true, target });
    }

    async function stillWaits(sessionId: string, kind: 'permission' | 'question' | 'plan', detail: string | null): Promise<void> {
      const rows = await turnWaits(sessionId, kind);
      if (rows.some((row) => row.open === 1)) return;
      if (rows[0] !== undefined) await store.run('UPDATE ext_inbox_events SET open = 1 WHERE id = ?', [rows[0].id]);
      else await add(kind, sessionId, Date.now(), isIncognito(sessionId) ? incognitoAlert : (detail ?? waitNames[kind]), { open: true });
    }

    async function armReminders(): Promise<void> {
      const rows = await store.all<Stored>(`SELECT ${columns} FROM ext_inbox_events WHERE open = 1 AND reminded = 0 AND session_id IS NOT NULL AND kind IN ${waits}`);
      for (const row of rows) {
        const sessionId = row.session_id;
        const kind = soundKinds.find((item) => item === row.kind);
        if (sessionId === null || kind === undefined || !unreadOf(row, core.states.state(sessionId))) continue;
        setTimeout(() => later(() => remind(row.id, kind, sessionId, row.text)), Math.max(0, row.at + reminderMs - Date.now())).unref?.();
      }
    }

    async function onEvent(event: LiveEvent, read = false, until?: number): Promise<void> {
      const { sessionId, at } = event;
      const incognito = isIncognito(sessionId);
      if (event.type === 'prompt') {
        await closeErrors(sessionId, until);
        if (!incognito) await add('prompt', sessionId, at, event.text, { key: event.key, read });
      } else if (event.type === 'wait') {
        await wait(sessionId, event.kind, at, incognito ? incognitoAlert : event.text, event.target);
      } else if (event.type === 'wait-end') {
        const [oldest] = await store.all<{ id: number }>(`SELECT id FROM ext_inbox_events WHERE session_id = ? AND open = 1 AND kind IN ${waits} ORDER BY target IS NOT ?, id LIMIT 1`, [sessionId, event.target ?? null]);
        if (oldest !== undefined) await store.run('UPDATE ext_inbox_events SET open = 0, outcome = ? WHERE id = ?', [incognito ? null : event.outcome, oldest.id]);
      } else if (event.type === 'error') {
        await closeWaits(sessionId, until);
        await add('error', sessionId, at, incognito ? incognitoTexts.error : event.text, { open: true, key: event.key, read });
      } else {
        await closeWaits(sessionId, until);
        const text = incognito ? incognitoTexts.finished : event.text === '' ? 'Finished' : event.text;
        const [last] = await store.all<Stored>(`SELECT ${columns} FROM ext_inbox_events WHERE session_id = ? ORDER BY at DESC, id DESC LIMIT 1`, [sessionId]);
        if (last?.kind === 'finished' && last.text.startsWith(text) && Math.abs(last.at - at) < lateMs && (!incognito || last.target === (event.target ?? null))) {
          if (last.event_key === null && event.key !== undefined) await store.run('UPDATE OR IGNORE ext_inbox_events SET event_key = ?, turn_start = ?, target = COALESCE(target, ?) WHERE id = ?', [event.key, event.start, event.target ?? null, last.id]);
          return;
        }
        if (last?.kind === 'finished' && event.text === '' && Math.abs(last.at - at) < sameTurnMs) return;
        const id = await add('finished', sessionId, at, event.tasks > 0 ? `${text} · ${taskText(event.tasks)}` : text, { key: event.key, start: event.start, read, target: event.target });
        if (id !== null && !read && event.target !== undefined) await count(id, sessionId, event.target).catch(failed);
      }
    }

    async function nameOf(limit: string): Promise<string> {
      return (await core.limits.latest()).find((reading) => reading.limit === limit)?.name ?? limitName(limit);
    }

    async function limitHit(hit: LimitHitView, read = false): Promise<void> {
      const key = `limit:${hit.limit}:${windowOf(hit.resetsAt)}`;
      const [found] = await store.all<Stored>(`SELECT ${columns} FROM ext_inbox_events WHERE event_key = ?`, [key]);
      if (found !== undefined) {
        if (isIncognito(hit.sessionId)) return;
        const sessions = new Set<string>(JSON.parse(found.sessions ?? '[]') as string[]);
        sessions.add(hit.sessionId);
        await store.run('UPDATE ext_inbox_events SET sessions = ? WHERE id = ?', [JSON.stringify([...sessions]), found.id]);
        return;
      }
      const text = `${await nameOf(hit.limit)} reached${hit.resetsAt === null ? '' : ` · resets ${resetTime(hit.resetsAt, hit.time ?? Date.now())}`}`;
      await add('limit', null, hit.time ?? Date.now(), text, { key, read, sessions: isIncognito(hit.sessionId) ? [] : [hit.sessionId] });
    }

    async function forecast(limit: LimitView): Promise<void> {
      if (limit.forecast === null || limit.forecast.percentAtReset <= 100 || limit.forecast.reachesAt === null) return;
      await add('forecast', null, Date.now(), `${limit.name}: at this pace you reach it ${resetTime(limit.forecast.reachesAt, Date.now())}`, { key: `forecast:${limit.limit}:${windowOf(limit.resetsAt)}` });
    }

    async function harness(event: HarnessEvent): Promise<void> {
      const row = harnessRow(event);
      await add('harness', event.kind === 'keep-going' || event.kind === 'keep-warm' ? event.sessionId : null, event.at, row.text, { key: row.key, target: row.target });
    }

    async function follow(sessionId: string, state: SessionState): Promise<void> {
      if (state.completed === true) return closeErrors(sessionId);
      const kind = state.needs?.kind ?? null;
      if (kind !== 'permission' && kind !== 'question' && kind !== 'plan') await closeWaits(sessionId);
      if (kind !== 'error' && kind !== 'cut-off') await closeErrors(sessionId);
    }

    const prune = (): Promise<void> => store.run('DELETE FROM ext_inbox_events WHERE at < ?', [Date.now() - keepMs]);

    async function onePerWindow(): Promise<void> {
      const first = new Map<string, number>();
      const extra: number[] = [];
      for (const { id, event_key } of await store.all<{ id: number; event_key: string }>("SELECT id, event_key FROM ext_inbox_events WHERE kind = 'forecast' AND event_key IS NOT NULL ORDER BY id")) {
        const found = /^(.*:)(\d+)$/.exec(event_key);
        const key = found === null ? event_key : `${found[1]}${windowOf(Number(found[2]))}`;
        if (first.has(key)) extra.push(id);
        else first.set(key, id);
      }
      if (extra.length === 0) return;
      await store.run('DELETE FROM ext_inbox_events WHERE id IN (SELECT value FROM json_each(?))', [JSON.stringify(extra)]);
      for (const [key, id] of first) await store.run('UPDATE ext_inbox_events SET event_key = ? WHERE id = ?', [key, id]);
    }

    async function lastRun(): Promise<number | null> {
      await core.sessions.ready?.catch((error: unknown) => console.error('The Session list did not start:', error));
      await prune();
      await onePerWindow();
      const [mark] = await store.all<{ value: number }>("SELECT value FROM ext_inbox_marks WHERE name = 'alive'");
      return mark === undefined ? null : Number(mark.value);
    }

    async function missed(mark: number | null): Promise<void> {
      const first = mark === null;
      const since = mark ?? Date.now() - keepMs;
      await core.states.ready?.catch((error: unknown) => console.error('The Session states did not start:', error));
      const past = await core.liveEvents.past(since);
      const hits = await core.limits.hits();
      later(() => catchUp(past, hits.filter((hit) => (hit.time ?? 0) >= since), first));
    }

    async function catchUp(past: readonly LiveEvent[], hits: readonly LimitHitView[], first: boolean): Promise<void> {
      caughtUp = true;
      for (const event of past) await onEvent(event, first, event.at);
      for (const hit of hits) await limitHit(hit, first);
      const open = await store.all<{ session_id: string }>('SELECT DISTINCT session_id FROM ext_inbox_events WHERE open = 1');
      for (const { session_id } of open) await follow(session_id, core.states.state(session_id));
      for (const [sessionId, state] of Object.entries(core.states.all())) {
        const kind = state.needs?.kind;
        if (state.completed !== true && (kind === 'permission' || kind === 'question' || kind === 'plan')) await stillWaits(sessionId, kind, state.needs?.detail ?? null);
      }
      await armReminders();
    }

    void started.then(missed).catch((error: unknown) => {
      failed(error);
      later(() => catchUp([], [], false));
    });
    core.liveEvents.subscribe((event) =>
      later(() => {
        if (event.type === 'finished') turnCounts.delete(event.sessionId);
        return onEvent(event);
      }),
    );
    core.states.subscribe((event) => {
      if (event.type === 'session-state') later(() => follow(event.sessionId, event.state));
    });
    core.sessions.subscribe(() => {
      if (bumpTimer !== undefined) return;
      bumpTimer = setTimeout(() => {
        bumpTimer = undefined;
        bump();
      }, bumpMs);
      bumpTimer.unref?.();
    });
    core.limits.subscribeHits((event) => {
      if (event.type === 'limit-hit') later(() => limitHit(event.hit));
    });
    core.limits.subscribe((limit) => later(() => forecast(limit)));
    for (const event of core.harnessEvents.list()) later(() => harness(event));
    core.harnessEvents.subscribe((event) => later(() => harness(event)));
    core.peerAlerts.subscribe((alert) => {
      if (ended.delete(peerNotice(alert.device, alert.sessionId))) api.changed('viewing');
      alerts.push({
        run,
        seq: ++seq,
        id: alert.id,
        kind: alert.kind,
        sessionId: alert.sessionId,
        project: alert.project,
        name: `${alert.deviceName}: ${alert.name}`,
        text: alert.text ?? kindNames[alert.kind],
        at: alert.at,
        seen: alert.seen,
        elsewhere: false,
        unimportant: false,
        mutedSession: false,
        quiet: false,
        late: alert.at < Date.now() - lateMs,
        reminder: false,
        away: core.away.get(),
        focused: core.away.focused?.() ?? false,
        open: waitKinds.includes(alert.kind),
        target: null,
        device: alert.device,
      });
      if (alerts.length > alertsKept) alerts.shift();
      api.log?.('alert', { seq, id: alert.id, kind: alert.kind, session: alert.sessionId, device: alert.device });
      api.changed('alerts');
    });
    core.peerAlerts.subscribeEnds(({ device, sessionId }) => {
      ended.add(peerNotice(device, sessionId));
      for (const oldest of ended) if (ended.size > alertsKept) ended.delete(oldest);
      api.changed('viewing');
    });
    setInterval(() => void alive(), minute).unref();
    setInterval(() => later(prune), 60 * minute).unref();
    void store
      .all<{ value: number }>("SELECT value FROM ext_inbox_marks WHERE name = 'mute_until'")
      .then(([mark]) => {
        if (mark !== undefined && Number(mark.value) > Date.now()) muteEndsAt(Number(mark.value));
      })
      .catch((error: unknown) => console.error('The Inbox could not read the Mute:', error));

    function rowOf(stored: Stored, prompts?: ReadonlyMap<string, string>): Row | null {
      const text = alertText(stored.kind, stored.text, stored.at, stored.session_id === null ? undefined : prompts?.get(stored.session_id), Date.now());
      if (stored.session_id === null) {
        const sessions = (JSON.parse(stored.sessions ?? '[]') as string[]).map((sessionId) => core.sessions.get(sessionId)?.name ?? sessionId.slice(0, 8));
        return {
          id: stored.id,
          kind: stored.kind,
          sessionId: null,
          at: stored.at,
          text,
          open: false,
          outcome: null,
          unread: unreadOf(stored, null),
          late: stored.late === 1,
          turnStart: null,
          target: stored.target,
          project: null,
          name: stored.kind === 'harness' ? 'Harness' : 'Limits',
          sessions,
          counts: null,
          state: null,
        };
      }
      const listed = core.sessions.get(stored.session_id);
      if (listed === undefined) return null;
      const state = core.states.state(stored.session_id);
      return {
        id: stored.id,
        kind: stored.kind,
        sessionId: stored.session_id,
        at: stored.at,
        text,
        open: stored.open === 1,
        outcome: stored.outcome,
        unread: unreadOf(stored, state),
        late: stored.late === 1,
        turnStart: stored.turn_start,
        target: stored.target ?? (stored.kind === 'prompt' || stored.kind === 'error' ? stored.event_key : null),
        project: listed.project === null ? null : { name: listed.project.name, path: listed.project.path },
        name: listed.name ?? stored.session_id.slice(0, 8),
        sessions: [],
        counts: stored.counts === null ? null : (JSON.parse(stored.counts) as DiffCounts | null),
        state,
      };
    }

    async function rows(uncounted?: Set<number>): Promise<Row[]> {
      const stored = await store.all<Stored>(`SELECT ${columns} FROM ext_inbox_events WHERE at >= ? ORDER BY at DESC, id DESC`, [Date.now() - keepMs]);
      for (const item of stored) if (item.kind === 'finished' && item.counts === null && item.target !== null && item.session_id !== null) uncounted?.add(item.id);
      const prompts = new Map<string, string>();
      const all = stored
        .reverse()
        .flatMap((item) => {
          const row = rowOf(item, prompts);
          if (item.kind === 'prompt' && item.session_id !== null) prompts.set(item.session_id, item.text);
          return row ?? [];
        })
        .reverse();
      const marked = new Set(all.flatMap((row) => (row.state?.unread === true && row.sessionId !== null ? [row.sessionId] : [])));
      for (const row of all) if (row.unread && row.sessionId !== null) marked.delete(row.sessionId);
      for (const row of all) {
        if (row.sessionId !== null && marked.has(row.sessionId) && alertKinds.includes(row.kind)) {
          row.unread = true;
          marked.delete(row.sessionId);
        }
      }
      return all;
    }

    async function unread(): Promise<number> {
      const stored = await store.all<Pick<Stored, 'kind' | 'session_id' | 'at' | 'start_read'>>(`SELECT kind, session_id, at, start_read FROM ext_inbox_events WHERE at >= ? AND kind IN ${alerting}`, [Date.now() - keepMs]);
      const sessions = new Map<string, { unread: number; state: SessionState }>();
      const marks = core.marks.all().sessions;
      let total = 0;
      for (const row of stored) {
        if (row.session_id === null) {
          if (unreadOf(row, null)) total += 1;
          continue;
        }
        let session = sessions.get(row.session_id);
        if (session === undefined) {
          if (core.sessions.get(row.session_id) === undefined || marks[row.session_id]?.muted === true) continue;
          session = { unread: 0, state: core.states.state(row.session_id) };
          sessions.set(row.session_id, session);
        }
        if (unreadOf(row, session.state)) session.unread += 1;
      }
      for (const session of sessions.values()) total += session.unread > 0 || session.state.unread === true ? 1 : 0;
      return total;
    }

    const undoMarks = new Map<string, { undo: () => void; errors: number[] }>();

    const inBlock = (row: Row): boolean => row.open && blockKinds.includes(row.kind);

    function shown(row: Row, filters: Filters): boolean {
      if (filters.unread && !row.unread && !(row.open && waitKinds.includes(row.kind))) return false;
      if (row.sessionId !== null && (filters.noProjects || (row.project !== null && filters.offProjects.includes(row.project.path)))) return false;
      return filters.chip === 'all' || (filters.chip === 'needs-you' ? inBlock(row) : chipKinds[filters.chip].includes(row.kind));
    }

    const urgency = (row: Row): number => (blockKinds.includes(row.kind) ? 0 : row.kind === 'finished' ? 1 : 2);

    function onePerSession(rows: readonly Row[]): Row[] {
      const best = new Map<string, Row>();
      const counts = new Map<string, number>();
      for (const row of rows) {
        if (row.sessionId === null) continue;
        if (row.unread) counts.set(row.sessionId, (counts.get(row.sessionId) ?? 0) + 1);
        const known = best.get(row.sessionId);
        if (known === undefined || urgency(row) < urgency(known)) best.set(row.sessionId, row);
      }
      return rows.flatMap((row) => {
        if (row.sessionId === null) return [row];
        if (best.get(row.sessionId) !== row) return [];
        const more = (counts.get(row.sessionId) ?? 0) - (row.unread ? 1 : 0);
        return [more > 0 ? { ...row, moreUnread: more } : row];
      });
    }

    async function list(filters: Filters, limit: number, sort: ListSort | null): Promise<List> {
      const uncounted = new Set<number>();
      const all = await rows(uncounted);
      const projects = new Map<string, { path: string; name: string; sessions: Set<string> }>();
      for (const row of all) {
        if (row.project === null || row.sessionId === null) continue;
        const project = projects.get(row.project.path) ?? { ...row.project, sessions: new Set<string>() };
        project.sessions.add(row.sessionId);
        projects.set(row.project.path, project);
      }
      const filtered = all.filter((row) => shown(row, filters));
      const kept = filters.unread ? onePerSession(filtered) : filtered;
      const waiting = kept.filter(inBlock).reverse();
      const rest = filters.chip === 'needs-you' ? [] : sortRows(kept.filter((row) => !inBlock(row)), sort, eventSorts);
      const list = rest.slice(0, limit);
      fill(list.filter((row) => uncounted.has(row.id)));
      return {
        waiting,
        list,
        more: rest.length > limit,
        projects: [...projects.values()].map((project) => ({ path: project.path, name: project.name, sessions: project.sessions.size })).sort((a, b) => compareText(a.name, b.name)),
      };
    }

    return {
      data: {
        alerts: () => alerts,
        heard: () => ({ run, seq: heard }),
        muted: async () => {
          const [mark] = await store.all<{ value: number }>("SELECT value FROM ext_inbox_marks WHERE name = 'mute_until'");
          return mark !== undefined && Number(mark.value) > Date.now() ? Number(mark.value) : null;
        },
        viewing: () => [...Object.entries(core.states.all()).flatMap(([sessionId, state]) => (state.viewing === true ? [sessionId] : [])), ...ended],
        changes: () => changes,
        unread,
        view: (request) => {
          const { filters, limit, sort } = ListRequest.parse(JSON.parse(request));
          return list(filters, limit, sort ?? null);
        },
        last: async () => {
          const parsed = Filters.safeParse(await core.pageStates.get(page));
          return parsed.success ? parsed.data : null;
        },
      },
      actions: {
        list: ({ filters, limit, sort }) => list(filters, limit, sort ?? null),
        remember: async (filters) => {
          await core.pageStates.set(page, filters);
          api.changed('last');
          return {};
        },
        mark: ({ sessionId, action }) => {
          core.marks.seen(sessionId, action);
          return {};
        },
        markAll: async () => {
          const count = await unread();
          const unreadRows = (await rows()).filter((row) => row.unread);
          const unseen = Object.entries(core.states.all()).flatMap(([sessionId, state]) => (state.unread === true ? [sessionId] : []));
          const sessions = [...new Set([...unreadRows.flatMap((row) => (row.sessionId === null ? [] : [row.sessionId])), ...unseen])];
          const errors = await store.all<{ id: number; session_id: string }>("SELECT id, session_id FROM ext_inbox_events WHERE open = 1 AND kind = 'error' AND session_id IN (SELECT value FROM json_each(?))", [JSON.stringify(sessions)]);
          for (const sessionId of sessions) undoMarks.set(sessionId, { undo: core.marks.seen(sessionId, 'read'), errors: errors.flatMap((row) => (row.session_id === sessionId ? [row.id] : [])) });
          await store.run(`UPDATE ext_inbox_events SET start_read = 1 WHERE session_id IS NULL AND kind IN (${otherKinds.map((kind) => `'${kind}'`).join(', ')})`);
          bump();
          return { sessions, events: unreadRows.flatMap((row) => (row.sessionId === null ? [row.id] : [])), count };
        },
        undoMarkAll: async ({ sessions, events }) => {
          const reopen: number[] = [];
          for (const sessionId of sessions) {
            const mark = undoMarks.get(sessionId);
            undoMarks.delete(sessionId);
            if (mark === undefined) core.marks.seen(sessionId, 'unread');
            else mark.undo();
            const { needs } = core.states.state(sessionId);
            if (needs?.kind === 'error' || needs?.kind === 'cut-off') reopen.push(...(mark?.errors ?? []));
          }
          await chain;
          await store.run('UPDATE ext_inbox_events SET open = 1 WHERE id IN (SELECT value FROM json_each(?))', [JSON.stringify(reopen)]);
          await store.run('UPDATE ext_inbox_events SET start_read = 0 WHERE session_id IS NULL AND id IN (SELECT value FROM json_each(?))', [JSON.stringify(events)]);
          bump();
          return {};
        },
        openFolder: ({ folder, kind }) => {
          const made = path.join(folder ?? path.join(core.claudeFolder, 'sounds'), kind);
          fs.mkdirSync(made, { recursive: true });
          return { path: made };
        },
        mute: async ({ on, minutes }) => {
          const until = !on ? null : minutes === null || minutes === undefined ? muteForever : Date.now() + minutes * 60_000;
          if (until === null) await store.run("DELETE FROM ext_inbox_marks WHERE name = 'mute_until'");
          else await store.run("INSERT INTO ext_inbox_marks (name, value) VALUES ('mute_until', ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value", [until]);
          api.changed('muted');
          if (until === null) clearTimeout(muteTimer);
          else muteEndsAt(until);
          return { until };
        },
        alerted: ({ run: from, seq: number, result, file }) => {
          if (from === run && number > heard) {
            heard = number;
            api.changed('heard');
          }
          const alert = alerts.find((item) => item.run === from && item.seq === number);
          api.log?.('alert-sound', { seq: number, result, ...(alert === undefined ? {} : { id: alert.id, kind: alert.kind, session: alert.name === incognitoName ? 'incognito' : alert.sessionId }), ...(file === undefined ? {} : { file }) });
          return {};
        },
        soundFiles: ({ folder, kind, pick }) => soundsFor(folder ?? path.join(core.claudeFolder, 'sounds'), kind, pick ?? null, builtInSoundsIn(core.builtInSounds)),
        soundChoices: ({ folder, kind, pick }) => {
          const root = folder ?? path.join(core.claudeFolder, 'sounds');
          const builtIn = builtInSoundsIn(core.builtInSounds);
          return { builtIn, files: [...soundFilesIn(path.join(root, kind)), ...soundFilesIn(root)], random: soundsFor(root, kind, null, builtIn).files, picked: soundsFor(root, kind, pick ?? null, builtIn) };
        },
        readNewestLimit: async () => {
          await store.run("UPDATE ext_inbox_events SET start_read = 1 WHERE id = (SELECT MAX(id) FROM ext_inbox_events WHERE session_id IS NULL AND kind = 'limit')");
          bump();
          return {};
        },
        markEvent: async ({ id, read }) => {
          await store.run('UPDATE ext_inbox_events SET start_read = ? WHERE id = ? AND session_id IS NULL', [read ? 1 : 0, id]);
          bump();
          return {};
        },
      },
    };
  },
  { tables, sessionTables: [{ table: 'ext_inbox_events', column: 'session_id', keptAfterDelete: true }] },
);
