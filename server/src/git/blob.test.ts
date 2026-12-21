import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { fixtureEnv, lfsText, makeRepo, type FixtureRepo } from '../../../test/helpers/git-repo.ts';
import { blobUrl, serveGitBlob } from './blob.ts';

let fixture: FixtureRepo;
let server: http.Server;
let base: string;
let marker: string;
const image = randomBytes(70_000);
const savedPath = process.env.PATH;

beforeAll(async () => {
  fixture = makeRepo({ commits: 2, lfs: { objects: true } });
  fs.writeFileSync(path.join(fixture.path, 'shot.png'), image);
  fixture.git('add', 'shot.png');
  fixture.git('commit', '-q', '-m', 'Add an image');
  fs.writeFileSync(path.join(fixture.root, 'secret.txt'), 'outside');
  const trap = path.join(fixture.root, 'trap');
  marker = path.join(fixture.root, 'git-lfs-ran.txt');
  fs.mkdirSync(trap);
  fs.writeFileSync(path.join(trap, 'git-lfs'), `#!/bin/sh\necho ran >> "${marker.replaceAll('\\', '/')}"\ncat\n`);
  process.env.PATH = `${trap}${path.delimiter}${savedPath ?? ''}`;
  for (const [name, value] of [['filter.lfs.smudge', 'git-lfs smudge -- %f'], ['filter.lfs.clean', 'git-lfs clean -- %f'], ['filter.lfs.required', 'true']]) fixture.git('config', name as string, value as string);
  fs.rmSync(path.join(fixture.path, 'asset.bin'));
  execFileSync('git', ['checkout', '--', 'asset.bin'], { cwd: fixture.path, env: { ...fixtureEnv(fixture.root), PATH: process.env.PATH }, windowsHide: true });
  expect(fs.existsSync(marker)).toBe(true);
  fs.rmSync(marker);
  server = http.createServer((req, res) => void serveGitBlob(req, res, {}).catch(() => res.writeHead(500).end()));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(() => {
  process.env.PATH = savedPath;
  server.close();
  fixture.dispose();
});

const get = async (url: string) => {
  const reply = await fetch(`${base}${url}`);
  return { status: reply.status, body: Buffer.from(await reply.arrayBuffer()) };
};

test('the blob route gives the exact bytes of a binary file at a commit and of a file in the working tree', async () => {
  const committed = await get(blobUrl({ folder: fixture.path, rev: 'HEAD', path: 'shot.png' }));
  expect(committed.status).toBe(200);
  expect(committed.body.equals(image)).toBe(true);
  const text = await get(blobUrl({ folder: fixture.path, rev: 'HEAD~1', path: 'files/file-1.txt' }));
  expect(text.body.toString()).toBe('Line 1\n');
  expect((await get(blobUrl({ folder: fixture.path, file: 'shot.png' }))).body.equals(image)).toBe(true);
});

test('the blob route refuses a path outside the Repo, a path in the git folder, and an option in place of a commit', async () => {
  for (const file of ['../secret.txt', '..\\secret.txt', path.join(fixture.root, 'secret.txt'), '.git/config', '.GIT/config', '.git./config', '.git /config', 'GIT~1/config', 'files/../../secret.txt']) {
    expect((await get(blobUrl({ folder: fixture.path, file }))).status, file).toBe(403);
    expect((await get(blobUrl({ folder: fixture.path, rev: 'HEAD', path: file }))).status, file).toBe(403);
  }
  expect((await get(blobUrl({ folder: fixture.path, rev: '--output=x', path: 'shot.png' }))).status).toBe(400);
  expect((await get(blobUrl({ folder: fixture.path, lfs: '../../config' }))).status).toBe(400);
  expect((await get(blobUrl({ folder: fixture.root, file: 'secret.txt' }))).status).toBe(404);
});

test('a read of a large file that the page stops before its end closes the file and ends the route', async () => {
  fs.writeFileSync(path.join(fixture.path, 'big.png'), randomBytes(16 * 1024 * 1024));
  let served: Promise<string> = Promise.resolve('none');
  const own = http.createServer((req, res) => {
    served = serveGitBlob(req, res, {}).then(
      () => 'ended',
      () => 'ended',
    );
  });
  await new Promise<void>((resolve) => own.listen(0, '127.0.0.1', resolve));
  const controller = new AbortController();
  const reply = await fetch(`http://127.0.0.1:${(own.address() as AddressInfo).port}${blobUrl({ folder: fixture.path, file: 'big.png' })}`, { signal: controller.signal });
  await reply.body?.getReader().read();
  controller.abort();
  const result = await Promise.race([served, new Promise<string>((resolve) => setTimeout(() => resolve('open'), 5000))]);
  own.close();
  fs.rmSync(path.join(fixture.path, 'big.png'));
  expect(result).toBe('ended');
});

test('the blob route reads a Git LFS object from the LFS store, and no git-lfs process starts', async () => {
  const object = await get(blobUrl({ folder: fixture.path, lfs: fixture.lfsOid ?? '' }));
  expect(object.body.toString()).toBe(lfsText);
  expect((await get(blobUrl({ folder: fixture.path, rev: 'HEAD~1', path: 'asset.bin' }))).body.toString()).toContain(`oid sha256:${fixture.lfsOid}`);
  expect(fs.existsSync(marker)).toBe(false);
});
