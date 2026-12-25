import type { DatabaseSync, StatementSync } from 'node:sqlite';
import { alertText, peerAlertText } from '@harness/protocol/alert-text';
import { remoteWindowId, type ShareSet } from '@harness/protocol/devices';
import type { SessionState } from '@harness/protocol/sessions';
import { sendJson, type DeviceRoute } from '../listener.ts';
import type { Device, TrustStore } from '../trust.ts';
import type { PhoneWaits } from '../files/files.ts';

export const alertsPath = '/device/alerts';

export const phoneAlertKinds = ['permission', 'question', 'plan', 'finished', 'error', 'limit'] as const;

export type PhoneAlert = { id: number; sessionId: string | null; name: string; kind: (typeof phoneAlertKinds)[number]; at: number };

export type Sift = (alert: PhoneAlert, done: boolean) => 'give' | 'skip' | 'wait';

export type AlertReader = { newest(): number; since(cursor: number, sift?: Sift): { cursor: number; alerts: PhoneAlert[] }; done(ids: readonly number[]): number[]; text(id: number, now: number): string | undefined };

export type AlertLooks = { viewers(sessionId: string): readonly string[]; lastInput(): number };

export type OpenAlert = { at: number; wait: boolean; waited: boolean; shown: boolean };

export const lookMs = 60_000;

const holdBackMs = 30_000;

export const isWait = (kind: string | undefined): boolean => kind === 'permission' || kind === 'question' || kind === 'plan';

export const seenSince = (state: SessionState | undefined, at: number): boolean => (state?.seenAt ?? 0) >= at;

export function afterState(alert: OpenAlert, state: SessionState): OpenAlert | null {
  const shown = alert.shown && state.viewing === true;
  if (!alert.shown && (state.viewing === true || seenSince(state, alert.at))) return null;
  const waits = isWait(state.needs?.kind);
  if (alert.wait && alert.waited && !waits) return null;
  return { ...alert, shown, waited: alert.waited || waits, at: alert.shown && !shown ? (state.seenAt ?? alert.at) + 1 : alert.at };
}

const most = 50;

const scan = 200;

const heldLimit = 2;

const isKind = (kind: unknown): kind is PhoneAlert['kind'] => (phoneAlertKinds as readonly unknown[]).includes(kind);

export function alertReader(db: DatabaseSync, nameOf: (sessionId: string) => string | null, silent: (sessionId: string) => boolean, lookedAt: (sessionId: string) => number = () => 0): AlertReader {
  let rows: StatementSync | null = null;
  let top: StatementSync | null = null;
  const isDone = ({ kind, session_id, at, open, start_read }: Record<string, unknown>): boolean =>
    Number(start_read) !== 0 || (session_id !== null && (((isWait(String(kind)) || kind === 'error') && Number(open) === 0) || lookedAt(String(session_id)) >= Number(at)));
  const ready = (): boolean => {
    if (rows !== null && top !== null) return true;
    try {
      rows = db.prepare('SELECT id, kind, session_id, at, open, turn_start, late, start_read FROM ext_inbox_events WHERE id > ? ORDER BY id LIMIT ?');
      top = db.prepare('SELECT COALESCE(MAX(id), 0) AS id FROM ext_inbox_events');
      return true;
    } catch {
      return false;
    }
  };
  return {
    text(id, now) {
      if (!ready()) return undefined;
      const row = db
        .prepare("SELECT kind, text, at, (SELECT prompts.text FROM ext_inbox_events AS prompts WHERE prompts.session_id = events.session_id AND prompts.kind = 'prompt' AND prompts.at <= events.at ORDER BY prompts.at DESC, prompts.id DESC LIMIT 1) AS prompt FROM ext_inbox_events AS events WHERE id = ?")
        .get(id);
      return row === undefined ? undefined : peerAlertText(alertText(String(row.kind), String(row.text), Number(row.at), row.prompt === null ? undefined : String(row.prompt), now)) || undefined;
    },
    newest: () => (ready() ? Number(top?.get()?.id ?? 0) : 0),
    done(ids) {
      if (ids.length === 0 || !ready()) return [];
      const found = new Map(db.prepare('SELECT id, kind, session_id, at, open, start_read FROM ext_inbox_events WHERE id IN (SELECT value FROM json_each(?))').all(JSON.stringify(ids)).map((row) => [Number(row.id), row]));
      return ids.filter((id) => {
        const row = found.get(id);
        return row === undefined || isDone(row);
      });
    },
    since(cursor, sift = () => 'give') {
      const alerts: PhoneAlert[] = [];
      let last = cursor;
      if (!ready() || rows === null) return { cursor, alerts };
      for (;;) {
        const found = rows.all(last, scan);
        for (const row of found) {
          const before = last;
          last = Number(row.id);
          const kind = row.kind;
          const sessionId = row.session_id === null ? null : String(row.session_id);
          const quiet = kind === 'finished' && (row.turn_start === 'scheduled' || row.turn_start === 'monitor');
          if (!isKind(kind) || Number(row.start_read) !== 0 || Number(row.late) !== 0 || quiet || (sessionId !== null && silent(sessionId))) continue;
          const alert = { id: last, sessionId, name: sessionId === null ? 'Limits' : (nameOf(sessionId) ?? sessionId.slice(0, 8)), kind, at: Number(row.at) };
          const said = sift(alert, isDone(row));
          if (said === 'wait') return { cursor: before, alerts };
          if (said === 'give') alerts.push(alert);
          if (alerts.length >= most) return { cursor: last, alerts };
        }
        if (found.length < scan || alerts.length > 0) return { cursor: last, alerts };
      }
    },
  };
}

