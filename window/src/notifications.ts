import { createHash } from 'node:crypto';
import fs from 'node:fs';

export type ShownNotification = { show(): void; close(): void; on(event: 'click', listener: () => void): unknown };

export type NotificationOptions = { title: string; body: string; silent: true; id: string; groupId: string; toastXml: string };

export type NotificationsOptions = { make(options: NotificationOptions): ShownNotification; onClick(id: string): void; devFile: string | null };

export type Notice = { id: string; title: string; body: string };

const entities: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' };

const idLimit = 64;

const shortId = (id: string): string => (id.length <= idLimit ? id : createHash('sha256').update(id).digest('base64url'));

const escapeXml = (text: string): string => text.replace(/[&<>"']/g, (char) => entities[char] ?? char);

function toastXml(notice: Notice): string {
  return `<toast launch="${escapeXml(notice.id)}"><visual><binding template="ToastGeneric"><text>${escapeXml(notice.title)}</text><text>${escapeXml(notice.body)}</text></binding></visual><audio silent="true"/></toast>`;
}

export function activate(details: { arguments: string }, open: (id: string) => void, show: () => void): void {
  if (details.arguments === '') show();
  else open(details.arguments);
}

export function createNotifications(options: NotificationsOptions): { show(notice: Notice): void; close(id: string): void } {
  const shown = new Map<string, ShownNotification>();
  const dev = (line: Record<string, unknown>): void => {
    if (options.devFile !== null) fs.appendFileSync(options.devFile, `${JSON.stringify(line)}\n`);
  };
  return {
    show(notice) {
      if (options.devFile !== null) return dev({ action: 'show', ...notice });
      shown.get(notice.id)?.close();
      const made = options.make({ title: notice.title, body: notice.body, silent: true, id: shortId(notice.id), groupId: 'harness', toastXml: toastXml(notice) });
      made.on('click', () => {
        if (shown.get(notice.id) === made) shown.delete(notice.id);
        options.onClick(notice.id);
      });
      shown.set(notice.id, made);
      made.show();
    },
    close(id) {
      if (options.devFile !== null) return dev({ action: 'close', id });
      shown.get(id)?.close();
      shown.delete(id);
    },
  };
}
