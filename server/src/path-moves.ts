import fs from 'node:fs';
import path from 'node:path';
import { isRemotePath } from '@harness/protocol/executables';
import { pathSpansOf, type PathSpan } from '@harness/protocol/file-refs';
import { homeOf, restIn, seenFrom, sharedPathOf, type FolderHome, type Networks, type PathMove, type PathMoves, type PathPlace, type PathStay, type PcNetwork } from '@harness/protocol/network-paths';
import { targetsOf } from './chat/file-refs.ts';
import type { Channel, Channels } from './devices/channel.ts';
import type { NetworkFiles } from './devices/network-files.ts';

export type PathLook = 'file' | 'folder' | 'none' | 'unknown';

export type PathLooks = {
  networks(): Networks;
  full(device: string | null, text: string): string | null;
  look(device: string | null, file: string): Promise<PathLook>;
};

type Found = { text: string; file: string; home: FolderHome; look: PathLook };

const pathsMax = 40;

const isThere = (look: PathLook): boolean => look === 'file' || look === 'folder';

const sharePart = /^\\\\[^\\/]+[\\/]+[^\\/]+(?:[\\/]+(?=[^\\/]))?/;

export function fullThere(text: string): string | null {
  const bash = /^\/([A-Za-z])\/(.*)$/.exec(text);
  const file = bash === null ? text : `${bash[1]?.toUpperCase()}:\\${bash[2]}`;
  return /^[A-Za-z]:[\\/]/.test(file) ? path.win32.normalize(file) : null;
}

export async function pathMovesOf(looks: PathLooks, text: string, from: PathPlace, to: PathPlace): Promise<PathMoves> {
  const networks = looks.networks();
  const found = async (span: PathSpan): Promise<Found | null> => {
    for (const option of span.sure === null ? span.options : [span.sure]) {
      const file = looks.full(from.device, option);
      if (file === null) continue;
      const home = from.device === null ? homeOf(file, networks) : { device: from.device, path: file };
      const look = await looks.look(home.device, home.path);
      if (isThere(look) || (look === 'unknown' && option === span.sure)) return { text: option, file, home, look };
    }
    return null;
  };
  const twinOf = async (file: string): Promise<string | null> => {
    const rest = from.folder === null || to.folder === null ? null : restIn(from.folder, file);
    const twin = rest === null || to.folder === null ? null : looks.full(to.device, to.folder.replace(/[\\/]+$/, '') + rest);
    return twin !== null && isThere(await looks.look(to.device, twin)) ? twin : null;
  };
  const step = async (span: PathSpan): Promise<{ move?: PathMove; stay?: PathStay }> => {
    if (isRemotePath(span.options[0] ?? '')) {
      const share = sharePart.exec(span.options.find((option) => homeOf(option, networks).path !== option) ?? '')?.[0] ?? '';
      const next = share === '' ? null : seenFrom(to.device, homeOf(share, networks), networks);
      return next === null || next.toLowerCase() === share.toLowerCase() ? {} : { move: { index: span.index, path: share, to: next } };
    }
    const at = await found(span);
    if (at === null) return {};
    const next = (await twinOf(at.file)) ?? seenFrom(to.device, at.home, networks);
    if (next === null) return at.look === 'unknown' ? {} : { stay: { path: at.text, file: at.file, folder: at.look === 'folder' } };
    return next === at.text ? {} : { move: { index: span.index, path: at.text, to: next } };
  };
  const steps = await Promise.all(pathSpansOf(text).slice(0, pathsMax).map(step));
  return { moves: steps.flatMap(({ move }) => move ?? []), stays: steps.flatMap(({ stay }) => stay ?? []) };
}

export type PathKind = { folder: boolean; there?: boolean };

const lookMs = 1_500;

const askMs = 2_500;

const lookOf = (found: PathKind | null): PathLook => (found === null ? 'unknown' : found.folder ? 'folder' : found.there === undefined ? 'unknown' : found.there ? 'file' : 'none');

export function within<T>(work: Promise<T>, ms: number): Promise<T | null> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), ms);
    void work.then(resolve, () => resolve(null)).finally(() => clearTimeout(timer));
  });
}

export function createPathLooks(options: {
  networks(): Networks;
  files: Pick<NetworkFiles, 'stat'>;
  ask(device: string, file: string): Promise<PathKind>;
  allowed?: ((file: string) => Promise<boolean>) | undefined;
  stat?(file: string): Promise<{ isFile(): boolean; isDirectory(): boolean }>;
}): PathLooks {
  const stat = options.stat ?? ((file: string) => fs.promises.stat(file));
  const own = async (file: string): Promise<PathKind> => {
    if (options.allowed !== undefined && !(await options.allowed(file))) throw new Error('This file is not shared with the window.');
    return stat(file).then(
      (found) => ({ folder: found.isDirectory(), there: found.isFile() || found.isDirectory() }),
      () => ({ folder: false, there: false }),
    );
  };
  const network = (device: string): PcNetwork | null => options.networks().pcs.find((pc) => pc.device === device)?.network ?? null;
  return {
    networks: options.networks,
    full: (device, text) => (device === null ? (targetsOf(text, [])[0]?.path ?? null) : fullThere(text)),
    async look(device, file) {
      if (device === null) return lookOf(await within(own(file), lookMs));
      const asked = lookOf(await within(options.ask(device, file), askMs));
      const shared = asked === 'unknown' ? sharedPathOf(file, network(device)) : null;
      const facts = shared === null ? null : await options.files.stat(shared);
      return facts === null ? asked : facts.folder ? 'folder' : facts.file ? 'file' : 'none';
    },
  };
}

export function createPathAsks(channels: Pick<Channels, 'open'>): (device: string, viewer: string | null, file: string) => Promise<PathKind> {
  const open = new Map<string, Channel>();
  let last = 0;
  return (device, viewer, file) =>
    new Promise((resolve, reject) => {
      const key = `${device}\n${viewer ?? ''}`;
      const channel = open.get(key) ?? channels.open(device, 'paths', viewer);
      open.set(key, channel);
      const id = ++last;
      const stop = (): void => {
        clearTimeout(timer);
        unlisten();
        unwatch();
      };
      const unlisten = channel.subscribe((message) => {
        if (message.type !== 'path-kind' || message.id !== id) return;
        stop();
        resolve({ folder: message.folder, ...(message.there === undefined ? {} : { there: message.there }) });
      });
      const unwatch = channel.onState((state, error) => {
        if (state !== 'failed') return;
        stop();
        reject(new Error(error ?? 'The other PC does not answer.'));
      });
      const timer = setTimeout(() => {
        stop();
        reject(new Error('The other PC does not answer.'));
      }, askMs);
      channel.send({ type: 'path-kind', id, path: file });
    });
}
