import path from 'node:path';
import type { TranscriptLine } from '@harness/extension-api';
import type { ChatFile, ChatLinkTarget } from '@harness/protocol/chat';
import { isRemotePath } from '@harness/protocol/executables';
import { sentFiles } from '@harness/protocol/tools';
import type { NetworkFiles } from '../devices/network-files.ts';
import { heldTargets, localPathOf, namedTarget, networkRefOf, refsOf, repoOf, statOf, targetsOf, type FileRef, type RefTarget } from './file-refs.ts';
import { imageSizeOf, type ImageSize } from './image-size.ts';

const imageTypes = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp', '.avif']);
const checksMax = 64;
const fileTools = new Set(['Read', 'Write', 'Edit', 'MultiEdit', 'NotebookEdit']);
const sizes = new Map<string, ImageSize | null>();

export { isRemotePath, localPathOf };

export const isImagePath = (target: string): boolean => imageTypes.has(path.win32.extname(target).toLowerCase());

export type NetworkPlaces = Pick<NetworkFiles, 'home' | 'peer' | 'names'>;

const blocksOf = (line: TranscriptLine): ReadonlyArray<Record<string, unknown>> => (Array.isArray(line.content) ? (line.content as ReadonlyArray<Record<string, unknown>>) : []);

const record = (value: unknown): Record<string, unknown> => (value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {});

function sizeOf(file: string, mtime: number): ImageSize | null {
  const key = `${file.toLowerCase()}|${mtime}`;
  if (!sizes.has(key)) {
    if (sizes.size >= 2000) sizes.clear();
    sizes.set(key, imageSizeOf(file));
  }
  return sizes.get(key) ?? null;
}

export type Touched = Map<string, Array<{ path: string; at: number }>>;

export function touchedFilesOf(lines: readonly TranscriptLine[], folder: string | null): Touched {
  const touched: Touched = new Map();
  lines.forEach((line, at) => {
    if (line.kind !== 'reply') return;
    for (const block of blocksOf(line)) {
      if (block.type !== 'tool_use' || typeof block.name !== 'string' || !fileTools.has(block.name)) continue;
      const input = record(block.input);
      const named = typeof input.file_path === 'string' ? input.file_path : typeof input.notebook_path === 'string' ? input.notebook_path : null;
      const file = named === null ? null : localPathOf(named, folder);
      if (file === null) continue;
      const name = path.win32.basename(file).toLowerCase();
      touched.set(name, [...(touched.get(name) ?? []), { path: file, at }]);
    }
  });
  return touched;
}

export type WorkFolder = { path: string; at: number };

export function workFoldersOf(touched: Touched): WorkFolder[] {
  const first = new Map<string, WorkFolder>();
  for (const item of [...touched.values()].flat()) {
    const root = repoOf(path.win32.dirname(item.path));
    if (root === null) continue;
    const kept = first.get(root.toLowerCase());
    if (kept === undefined || item.at < kept.at) first.set(root.toLowerCase(), { path: root, at: item.at });
  }
  return [...first.values()];
}

function onlyFound(targets: readonly RefTarget[]): RefTarget | undefined {
  const found = targets.filter((target) => statOf(target.path) !== null);
  return found.length === 1 ? found[0] : undefined;
}

