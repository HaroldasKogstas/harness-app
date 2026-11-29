import type { DatabaseSync } from 'node:sqlite';
import { TranscriptView } from '@harness/protocol/settings';
import type { ChatScrolls, ChatViews } from './chats.ts';

export function createChatScrolls(db: DatabaseSync): ChatScrolls {
  const select = db.prepare('SELECT row, offset FROM chat_scroll WHERE session_id = ?');
  const upsert = db.prepare('INSERT INTO chat_scroll (session_id, row, offset) VALUES (?, ?, ?) ON CONFLICT (session_id) DO UPDATE SET row = excluded.row, offset = excluded.offset');
  const remove = db.prepare('DELETE FROM chat_scroll WHERE session_id = ?');
  return {
    get(sessionId) {
      const row = select.get(sessionId);
      return row === undefined ? null : { row: String(row.row), offset: Number(row.offset) };
    },
    set(sessionId, scroll) {
      if (scroll === null) remove.run(sessionId);
      else upsert.run(sessionId, scroll.row, Math.round(scroll.offset));
    },
  };
}

export function createChatViews(db: DatabaseSync): ChatViews {
  const select = db.prepare('SELECT view FROM chat_views WHERE session_id = ?');
  const upsert = db.prepare('INSERT INTO chat_views (session_id, view) VALUES (?, ?) ON CONFLICT (session_id) DO UPDATE SET view = excluded.view');
  return {
    get(sessionId) {
      const parsed = TranscriptView.safeParse(select.get(sessionId)?.view);
      return parsed.success ? parsed.data : null;
    },
    set(sessionId, view) {
      upsert.run(sessionId, view);
    },
  };
}
