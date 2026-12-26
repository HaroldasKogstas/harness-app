import { isNetworkPath } from '@harness/protocol/network-paths';
import type { MenuItem } from './sessionMenu.ts';

export type FileMenuTarget = { path: string; image: boolean; preview: boolean; sessionId: string | null; folder: string | null; isFolder?: boolean; line?: number };

export type FileMenuRun = {
  copyImage(path: string): Promise<string | null> | null;
  saveImage(path: string): Promise<string | null> | null;
  saveFile(sessionId: string, path: string): Promise<string | null> | null;
  open(path: string): Promise<string | null> | null;
  editor(path: string, line: number | null): Promise<string | null> | null;
  attach(sessionId: string, path: string): void;
  copy(text: string): void;
  copyFile(path: string): Promise<string | null> | null;
  show(path: string): Promise<string | null> | null;
};

const partsOf = (target: string): string[] => target.split(/[\\/]+/).filter((part) => part !== '');

export function relativePath(target: string, folder: string | null): string | null {
  if (folder === null) return null;
  const from = partsOf(folder);
  const to = partsOf(target);
  if (from[0]?.toLowerCase() !== to[0]?.toLowerCase()) return null;
  let same = 0;
  while (same < from.length && same < to.length && from[same]?.toLowerCase() === to[same]?.toLowerCase()) same++;
  return [...from.slice(same).map(() => '..'), ...to.slice(same)].join('\\') || '.';
}

export function fileMenuGroups(target: FileMenuTarget, run: FileMenuRun, home: string | null = null, opens = home === null): MenuItem[][] {
  const relative = relativePath(target.path, target.folder);
  const name = partsOf(target.path).at(-1) ?? target.path;
  const far = home !== null || isNetworkPath(target.path);
  const image: MenuItem[] = [
    { id: 'file.copy-image', label: 'Copy image', run: () => run.copyImage(target.path) },
    { id: 'file.save-image', label: 'Save image', run: () => run.saveImage(target.path) },
  ];
  const context: MenuItem[] = [
    { id: 'file.attach', label: 'Attach as context', ...(target.sessionId === null ? { off: 'No Session to attach it to' } : {}), run: () => (target.sessionId !== null && run.attach(target.sessionId, target.path), null) },
    {
      id: 'file.copy',
      label: 'Copy',
      clickRuns: true,
      run: () => (far ? (run.copy(target.path), null) : run.copyFile(target.path)),
      items: [
        ...(!far ? [{ id: 'file.copy-file', label: target.isFolder === true ? 'Folder' : 'File', run: () => run.copyFile(target.path) }] : []),
        { id: 'file.copy-path', label: 'Absolute path', run: () => (run.copy(target.path), null) },
        { id: 'file.copy-relative', label: 'Relative path', ...(relative === null ? { off: 'The file is on another drive than the Session folder' } : {}), run: () => (relative !== null && run.copy(relative), null) },
        { id: 'file.copy-name', label: 'File name', run: () => (run.copy(name), null) },
      ],
    },
  ];
  const open: MenuItem[] = [
    {
      id: 'file.open-in',
      label: 'Open in',
      run: () => null,
      items: [
        { id: 'file.open', label: 'Default app', run: () => run.open(target.path) },
        ...(target.isFolder === true ? [] : [{ id: 'file.editor', label: 'Rider', run: () => run.editor(target.path, target.line ?? null) }]),
      ],
    },
  ];
  const save: MenuItem[] = target.sessionId === null || target.isFolder === true ? [] : [{ id: 'file.save', label: 'Save file', run: () => run.saveFile(target.sessionId ?? '', target.path) }];
  const top = target.preview ? image : home === null ? [] : save;
  if (home !== null && !opens) return [top, context, [{ id: 'file.home', label: `Opens only on ${home}`, off: `The file is on ${home}. Only ${home} can open it in a program.`, run: () => null }]];
  const show: MenuItem[] = [{ id: 'file.explorer', label: 'Show in Explorer', run: () => run.show(target.path) }];
  return [top, context, open, show].filter((group) => group.length > 0);
}
