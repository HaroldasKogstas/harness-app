import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { createImageJobs, localImage, thumbnailMax, type ImageDeps } from './images.ts';

let tmp: string;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-images-'));
});

afterEach(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

const image = (url: string) => ({ isEmpty: () => url === '', toDataURL: () => url, toPNG: () => Buffer.from(url) });

function jobs(extra: Partial<ImageDeps> = {}) {
  const deps: ImageDeps = {
    thumbnail: vi.fn(async () => image('data:image/png;base64,AAAA')),
    fromPath: vi.fn(() => image('data:image/png;base64,BBBB')),
    writeImage: vi.fn(),
    devClipboardFile: null,
    saveDialog: vi.fn(async () => path.join(tmp, 'saved.png')),
    ...extra,
  };
  return { deps, jobs: createImageJobs(deps) };
}

test('only a local image file of a safe type passes the path check: never a UNC or device path, a relative path, a folder, or another type', () => {
  const shot = path.join(tmp, 'shot.png');
  fs.writeFileSync(shot, 'made-up');
  fs.writeFileSync(path.join(tmp, 'tool.exe'), 'made-up');

  expect(localImage(shot)).toBe(true);
  for (const target of ['\\\\server\\share\\shot.png', '//server/share/shot.png', '\\\\?\\' + shot, '\\\\.\\' + shot, 'shot.png', path.join(tmp, 'tool.exe'), path.join(tmp, 'gone.png'), tmp, 42]) {
    expect([target, localImage(target)]).toEqual([target, false]);
  }
});

test('a thumbnail asks the window shell for at most 2,048 px, and a bad path or a failed call gives null', async () => {
  const shot = path.join(tmp, 'shot.png');
  fs.writeFileSync(shot, 'made-up');
  const { deps, jobs: made } = jobs();

  expect(await made.thumbnail(shot, 900.4)).toBe('data:image/png;base64,AAAA');
  expect(await made.thumbnail(shot, 9000)).toBe('data:image/png;base64,AAAA');
  expect(vi.mocked(deps.thumbnail).mock.calls).toEqual([
    [shot, 900],
    [shot, thumbnailMax],
  ]);
  expect(await made.thumbnail('\\\\server\\share\\shot.png', 400)).toBeNull();
  expect(vi.mocked(deps.thumbnail)).toHaveBeenCalledTimes(2);
  expect(await jobs({ thumbnail: async () => Promise.reject(new Error('made-up')) }).jobs.thumbnail(shot, 400)).toBeNull();
});

test('Copy image writes the image to the clipboard, or to the dev clipboard file of a test instance, and never for a UNC path', () => {
  const shot = path.join(tmp, 'shot.png');
  fs.writeFileSync(shot, 'made-up');
  const real = jobs();
  expect(real.jobs.copyImage(shot)).toBe(true);
  expect(real.deps.writeImage).toHaveBeenCalledTimes(1);

  const devFile = path.join(tmp, 'dev-clipboard.txt');
  const dev = jobs({ devClipboardFile: devFile });
  expect(dev.jobs.copyImage(shot)).toBe(true);
  expect(fs.readFileSync(devFile, 'utf8')).toBe(`[image] ${shot}`);
  expect(dev.deps.writeImage).not.toHaveBeenCalled();
  expect(dev.jobs.copyImage('\\\\server\\share\\shot.png')).toBe(false);
});

test('Save image copies the file to the place that the save dialog gives, and a cancel saves nothing', async () => {
  const shot = path.join(tmp, 'shot.png');
  fs.writeFileSync(shot, 'made-up image');
  const { deps, jobs: made } = jobs();

  expect(await made.saveImage(shot)).toBe(path.join(tmp, 'saved.png'));
  expect(vi.mocked(deps.saveDialog).mock.calls).toEqual([['shot.png', 'png']]);
  expect(fs.readFileSync(path.join(tmp, 'saved.png'), 'utf8')).toBe('made-up image');
  expect(await jobs({ saveDialog: async () => null }).jobs.saveImage(shot)).toBeNull();
});
