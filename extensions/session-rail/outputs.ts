import path from 'node:path';
import { sentFiles, type TranscriptLine } from '@harness/extension-api';

export type Output = { path: string; name: string; folder: string; exists: boolean };

const shownInRepo = new Set(['md', 'txt', 'pdf', 'docx', 'xlsx', 'pptx', 'csv', 'tsv', 'html', 'png', 'jpg', 'gif', 'webp', 'mp4', 'mov', 'webm', 'mp3', 'wav', 'zip']);

const linked = /\]\((?:file:\/\/\/)?([A-Za-z]:[\\/][^)\s]+)\)/g;

const strings = (value: unknown): string[] => (typeof value === 'string' ? [value] : []);

function decoded(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

function filesOf(line: TranscriptLine): string[] {
  if (line.type !== 'assistant' || !Array.isArray(line.content)) return [];
  return line.content.flatMap((block) => {
    const input = (block.input ?? {}) as Record<string, unknown>;
    if (block.type === 'tool_use' && block.name === 'Write') return strings(input.file_path);
    if (block.type === 'tool_use' && block.name === 'SendUserFile') return sentFiles(input);
    if (block.type === 'text' && typeof block.text === 'string') return [...block.text.matchAll(linked)].map((match) => decoded(match[1] ?? '').replaceAll('/', '\\'));
    return [];
  });
}

const inside = (file: string, folder: string): boolean => {
  const relative = path.win32.relative(folder.toLowerCase(), file.toLowerCase());
  return relative !== '' && !relative.startsWith('..') && !path.win32.isAbsolute(relative);
};

function folderOf(file: string, root: string | null): string {
  const folder = path.win32.dirname(file);
  if (root === null || !inside(file, root)) return folder;
  return path.win32.relative(root, folder);
}

export function outputsOf(lines: readonly TranscriptLine[], options: { gitRoot: string | null; root?: string | null; exists(file: string): boolean }): Output[] {
  const order: string[] = [];
  for (const line of lines) {
    for (const file of filesOf(line).map((item) => item.replaceAll('/', '\\'))) {
      const at = order.findIndex((item) => item.toLowerCase() === file.toLowerCase());
      if (at >= 0) order.splice(at, 1);
      order.push(file);
    }
  }
  return order
    .reverse()
    .filter((file) => options.gitRoot === null || !inside(file, options.gitRoot) || shownInRepo.has(path.win32.extname(file).slice(1).toLowerCase()))
    .slice(0, 50)
    .map((file) => ({ path: file, name: path.win32.basename(file), folder: folderOf(file, options.root ?? null), exists: options.exists(file) }));
}
