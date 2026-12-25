import { sendingRow, type ChatCommand, type ChatPrompt, type ChatRow } from '@harness/protocol/chat';
import { isShell, type DraftPart } from '@harness/protocol/draft';
import type { QueueRow } from '@harness/protocol';

export type SentRow = ChatPrompt | ChatCommand;

export type Send = { tab: string; sessionId: string | null; row: SentRow; queue?: true };

export type GoingRow = QueueRow & { sending?: true };

export const noSends: readonly SentRow[] = [];

export const noName = 'Session';

export const firstWords = (row: ChatRow | undefined): string => (row?.kind === 'command' ? row.command : row?.kind === 'prompt' ? row.text : '').trim().split('\n', 1)[0]?.slice(0, 200) ?? '';

export function promptId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
}

export const sendOf = (id: string, tab: string, sessionId: string | null, parts: readonly DraftPart[]): Send[] => (isShell(parts) ? [] : [{ tab, sessionId, row: sendingRow({ id, parts, at: Date.now() }) }]);

const wordsOf = (row: SentRow): string => (row.kind === 'command' ? row.command : JSON.stringify([row.text, row.files?.map((file) => file.path)]));

export function withSends(sends: readonly Send[], added: readonly Send[]): readonly Send[] {
  const fresh = added.filter((send) => send.sessionId !== null || !sends.some((old) => old.sessionId === null && old.tab === send.tab && wordsOf(old.row) === wordsOf(send.row)));
  return fresh.length === 0 ? sends : [...sends, ...fresh];
}

export function withoutEnded(sends: readonly Send[], ended: readonly string[], sessionOf: (tab: string) => string | null, waits: (id: string) => boolean = () => false): readonly Send[] {
  const left = sends.filter((send) => waits(send.row.id) || !ended.includes(send.sessionId ?? sessionOf(send.tab) ?? ''));
  return left.length === sends.length ? sends : left;
}

export function withoutQueued(sends: readonly Send[], waits: (id: string) => boolean): readonly Send[] {
  const left = sends.filter((send) => send.queue !== true || waits(send.row.id));
  return left.length === sends.length ? sends : left;
}

export const queuedIn = (sends: readonly Send[], sessionId: string): GoingRow[] =>
  sends.flatMap(({ queue, row, sessionId: to }) => (queue !== true || to !== sessionId ? [] : [{ uuid: row.id, text: row.kind === 'command' ? row.command : row.text, later: false, sending: true, ...(row.kind === 'command' || row.files === undefined ? {} : { files: row.files.map((file) => file.path.split(/[\\/]/).at(-1)).join(', ') }) }]));

export function sendsIn(sends: readonly Send[], tab: string, sessionId: string | null): readonly SentRow[] {
  const rows = sends.flatMap((send) => (send.queue !== true && send.tab === tab && (send.sessionId === null || send.sessionId === sessionId) ? [send.row] : []));
  return rows.length === 0 ? noSends : rows;
}
