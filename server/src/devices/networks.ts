import { execFile } from 'node:child_process';
import fs from 'node:fs';
import { z } from 'zod';
import { systemTool } from '@harness/protocol/config';
import { MappedDrive, type Networks } from '@harness/protocol/network-paths';
import { callEach } from '../listeners.ts';
import { provenName, type NetworkPeer } from './network-files.ts';
import type { SharedFolders } from './shared-folders.ts';

export const drivesKey = 'HKCU\\Network';

const freshMs = 2_000;

export function drivesOf(output: string): MappedDrive[] {
  let letter = '';
  return output.split(/\r?\n/).flatMap((line) => {
    if (line.startsWith('HKEY_')) letter = /\\Network\\([a-z])$/i.exec(line.trim())?.[1]?.toUpperCase() ?? '';
    const target = /^ {4}RemotePath {4}REG_(?:EXPAND_)?SZ {4}(.*)$/i.exec(line)?.[1];
    const drive = MappedDrive.safeParse({ letter, target });
    return drive.success ? [drive.data] : [];
  });
}

export const readDrives = (): Promise<MappedDrive[]> =>
  new Promise((resolve) => {
    execFile(systemTool('cmd.exe'), ['/d', '/c', 'chcp', '65001', '>nul', '&', systemTool('reg.exe'), 'query', drivesKey, '/s', '/v', 'RemotePath'], { encoding: 'utf8', windowsHide: true, timeout: 10_000 }, (error, output) => resolve(error === null ? drivesOf(output) : []));
  });

export function readDrivesFile(file: string): MappedDrive[] {
  try {
    return MappedDrive.array().parse(JSON.parse(fs.readFileSync(file, 'utf8')));
  } catch {
    return [];
  }
}

export type TailnetNames = { host: string | null; addresses: readonly string[] };

export function readNamesFile(file: string): TailnetNames[] {
  try {
    return z.array(z.object({ host: z.string(), addresses: z.array(z.string()) })).parse(JSON.parse(fs.readFileSync(file, 'utf8')));
  } catch {
    return [];
  }
}

export type NetworkView = { all(): Networks; refresh(): Promise<void>; subscribe(listener: () => void): () => void };

export function openNetworks(options: { shares: Pick<SharedFolders, 'own' | 'subscribe'>; read(): Promise<MappedDrive[]>; peers(): readonly NetworkPeer[]; onPeers(listener: () => void): () => void; tailnet?(): Promise<readonly TailnetNames[]>; proven?: typeof provenName; now?: () => number }): NetworkView {
  const proven = options.proven ?? provenName;
  const now = options.now ?? Date.now;
  const listeners = new Set<() => void>();
  let drives: MappedDrive[] = [];
  let readAt = Number.NEGATIVE_INFINITY;
  let nodes: readonly TailnetNames[] = [];
  const namesOf = (origin: string | null): string[] => {
    const host = origin === null ? null : new URL(origin).hostname.toLowerCase();
    return host === null ? [] : [host, ...nodes.flatMap((node) => (node.host === host ? node.addresses : []))];
  };
  const all = (): Networks => {
    const own = options.shares.own();
    return { own, drives, pcs: options.peers().flatMap(({ device, network, origin }) => (network.computer !== own?.computer && proven(network.computer, origin) ? [{ device, network, names: namesOf(origin) }] : [])) };
  };
  let told = JSON.stringify(all());
  const check = (): void => {
    const next = JSON.stringify(all());
    if (next === told) return;
    told = next;
    callEach(listeners, []);
    void learn();
  };
  async function learn(): Promise<void> {
    if (options.tailnet === undefined || all().pcs.every(({ names }) => (names?.length ?? 0) > 1)) return;
    nodes = await options.tailnet().catch(() => nodes);
    check();
  }
  options.shares.subscribe(check);
  options.onPeers(check);
  return {
    all,
    async refresh() {
      if (now() - readAt < freshMs) return;
      readAt = now();
      drives = await options.read();
      check();
      await learn();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
