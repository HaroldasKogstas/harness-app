import { useCallback, useMemo, useRef, useState } from 'react';
import type { ServerMessage } from '@harness/protocol';
import type { ListSort } from '@harness/protocol/list-sort';
import { sortRows } from '@harness/protocol/list-sort';
import type { PhoneEntry, PhoneFilesAction, PhoneFilesAnswer, PhoneFilesClientMessage, PhoneStorage, PhoneTransfer } from '@harness/protocol/phone-files';
import { formatSize } from '../../DeleteConfirm.tsx';

export const filesSortList = 'phone-files';

export const filesSort: ListSort = { by: 'name', direction: 'asc' };

export type PhoneFilesLink = {
  transfers: readonly PhoneTransfer[];
  receive(message: ServerMessage): void;
  ask(device: string, action: PhoneFilesAction): Promise<PhoneFilesAnswer>;
  end(transfer: string): void;
};

const lost: PhoneFilesAnswer = { ok: false, fault: 'failed', error: 'The engine server started again. Try again.' };

export function usePhoneFiles(post: (message: PhoneFilesClientMessage) => void): PhoneFilesLink {
  const [transfers, setTransfers] = useState<readonly PhoneTransfer[]>([]);
  const waits = useRef(new Map<number, (answer: PhoneFilesAnswer) => void>());
  const count = useRef(0);
  const sender = useRef(post);
  sender.current = post;
  const receive = useCallback((message: ServerMessage) => {
    if (message.type === 'snapshot') {
      setTransfers([]);
      for (const answer of waits.current.values()) answer(lost);
      waits.current.clear();
    } else if (message.type === 'phone-transfers') setTransfers(message.transfers);
    else if (message.type === 'phone-files') {
      waits.current.get(message.id)?.(message.answer);
      waits.current.delete(message.id);
    }
  }, []);
  const ask = useCallback(
    (device: string, action: PhoneFilesAction) =>
      new Promise<PhoneFilesAnswer>((resolve) => {
        const id = ++count.current;
        waits.current.set(id, resolve);
        sender.current({ type: 'phone-files', id, device, action });
      }),
    [],
  );
  const end = useCallback((transfer: string) => sender.current({ type: 'phone-transfer-end', transfer }), []);
  return useMemo(() => ({ transfers, receive, ask, end }), [transfers, receive, ask, end]);
}

export function sortedEntries(entries: readonly PhoneEntry[], sort: ListSort): PhoneEntry[] {
  const byName = sortRows(entries, filesSort, { name: (entry) => entry.name });
  const sorted = sortRows(byName, sort, { name: (entry) => entry.name, size: (entry) => (entry.folder ? null : entry.size), modified: (entry) => entry.modified });
  return [...sorted.filter((entry) => entry.folder), ...sorted.filter((entry) => !entry.folder)];
}

export type Crumb = { name: string; path: string | null };

export function crumbsOf(phone: string, storages: readonly PhoneStorage[], path: string | null): Crumb[] {
  if (path === null) return [{ name: phone, path: null }];
  const storage = storages.find((item) => path === item.path || path.startsWith(`${item.path}/`));
  const root = storage?.path ?? path.split('/').slice(0, 4).join('/');
  const crumbs: Crumb[] = [{ name: phone, path: null }, { name: storage?.name ?? 'Storage', path: root }];
  let at = root;
  for (const part of path.slice(root.length).split('/').filter(Boolean)) {
    at = `${at}/${part}`;
    crumbs.push({ name: part, path: at });
  }
  return crumbs;
}

export function pickRange(names: readonly string[], from: string | null, to: string): string[] {
  const end = names.indexOf(to);
  const start = from === null ? end : names.indexOf(from);
  if (end < 0) return [];
  return names.slice(Math.min(start < 0 ? end : start, end), Math.max(start, end) + 1);
}

export function transferText(transfer: PhoneTransfer): string {
  const files = transfer.files === 1 ? '' : `${transfer.filesDone} of ${transfer.files} files · `;
  if (transfer.state === 'counting') return 'Counting the files…';
  if (transfer.state === 'running') return `${files}${formatSize(transfer.sizeDone)} of ${formatSize(transfer.size)}${transfer.speed > 0 ? ` · ${formatSize(transfer.speed)}/s` : ''}`;
  if (transfer.state === 'done') return `Done · ${transfer.files === 1 ? '' : `${transfer.files} files · `}${formatSize(transfer.size)}`;
  if (transfer.state === 'stopped') return `Canceled${transfer.filesDone > 0 ? ` · ${transfer.filesDone} of ${transfer.files} files are complete` : ''}`;
  return `Not complete${transfer.files > 0 ? ` · ${transfer.filesDone} of ${transfer.files} files` : ''}`;
}
