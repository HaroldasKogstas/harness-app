import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import type { RewindFilesResult } from '@anthropic-ai/claude-agent-sdk/core';
import type { SessionModel, TranscriptEvent } from '@harness/extension-api';
import type { RewindTarget } from '@harness/protocol/sessions';
import { withoutReminders } from './prompts/merge.ts';
import { changedLines, obj, textsOf } from './usage/rows.ts';

const fileTools = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);

export function rewindTargets(model: SessionModel): RewindTarget[] {
  const byUuid = new Map(model.lines.map((line) => [line.uuid, line]));
  const main = model.mainLine;
  const targets: RewindTarget[] = [];
  main.forEach((uuid, index) => {
    const line = byUuid.get(uuid);
    if (line?.kind !== 'prompt' || line.forkedFrom !== undefined) return;
    const files = new Map<string, { added: number; removed: number }>();
    for (const later of main.slice(index + 1)) {
      const result = byUuid.get(later);
      const toolUseResult = obj(result?.toolUseResult);
      if (result?.kind !== 'tool-result' || !fileTools.has(result.toolName ?? '') || toolUseResult === undefined || typeof toolUseResult.filePath !== 'string') continue;
      const [added, removed] = changedLines(toolUseResult);
      const known = files.get(toolUseResult.filePath) ?? { added: 0, removed: 0 };
      files.set(toolUseResult.filePath, { added: known.added + added, removed: known.removed + removed });
    }
    targets.push({
      uuid,
      text: withoutReminders(textsOf(line.content).join('\n')),
      time: line.timestamp ?? null,
      point: line.parent,
      files: [...files].map(([path, counts]) => ({ path, ...counts })),
    });
  });
  return targets.reverse();
}

export function restoredText({ filesChanged = [], skippedLinks = 0 }: Pick<RewindFilesResult, 'filesChanged' | 'skippedLinks'>): string {
  const [first] = filesChanged;
  const done = first === undefined ? 'No file changed.' : filesChanged.length === 1 ? `Restored ${path.basename(first)}.` : `Restored ${filesChanged.length} files.`;
  if (skippedLinks > 0) return `${done} ${skippedLinks === 1 ? '1 file stays as it is, because Claude Code has no safe copy of it' : `${skippedLinks} files stay as they are, because Claude Code has no safe copy of them`}.`;
  return first === undefined ? `${done} Each file has its text from before this Prompt already.` : done;
}

export type RewindPoints = {
  get(sessionId: string): string | undefined;
  set(sessionId: string, point: string): void;
  close(): void;
};

export function openRewindPoints(options: { db: DatabaseSync; transcripts: { subscribe(listener: (event: TranscriptEvent) => void): () => void }; now?: () => number }): RewindPoints {
  const { db } = options;
  const now = options.now ?? Date.now;
  const select = db.prepare('SELECT point, at FROM rewind_points WHERE session_id = ?');
  const upsert = db.prepare('INSERT INTO rewind_points (session_id, point, at) VALUES (?, ?, ?) ON CONFLICT (session_id) DO UPDATE SET point = excluded.point, at = excluded.at');
  const remove = db.prepare('DELETE FROM rewind_points WHERE session_id = ?');
  const unsubscribe = options.transcripts.subscribe((event) => {
    if (event.type !== 'lines' || event.file.kind !== 'transcript') return;
    const row = select.get(event.file.sessionId) as { at: number } | undefined;
    if (row === undefined) return;
    if (event.lines.some((line) => line.kind === 'prompt' && line.isSidechain !== true && Date.parse(line.timestamp ?? '') >= row.at)) remove.run(event.file.sessionId);
  });
  return {
    get: (sessionId) => (select.get(sessionId) as { point: string } | undefined)?.point,
    set: (sessionId, point) => void upsert.run(sessionId, point, now()),
    close: unsubscribe,
  };
}
