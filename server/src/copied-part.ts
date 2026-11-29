import fs from 'node:fs';
import path from 'node:path';
import type { ContentBlock, ListedSession, SessionModel } from '@harness/extension-api';

export type CopiedFile = { from: string; name: string };

const str = (value: unknown): string => (typeof value === 'string' ? value : '');

const isFile = (file: string): boolean => fs.statSync(file, { throwIfNoEntry: false })?.isFile() === true;

const blocksOf = (model: SessionModel): ContentBlock[] => model.lines.flatMap((line) => (typeof line.content === 'string' ? [] : [...(line.content ?? [])]));

export function savedOutputs(model: SessionModel): string[] {
  const saved = new Set<string>();
  for (const block of blocksOf(model)) {
    if (block.type !== 'tool_result') continue;
    const text = typeof block.content === 'string' ? block.content : Array.isArray(block.content) ? (block.content as ContentBlock[]).map((item) => str(item.text)).join('\n') : '';
    const found = /<persisted-output>[\s\S]*?saved to:\s*(.+?)\s*$/m.exec(text)?.[1];
    if (found !== undefined && !['', '.', '..'].includes(path.win32.basename(found))) saved.add(found);
  }
  return [...saved];
}

export const sessionFolderOf = (session: Pick<ListedSession, 'file' | 'sessionId'>): string => path.join(path.dirname(session.file), session.sessionId);

export function copiedPart(fork: SessionModel, source: SessionModel & { folders: readonly string[] }): CopiedFile[] {
  const calls = new Set(blocksOf(fork).flatMap((block) => (block.type === 'tool_use' ? [str(block.id)] : [])));
  const files: CopiedFile[] = [];
  for (const subagent of source.subagents) {
    if (subagent.toolUseId === null || !calls.has(subagent.toolUseId)) continue;
    for (const file of [subagent.file, path.join(path.dirname(subagent.file), `agent-${subagent.agentId}.meta.json`)]) {
      if (fs.existsSync(file)) files.push({ from: file, name: `subagents/${path.basename(file)}` });
    }
  }
  for (const saved of savedOutputs(fork)) {
    const base = path.win32.basename(saved);
    const file = source.folders.map((folder) => path.join(folder, 'tool-results', base)).find(isFile);
    if (file !== undefined) files.push({ from: file, name: `tool-results/${base}` });
  }
  return files;
}

export async function copiedPartOf(
  sessions: { get(sessionId: string): ListedSession | undefined; olderFiles(sessionId: string): readonly string[] },
  read: (file: string, options?: { subagentFolders?: string[] }) => Promise<SessionModel>,
  forkId: string,
  sourceId?: string,
): Promise<CopiedFile[]> {
  const fork = sessions.get(forkId);
  const source = sessions.get(sourceId ?? (fork?.link?.kind === 'fork' ? fork.link.source : ''));
  if (fork === undefined || source === undefined) return [];
  const older = sessions.olderFiles(source.sessionId).map((file) => file.replace(/\.jsonl$/, ''));
  return copiedPart(await read(fork.file), { ...(await read(source.file, { subagentFolders: older.map((folder) => path.join(folder, 'subagents')) })), folders: [sessionFolderOf(source), ...older] });
}
