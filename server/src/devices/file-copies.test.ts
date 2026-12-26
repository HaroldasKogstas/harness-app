import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import type { PeerFile } from './channel.ts';
import { createFileCopies } from './file-copies.ts';

let tmp: string;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-copies-'));
});

afterEach(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

const laptop = { id: 'laptop-id', name: 'travel-laptop' };

test('a copy of a file of another PC is read-only and keeps its name, a new content gets a new copy, and a copy goes after 7 days', async () => {
  let body = 'made-up list';
  let now = Date.now();
  const asked: string[] = [];
  const copies = createFileCopies({ folder: path.join(tmp, 'harness-opened'), file: async (device, route) => (asked.push(`${device} ${route}`), { status: 200, body: Buffer.from(body) }), now: () => now });
  const get = async (): Promise<string> => {
    const copy = await copies.get(laptop, 's1', 'C:\\work\\notes\\list.md');
    if ('error' in copy) throw new Error(copy.error);
    return copy.path;
  };
  const first = await get();
  expect([path.basename(first), fs.readFileSync(first, 'utf8'), fs.statSync(first).mode & 0o200]).toEqual(['list.md', 'made-up list', 0]);
  expect(asked).toEqual(['laptop-id /chat-file?session=s1&path=C%3A%5Cwork%5Cnotes%5Clist.md']);
  expect(await get()).toBe(first);
  body = 'a new list';
  const second = await get();
  expect([fs.readFileSync(first, 'utf8'), fs.readFileSync(second, 'utf8')]).toEqual(['made-up list', 'a new list']);
  now += 8 * 24 * 60 * 60_000;
  body = 'the last list';
  const last = await get();
  expect([first, second, last].map((file) => fs.existsSync(file))).toEqual([false, false, true]);
});

test('a file that the other PC does not give makes no copy, and the answer says why', async () => {
  const folder = path.join(tmp, 'harness-opened');
  const why = async (file: () => Promise<PeerFile>): Promise<string> => {
    const copy = await createFileCopies({ folder, file }).get(laptop, 's1', 'C:\\work\\list.md');
    return 'error' in copy ? copy.error : copy.path;
  };
  expect(await why(async () => ({ status: 403, body: null }))).toBe('travel-laptop keeps this file closed for other Devices.');
  expect(await why(async () => ({ status: 200, body: null }))).toContain('over 50 MB');
  expect(await why(() => Promise.reject(new Error('travel-laptop does not answer.')))).toBe('travel-laptop does not answer.');
  expect(fs.existsSync(folder)).toBe(false);
});