export function alertsRoute(options: { reader: Pick<AlertReader, 'newest' | 'since' | 'done'>; looks?: AlertLooks; trust: Pick<TrustStore, 'trusted'>; shares(device: Device): ShareSet; files?: Pick<PhoneWaits, 'told' | 'waiting' | 'onWaiting'>; now?: () => number; holdMs?: number; tickMs?: number }): DeviceRoute & { endAll(): void } {
  const now = options.now ?? Date.now;
  const holdMs = options.holdMs ?? 50_000;
  const tickMs = options.tickMs ?? 1_000;
  const held = new Map<string, Set<() => void>>();
  const refused = { error: 'This PC does not share its Sessions with this Device.' };
  return {
    path: alertsPath,
    methods: ['GET'],
    proof: 'signed',
    endAll() {
      for (const ends of held.values()) for (const end of [...ends]) end();
    },
    handle(req, res, context) {
      const device = context.device;
      if (device === null) return sendJson(res, 403, refused);
      const query = new URL(req.url ?? '/', 'http://127.0.0.1').searchParams;
      const files = device.kind === 'phone' ? options.files : undefined;
      const told = query.get('files');
      const ends = held.get(device.deviceId) ?? new Set<() => void>();
      if (files?.told(device.deviceId, told) === true) for (const end of [...ends]) end();
      const knows = files !== undefined && told !== null;
      const wanted = !knows || query.get('alerts') !== '0';
      const alertsOn = (from: Device): boolean => wanted && options.shares(from).sessions;
      if (!knows && !alertsOn(device)) return sendJson(res, 403, refused);
      const given = query.get('cursor');
      if (given !== null && !/^\d{1,15}$/.test(given)) return sendJson(res, 400, { error: 'The cursor has a wrong form.' });
      const shown = (query.get('shown') ?? '').split(',').filter((id) => /^\d{1,15}$/.test(id)).slice(0, most).map(Number);
      const sift: Sift = ({ sessionId, at }, done) => {
        const viewers = done || sessionId === null ? [] : (options.looks?.viewers(sessionId) ?? []);
        if (done || viewers.some((window) => window.startsWith(remoteWindowId(device.deviceId, '')))) return 'skip';
        return viewers.length > 0 && now() - at < holdBackMs && now() - (options.looks?.lastInput() ?? 0) < lookMs ? 'wait' : 'give';
      };
      const newest = alertsOn(device) ? options.reader.newest() : Number(given ?? 0);
      const filesWait = (): boolean => knows && told === '1' && files.waiting(device.deviceId);
      const facts = (): Record<string, boolean> => (knows ? { files: filesWait(), ...(wanted && !alertsOn(device) ? { refused: true } : {}) } : {});
      if (given === null && alertsOn(device)) return sendJson(res, 200, { cursor: newest, alerts: [], ...facts() });
      if (knows && query.get('hold') === '0') return sendJson(res, 200, { cursor: newest, alerts: [], ...facts() });
      let cursor = Math.min(Number(given ?? 0), newest);
      const until = now() + holdMs;
      held.set(device.deviceId, ends);
      return new Promise<void>((resolve) => {
        let timer: NodeJS.Timeout | null = null;
        const unwatch = files?.onWaiting((deviceId) => {
          if (deviceId === device.deviceId && filesWait()) end();
        });
        const finish = (status: number, body: unknown): void => {
          if (timer !== null) clearTimeout(timer);
          timer = null;
          unwatch?.();
          ends.delete(end);
          res.off('close', gone);
          if (!res.destroyed && !res.writableEnded) sendJson(res, status, body);
          resolve();
        };
        const end = (): void => finish(200, { cursor, alerts: [], ...facts() });
        const gone = (): void => finish(200, null);
        for (const older of [...ends].slice(0, Math.max(0, ends.size - heldLimit + 1))) older();
        ends.add(end);
        res.on('close', gone);
        const tick = (): void => {
          timer = null;
          const fresh = options.trust.trusted(device.deviceId);
          if (fresh === null || (!knows && !alertsOn(fresh))) return finish(403, refused);
          const found = alertsOn(fresh) ? options.reader.since(cursor, sift) : { cursor, alerts: [] };
          const read = alertsOn(fresh) ? options.reader.done(shown) : [];
          cursor = found.cursor;
          if (found.alerts.length > 0 || read.length > 0 || filesWait() || now() >= until) return finish(200, { cursor, alerts: found.alerts, ...(read.length === 0 ? {} : { read }), ...facts() });
          timer = setTimeout(tick, tickMs);
        };
        tick();
      });
    },
  };
}
