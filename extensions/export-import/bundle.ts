import fs from 'node:fs';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import type { ContentBlock, DataPlace, ListedSession, SessionModel } from '@harness/extension-api';
import { renderMarkdown } from './markdown.ts';

export const bundleFormat = 1;

export type BundleEntry = { name: string; file: string; snapshot?: boolean } | { name: string; text: string } | { name: string; base64: string } | { name: string; at: DataPlace };

export type Manifest = {
  format: number;
  sessionId: string;
  name: string | null;
  origin: ListedSession['origin'];
  device: string | null;
  link: ListedSession['link'];
  exportedAt: string;
  engineVersion: string | null;
};

const imageTypes: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp' };

const str = (value: unknown): string => (typeof value === 'string' ? value : '');

async function filesUnder(folder: string, prefix: string): Promise<BundleEntry[]> {
  const entries = await fs.promises.readdir(folder, { withFileTypes: true }).catch(() => []);
  const found: BundleEntry[] = [];
  for (const entry of entries) {
    const full = path.join(folder, entry.name);
    if (entry.isDirectory()) found.push(...(await filesUnder(full, `${prefix}/${entry.name}`)));
    else if (entry.isFile()) found.push({ name: `${prefix}/${entry.name}`, file: full });
  }
  return found;
}

function savedOutputs(model: SessionModel): string[] {
  const saved = new Set<string>();
  for (const line of model.lines) {
    if (typeof line.content === 'string') continue;
    for (const block of line.content ?? []) {
      if (block.type !== 'tool_result') continue;
      const text = typeof block.content === 'string' ? block.content : Array.isArray(block.content) ? (block.content as ContentBlock[]).map((item) => str(item.text)).join('\n') : '';
      const found = /<persisted-output>[\s\S]*?saved to:\s*(.+?)\s*$/m.exec(text)?.[1];
      if (found !== undefined && !['', '.', '..'].includes(path.win32.basename(found))) saved.add(found);
    }
  }
  return [...saved];
}


export type BundleInput = { session: ListedSession; model: SessionModel; source?: { session: ListedSession; copied: ReadonlyArray<{ from: string; name: string }> }; older?: readonly string[]; device: string | null; now: Date };

export async function planBundle({ session, model, source, older = [], device, now }: BundleInput): Promise<BundleEntry[]> {
  const sessionId = session.sessionId;
  const folderOf = (listed: ListedSession): string => path.join(path.dirname(listed.file), listed.sessionId);
  const prefix = `session/${sessionId}`;
  const entries: BundleEntry[] = [{ name: `transcript/${sessionId}.jsonl`, file: session.file, snapshot: true }];
  for (const part of ['subagents', 'tool-results']) entries.push(...(await filesUnder(path.join(folderOf(session), part), `${prefix}/${part}`)));
  const has = (name: string): boolean => entries.some((entry) => entry.name.toLowerCase() === name.toLowerCase());
  for (const file of source?.copied ?? []) {
    const name = `${prefix}/${file.name}`;
    if (!has(name)) entries.push({ name, file: file.from });
  }
  for (const saved of savedOutputs(model)) {
    const base = path.win32.basename(saved);
    const name = `${prefix}/tool-results/${base}`;
    if (has(name)) continue;
    const folders = [folderOf(session), ...(source === undefined ? [] : [folderOf(source.session)]), ...older].map((folder) => path.join(folder, 'tool-results'));
    const own = folders.some((folder) => path.resolve(path.dirname(saved)).toLowerCase() === path.resolve(folder).toLowerCase());
    const found = [...(own ? [saved] : []), ...folders.map((folder) => path.join(folder, base))].find((file) => fs.statSync(file, { throwIfNoEntry: false })?.isFile() === true);
    if (found !== undefined) entries.push({ name, file: found });
  }
  const images: BundleEntry[] = [];
  const markdown = renderMarkdown(model, session, {
    image: (block, index) => {
      const source_ = (block.source ?? {}) as Record<string, unknown>;
      const extension = imageTypes[str(source_.media_type)];
      if (source_.type !== 'base64' || extension === undefined) return `*[Image ${index}]*`;
      const name = `images/${index}.${extension}`;
      images.push(source_.at === undefined ? { name, base64: str(source_.data) } : { name, at: source_.at as DataPlace });
      return `![Image ${index}](${name})`;
    },
  });
  const manifest: Manifest = {
    format: bundleFormat,
    sessionId,
    name: session.name,
    origin: session.origin,
    device: session.device ?? device,
    link: session.link,
    exportedAt: now.toISOString(),
    engineVersion: [...model.lines].reverse().find((line) => line.version !== undefined)?.version ?? null,
  };
  return [{ name: 'manifest.json', text: `${JSON.stringify(manifest, null, 2)}\n` }, ...entries, { name: 'export.md', text: markdown }, ...images];
}

export function writeBundle(target: string, entries: readonly BundleEntry[], progress: (done: number, total: number) => void = () => {}): Promise<void> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./bundle-worker.ts', import.meta.url), { workerData: { target, entries } });
    worker.on('message', (message: { type: 'progress'; done: number; total: number } | { type: 'done' } | { type: 'error'; message: string }) => {
      if (message.type === 'progress') progress(message.done, message.total);
      else if (message.type === 'done') resolve();
      else reject(new Error(message.message));
    });
    worker.on('error', reject);
    worker.on('exit', (code) => {
      if (code !== 0) reject(new Error(`The export stopped with code ${code}. Try again.`));
    });
  });
}
