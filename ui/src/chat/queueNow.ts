import type { QueueRow } from '@harness/protocol';
import type { GoingRow } from './sends.ts';

export type QueueNow = Record<string, string>;

export const queueOf = (rows: readonly QueueRow[]): QueueNow => ({ ...Object.fromEntries(rows.map((row) => [row.uuid, 'here'])), order: rows.map((row) => row.uuid).join(' ') });

export const queueGone = (...uuids: string[]): QueueNow => Object.fromEntries(uuids.map((uuid) => [uuid, 'gone']));

export const queueSent = (uuid: string): QueueNow => ({ [uuid]: 'sent' });

export function queueShown(rows: readonly QueueRow[], now: QueueNow): GoingRow[] {
  const order = now['order']?.split(' ') ?? [];
  const shown = rows.filter((row) => now[row.uuid] !== 'gone').toSorted((a, b) => order.indexOf(a.uuid) - order.indexOf(b.uuid));
  return shown.map((row) => (now[row.uuid] === 'sent' ? { ...row, sending: true } : row));
}
