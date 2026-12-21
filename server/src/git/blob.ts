import fs from 'node:fs';
import type http from 'node:http';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import type { GitBlob } from '@harness/extension-api';
import { gitResult, quietDiff } from '../worktrees.ts';
import { limitsMs, readConfig, readLane } from './runner.ts';

const config = ['-c', 'core.fsmonitor=false', '-c', 'safe.bareRepository=explicit', '-c', 'core.quotepath=off', ...quietDiff];
const fileLimit = 512 * 1024 * 1024;

const types: Record<string, string> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.bmp': 'image/bmp', '.webp': 'image/webp', '.ico': 'image/x-icon', '.svg': 'text/plain; charset=utf-8' };

export function blobUrl(blob: GitBlob): string {
  const query = new URLSearchParams({ folder: blob.folder, ...('rev' in blob ? { rev: blob.rev, path: blob.path } : 'lfs' in blob ? { lfs: blob.lfs } : { file: blob.file }) });
  return `/git-blob?${query.toString()}`;
}

export function insideRepo(top: string, file: string): string | null {
  const clean = file.replaceAll('\\', '/');
  if (clean === '' || clean.startsWith('/') || /^[a-z]:/i.test(clean)) return null;
  const parts = clean.split('/');
  if (parts.some((part) => part === '..' || /^(\.git|git~\d+)$/.test((part.toLowerCase().split(':')[0] ?? '').replace(/[. ]+$/, '')))) return null;
  const full = path.resolve(top, ...parts);
  const relative = path.relative(top, full);
  return relative === '' || relative.startsWith('..') || path.isAbsolute(relative) ? null : full;
}

async function gitOut(folder: string, args: string[]): Promise<string | null> {
  const { stdout } = await gitResult(folder, [...config, ...args], { limitMs: 30_000 });
  return stdout;
}

type Place = { top: string; common: string };

async function placeOf(folder: string): Promise<Place | null> {
  if (!path.isAbsolute(folder) || !fs.existsSync(folder)) return null;
  const out = await gitOut(folder, ['rev-parse', '--path-format=absolute', '--show-toplevel', '--git-common-dir']);
  const [top, common] = out?.trim().split('\n') ?? [];
  if (top === undefined || common === undefined) return null;
  return { top: path.resolve(top), common: path.resolve(common) };
}

async function realInside(top: string, full: string): Promise<boolean> {
  const [realTop, realFile] = await Promise.all([fs.promises.realpath(top).catch(() => null), fs.promises.realpath(full).catch(() => null)]);
  if (realTop === null || realFile === null) return false;
  const relative = path.relative(realTop, realFile);
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
}

async function sendFile(req: http.IncomingMessage, res: http.ServerResponse, headers: Record<string, string>, file: string, name: string): Promise<void> {
  const stat = await fs.promises.stat(file).catch(() => null);
  if (stat === null || !stat.isFile()) return void res.writeHead(404, headers).end();
  if (stat.size > fileLimit) return void res.writeHead(413, headers).end();
  res.writeHead(200, { ...headers, 'Content-Type': types[path.extname(name).toLowerCase()] ?? 'application/octet-stream', 'Content-Length': String(stat.size) });
  if (req.method === 'HEAD') return void res.end();
  await pipeline(fs.createReadStream(file), res).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ERR_STREAM_PREMATURE_CLOSE') throw error;
  });
}

export async function serveGitBlob(req: http.IncomingMessage, res: http.ServerResponse, headers: Record<string, string>): Promise<void> {
  const query = new URL(req.url ?? '/', 'http://127.0.0.1').searchParams;
  const [folder, rev, file, lfs, worktreeFile] = [query.get('folder'), query.get('rev'), query.get('path'), query.get('lfs'), query.get('file')];
  const refuse = (code: number): void => void res.writeHead(code, headers).end();
  const place = folder === null ? null : await placeOf(folder);
  if (place === null) return refuse(404);
  if (lfs !== null) {
    if (!/^[0-9a-f]{64}$/.test(lfs)) return refuse(400);
    return sendFile(req, res, headers, path.join(place.common, 'lfs', 'objects', lfs.slice(0, 2), lfs.slice(2, 4), lfs), lfs);
  }
  if (worktreeFile !== null) {
    const full = insideRepo(place.top, worktreeFile);
    if (full === null || !(await realInside(place.top, full))) return refuse(403);
    return sendFile(req, res, headers, full, full);
  }
  if (rev === null || file === null) return refuse(400);
  if (insideRepo(place.top, file) === null) return refuse(403);
  if (rev.startsWith('-') || rev.trim() === '') return refuse(400);
  const read = await readLane.run({ folder: place.top, args: [...readConfig, 'cat-file', 'blob', `${rev === ':' ? '' : rev}:${file.replaceAll('\\', '/')}`], limitMs: limitsMs.blob, failAt: fileLimit, bytes: true }).done;
  const bytes = read.ok ? read.bytes : undefined;
  if (bytes === undefined) return refuse(!read.ok && /larger than/.test(read.stderr) ? 413 : 404);
  res.writeHead(200, { ...headers, 'Content-Type': types[path.extname(file).toLowerCase()] ?? 'application/octet-stream', 'Content-Length': String(bytes.length) });
  res.end(req.method === 'HEAD' ? undefined : bytes);
}