export function turnFilesOf(lines: readonly TranscriptLine[], replyLines: ReadonlySet<string>, folder: string | null, extra: readonly string[] = [], touched: (name: string) => readonly string[] = () => [], work: readonly string[] = [], network?: NetworkPlaces): { files: ChatFile[]; links: Record<string, ChatLinkTarget> } {
  const files: ChatFile[] = [];
  const links: Record<string, ChatLinkTarget> = {};
  const folders = [folder, ...extra];
  const far = work.filter((root) => !folders.some((item) => item?.toLowerCase() === root.toLowerCase()));
  const add = (file: string, caption: string | null, image: boolean): void => {
    if (files.some((item) => item.path.toLowerCase() === file.toLowerCase())) return;
    const stat = statOf(file);
    const found = stat === null || stat.folder ? null : stat;
    const size = found !== null && image ? sizeOf(file, found.mtime) : null;
    files.push({ path: file, name: path.win32.basename(file), image, caption, size: found?.size ?? null, mtime: found?.mtime ?? null, exists: found !== null, ...(size === null ? {} : size) });
  };
  const link = (target: RefTarget): ChatLinkTarget => {
    const found = statOf(target.path);
    return { path: target.path, exists: found !== null, ...(found?.folder === true ? { folder: true } : {}), ...(target.line === null ? {} : { line: target.line }) };
  };
  for (const line of lines) {
    if (line.kind !== 'reply') continue;
    for (const block of blocksOf(line)) {
      if (block.type === 'tool_use' && block.name === 'SendUserFile') {
        const input = record(block.input);
        const caption = typeof input.caption === 'string' && input.caption.trim() !== '' ? input.caption.trim() : null;
        for (const sent of sentFiles(input)) {
          const file = localPathOf(sent, folder);
          if (file !== null) add(file, caption, isImagePath(file));
        }
      }
      if (block.type !== 'text' || typeof block.text !== 'string') continue;
      let checks = 0;
      const held: string[] = [];
      const open: FileRef[] = [];
      const show = (ref: FileRef, target: RefTarget): ChatLinkTarget => {
        const shown = link(target);
        links[ref.key] = shown;
        if (replyLines.has(line.uuid) && isImagePath(target.path) && shown.folder !== true && (ref.via === 'link' || shown.exists)) add(target.path, null, true);
        return shown;
      };
      for (const ref of refsOf(block.text)) {
        const kept = links[ref.key];
        if (kept !== undefined) {
          if (kept.folder === true) held.push(kept.path);
          continue;
        }
        if (ref.via !== 'link' && checks >= checksMax) continue;
        const shared = networkRefOf(ref.key);
        if (shared !== null) {
          const own = network?.home(shared.path) ?? null;
          if (own !== null) checks++;
          if (own !== null) show(ref, { path: own, line: shared.line });
          else if (network?.peer(shared.path) != null) links[ref.key] = { path: path.win32.normalize(shared.path), exists: true, ...(shared.line === null ? {} : { line: shared.line }) };
          continue;
        }
        const targets = ref.via === 'name' ? [] : targetsOf(ref.key, folders);
        if (ref.via !== 'link') checks += targets.length;
        const hit = targets.find((target) => statOf(target.path) !== null);
        const named = hit === undefined && (ref.via === 'code' || ref.via === 'name') ? namedTarget(ref.key, touched) : null;
        if (named !== null) checks++;
        const near = hit ?? (named !== null && statOf(named.path) !== null ? named : undefined);
        const others = near !== undefined || ref.via === 'name' || far.length === 0 ? [] : targetsOf(ref.key, far).filter((item) => !targets.some((tried) => tried.path === item.path));
        if (ref.via !== 'link') checks += others.length;
        const target = near ?? onlyFound(others) ?? (ref.via === 'link' ? targets[0] : undefined);
        if (target === undefined) {
          if (ref.via === 'code' || ref.via === 'name') open.push(ref);
        } else if (show(ref, target).folder === true) {
          held.push(target.path);
        }
      }
      for (const ref of open) {
        if (checks >= checksMax) break;
        const targets = heldTargets(ref.key, held);
        checks += targets.length;
        const target = onlyFound(targets);
        if (target !== undefined) show(ref, target);
      }
    }
  }
  return { files, links };
}

export function sessionFilesOf(lines: readonly TranscriptLine[], folder: string | null, extra: readonly string[] = [], network?: NetworkPlaces): Set<string> {
  const files = new Set<string>();
  const all = touchedFilesOf(lines, folder);
  const touched = (name: string): string[] => (all.get(name) ?? []).map((item) => item.path);
  const bases = [folder, ...extra, ...workFoldersOf(all).map((item) => item.path)];
  for (const line of lines) {
    if (line.kind !== 'reply') continue;
    for (const block of blocksOf(line)) {
      if (block.type === 'tool_use' && block.name === 'SendUserFile') {
        for (const sent of sentFiles(record(block.input))) {
          const file = localPathOf(sent, folder);
          if (file !== null) files.add(file.toLowerCase());
        }
      }
      if (block.type !== 'text' || typeof block.text !== 'string') continue;
      const refs = refsOf(block.text);
      const held: string[] = [];
      for (const ref of refs) {
        const own = network?.home(networkRefOf(ref.key)?.path ?? '') ?? null;
        if (own !== null) files.add(own.toLowerCase());
        for (const target of ref.via === 'name' ? [] : targetsOf(ref.key, bases)) {
          files.add(target.path.toLowerCase());
          held.push(target.path);
        }
        const named = ref.via === 'code' || ref.via === 'name' ? namedTarget(ref.key, touched) : null;
        if (named !== null) files.add(named.path.toLowerCase());
      }
      for (const ref of refs) {
        if (ref.via !== 'code' && ref.via !== 'name') continue;
        for (const target of heldTargets(ref.key, held)) files.add(target.path.toLowerCase());
      }
    }
  }
  return files;
}
