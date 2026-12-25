import { execFile } from 'node:child_process';
import fs from 'node:fs';
import { systemTool } from '@harness/protocol/config';
import { ComputerName, SharedFolder, sharedFolderLimit, type PcNetwork } from '@harness/protocol/network-paths';
import { callEach } from '../listeners.ts';

export const sharesKey = 'HKLM\\SYSTEM\\CurrentControlSet\\Services\\LanmanServer\\Shares';

const refreshMs = 10 * 60_000;

const fields = 'CATimeout|CSCFlags|MaxUses|Path|Permissions|Remark|ShareName|Type';

export function foldersOf(output: string): SharedFolder[] {
  return output.split(/\r?\n/).flatMap((line) => {
    const value = /^ {4}.+? {4}REG_MULTI_SZ {4}(.*)$/.exec(line)?.[1];
    if (value === undefined) return [];
    const parts = Object.fromEntries(value.split(new RegExp(`\\\\0(?=(?:${fields})=)`)).map((part) => [part.slice(0, part.indexOf('=')), part.slice(part.indexOf('=') + 1)]));
    const folder = SharedFolder.safeParse({ name: parts.ShareName, path: parts.Path });
    return folder.success && parts.Type === '0' ? [folder.data] : [];
  });
}

export const readShares = (): Promise<SharedFolder[]> =>
  new Promise((resolve, reject) => {
    execFile(systemTool('cmd.exe'), ['/d', '/c', 'chcp', '65001', '>nul', '&', systemTool('reg.exe'), 'query', sharesKey], { encoding: 'utf8', windowsHide: true, timeout: 10_000 }, (error, output) => (error === null ? resolve(foldersOf(output)) : reject(error)));
  });

export function readSharesFile(file: string): PcNetwork | null {
  try {
    const { computer, folders } = JSON.parse(fs.readFileSync(file, 'utf8')) as { computer: unknown; folders: unknown[] };
    return { computer: ComputerName.parse(computer), folders: folders.map((folder) => SharedFolder.parse(folder)) };
  } catch {
    return null;
  }
}

export type SharedFolders = { own(): PcNetwork | null; refresh(): Promise<void>; subscribe(listener: () => void): () => void; close(): void };

export function openSharedFolders(options: { read(): Promise<PcNetwork | null>; everyMs?: number }): SharedFolders {
  const listeners = new Set<() => void>();
  let network: PcNetwork | null = null;
  const refresh = async (): Promise<void> => {
    const next = await options.read().catch(() => network);
    if (JSON.stringify(next) === JSON.stringify(network)) return;
    network = next;
    callEach(listeners, []);
  };
  const timer = setInterval(() => void refresh(), options.everyMs ?? refreshMs);
  timer.unref();
  return {
    own: () => network,
    refresh,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    close: () => clearInterval(timer),
  };
}

export function systemShares(hostName: string): () => Promise<PcNetwork | null> {
  const computer = ComputerName.safeParse(hostName.toLowerCase());
  return async () => (computer.success ? { computer: computer.data, folders: (await readShares()).slice(0, sharedFolderLimit) } : null);
}
