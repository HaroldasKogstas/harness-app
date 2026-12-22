import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileKind, type DraftPart, type FilePart } from '@harness/protocol/draft';

const mimes: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.bmp': 'image/bmp',
  '.avif': 'image/avif',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.flac': 'audio/flac',
  '.pdf': 'application/pdf',
  '.md': 'text/markdown',
  '.txt': 'text/plain',
  '.json': 'application/json',
};

export const mimeOf = (file: string): string => mimes[path.extname(file).toLowerCase()] ?? 'application/octet-stream';

const folderOf = (owner: string): string => (owner.startsWith('tab:') ? `new-${owner.slice(4)}` : owner);

const folderName = /^[A-Za-z0-9_-]{1,200}$/;

const inside = (folder: string, file: string): boolean => {
  const relative = path.relative(folder, file);
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
};

export type Attachments = {
  save(owner: string, name: string, mime: string, data: Buffer): FilePart;
  fromPath(owner: string, source: string, projectFolders: readonly string[]): Promise<FilePart>;
  move(fromOwner: string, sessionId: string, parts: readonly DraftPart[]): DraftPart[];
  relocate(fromOwner: string, sessionId: string, parts: readonly DraftPart[]): DraftPart[];
  sweep(named: (file: string) => boolean): void;
  servable(file: string): boolean;
};

const attachErrors: Record<string, string> = { ENOENT: 'the file is gone', EACCES: 'Windows refused the access', EPERM: 'Windows refused the access', EBUSY: 'another program uses the file', ENOSPC: 'the disk is full', ENAMETOOLONG: 'the name is too long' };

export function attachError(error: unknown): string {
  const code = error instanceof Error && 'code' in error ? String(error.code) : '';
  return attachErrors[code] ?? (error instanceof Error ? error.message : String(error));
}

export function createAttachments(dataDir: string): Attachments {
  const root = path.join(dataDir, 'attachments');
  const place = (owner: string, name: string): string => {
    if (!folderName.test(folderOf(owner))) throw new Error('The owner of the attachment has a wrong form.');
    const folder = path.join(root, folderOf(owner));
    fs.mkdirSync(folder, { recursive: true });
    return path.join(folder, `${randomBytes(4).toString('hex')}-${path.basename(name).replace(/[<>:"/\|?*]/g, '_')}`);
  };
  const relocate = (fromOwner: string, sessionId: string, parts: readonly DraftPart[]): DraftPart[] => {
    const from = path.join(root, folderOf(fromOwner));
    const to = path.join(root, sessionId);
    return parts.map((part) => (part.kind === 'file' && inside(from, part.path) ? { ...part, path: path.join(to, path.relative(from, part.path)) } : part));
  };
  return {
    save(owner, name, mime, data) {
      const file = place(owner, name);
      fs.writeFileSync(file, data);
      return { kind: 'file', text: '', name: path.basename(name), path: file, size: data.length, mime };
    },
    async fromPath(owner, source, projectFolders) {
      const mime = mimeOf(source);
      const { size, folder } = await fs.promises.stat(source).then((found) => ({ size: found.size, folder: found.isDirectory() }));
      if (folder) return { kind: 'file', text: '', name: path.basename(source), path: source, size: 0, mime: 'application/octet-stream' };
      if (fileKind({ mime }) === 'other' && projectFolders.some((folder) => inside(folder, source))) return { kind: 'file', text: '', name: path.basename(source), path: source, size, mime };
      const file = place(owner, path.basename(source));
      await fs.promises.copyFile(source, file);
      return { kind: 'file', text: '', name: path.basename(source), path: file, size, mime };
    },
    move(fromOwner, sessionId, parts) {
      const from = path.join(root, folderOf(fromOwner));
      if (!fs.existsSync(from)) return [...parts];
      const to = path.join(root, sessionId);
      fs.mkdirSync(to, { recursive: true });
      for (const name of fs.readdirSync(from)) fs.renameSync(path.join(from, name), path.join(to, name));
      fs.rmSync(from, { recursive: true, force: true });
      return relocate(fromOwner, sessionId, parts);
    },
    relocate,
    sweep(named) {
      if (!fs.existsSync(root)) return;
      for (const folder of fs.readdirSync(root)) {
        const full = path.join(root, folder);
        for (const name of fs.readdirSync(full)) if (!named(path.join(full, name))) fs.rmSync(path.join(full, name), { force: true });
        if (fs.readdirSync(full).length === 0) fs.rmSync(full, { recursive: true, force: true });
      }
    },
    servable: (file) => inside(root, path.resolve(file)),
  };
}
