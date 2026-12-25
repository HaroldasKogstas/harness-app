import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { noWords } from '@harness/protocol/usage';
import { callEach } from '../listeners.ts';
import { wordsRule } from '../usage/rows.ts';
import { openUsageRecord, type UsageRecord } from '../usage/usage-record.ts';
import type { Incognito } from './incognito.ts';

const folder = 'incognito';

export type IncognitoUsageOptions = {
  db: DatabaseSync;
  device: string;
  incognito: Pick<Incognito, 'isSession' | 'list' | 'get' | 'subscribe' | 'onTranscript' | 'replay'>;
  running(sessionId: string): boolean;
};

export function joinUsage(record: UsageRecord, options: IncognitoUsageOptions): UsageRecord {
  const { db, incognito } = options;
  const parts = db.prepare("SELECT sql FROM sqlite_master WHERE sql IS NOT NULL AND tbl_name LIKE 'usage!_%' ESCAPE '!' ORDER BY CASE type WHEN 'table' THEN 0 ELSE 1 END").all();
  const open = new Map<string, { db: DatabaseSync; usage: UsageRecord }>();
  const listeners = new Set<() => void>();

  function begin(sessionId: string): void {
    const own = new DatabaseSync(':memory:');
    for (const part of parts) own.exec(String(part.sql));
    own.prepare('INSERT INTO usage_fills (path, partial_before, words) VALUES (?, NULL, ?)').run(path.join(folder, 'projects'), wordsRule);
    const usage = openUsageRecord({
      db: own,
      device: options.device,
      claudeFolder: folder,
      appDataFolder: null,
      events: { emit: () => {} },
      running: options.running,
      sessions: { list: () => [incognito.get(sessionId)].filter((session) => session !== undefined), subscribe: () => () => {} },
      transcripts: {
        subscribe(listener) {
          incognito.replay(sessionId, listener);
          return incognito.onTranscript((event) => event.file.sessionId === sessionId && listener(event));
        },
      },
    });
    usage.onChange(() => callEach(listeners, []));
    open.set(sessionId, { db: own, usage });
  }

  for (const session of incognito.list()) begin(session.sessionId);
  incognito.subscribe((event) => {
    if (event.type === 'session-added') begin(event.session.sessionId);
    if (event.type !== 'session-removed') return;
    const own = open.get(event.sessionId);
    open.delete(event.sessionId);
    void own?.usage.close().then(() => own.db.close());
  });

  return {
    ...record,
    totals: (sessionId) => (open.get(sessionId)?.usage ?? record).totals(sessionId),
    words: (sessionId) => (incognito.isSession(sessionId) ? (open.get(sessionId)?.usage.words(sessionId) ?? { ...noWords }) : record.words(sessionId)),
    onChange(listener) {
      listeners.add(listener);
      const stop = record.onChange(listener);
      return () => {
        listeners.delete(listener);
        stop();
      };
    },
  };
}
