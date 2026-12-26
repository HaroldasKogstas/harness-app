import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Channels } from './channel.ts';

export type FileCopy = { path: string } | { error: string };

export type FileCopies = { get(device: { id: string; name: string }, session: string, file: string): Promise<FileCopy> };

const keepMs = 7 * 24 * 60 * 60_000;

const sizeMax = 50 * 1024 * 1024;

const reasons = (name: string): Readonly<Record<number, string>> => ({
  403: `${name} keeps this file closed for other Devices.`,
  404: `${name} does not share this folder with this PC, and the Session has no such file.`,
  413: `${name} does not share this folder with this PC, and a file over 50 MB does not open as a copy.`,
});

export function createFileCopies(options: { folder: string; file: Channels['file']; now?: () => number }): FileCopies {
  const now = options.now ?? Date.now;
  async function removeOld(): Promise<void> {
    for (const name of await fs.promises.readdir(options.folder).catch(() => [])) {
      const folder = path.join(options.folder, name);
      const stat = await fs.promises.stat(folder).catch(() => null);
      if (stat !== null && stat.mtimeMs + keepMs < now()) await fs.promises.rm(folder, { recursive: true, force: true }).catch(() => {});
    }
  }
  return {
    async get(device, session, file) {
      const answer = await options.file(device.id, `/chat-file?${new URLSearchParams({ session, path: file }).toString()}`, sizeMax).catch((fault: Error) => fault);
      if (answer instanceof Error) return { error: answer.message };
      if (answer.body === null) return { error: reasons(device.name)[answer.status === 200 ? 413 : answer.status] ?? `${device.name} did not give the file. Try again.` };
      const folder = path.join(options.folder, createHash('sha256').update(`${device.id}\n${file.toLowerCase()}\n`).update(answer.body).digest('hex').slice(0, 16));
      const copy = path.join(folder, path.win32.basename(file));
      await removeOld();
      await fs.promises.mkdir(folder, { recursive: true });
      await fs.promises.writeFile(copy, answer.body, { flag: 'wx', mode: 0o444 }).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== 'EEXIST') throw error;
      });
      return { path: copy };
    },
  };
}
