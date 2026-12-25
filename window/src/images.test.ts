import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { createImageJobs, localImage, type ImageDeps } from './images.ts';

let tmp: string;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-images-'));
});

afterEach(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

const image = (url: string) => ({ isEmpty: () => url === '', toPNG: () => Buffer.from(url) });

function jobs(extra: Partial<ImageDeps> = {}) {
  const deps: ImageDeps = {
    fromPath: vi.fn(() => image('data:image/png;base64,BBBB')),
    fromPng: vi.fn(() => image('data:image/png;base64,CCCC')),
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

test('Copy image takes only the picture data of the window for a network path, and reads no file there', () => {
  const { deps, jobs: made } = jobs();
  expect(made.copyImage('\\\\desk-pc\\work\\shot.png', 'data:image/png;base64,CCCC')).toBe(true);
  expect(made.copyImage('\\\\desk-pc\\work\\shot.png', 'https://example.com/shot.png')).toBe(false);
  expect(deps.fromPath).not.toHaveBeenCalled();
  expect(deps.writeImage).toHaveBeenCalledTimes(1);
});

test('Copy image takes the PNG of the window for a file type that Windows cannot read, such as webp, and refuses another kind of data', () => {
  const shot = path.join(tmp, 'shot.webp');
  fs.writeFileSync(shot, 'made-up');
  const { deps, jobs: made } = jobs({ fromPath: vi.fn(() => image('')) });

  expect(made.copyImage(shot)).toBe(false);
  expect(made.copyImage(shot, 'data:text/html;base64,AAAA')).toBe(false);
  expect(vi.mocked(deps.fromPng)).not.toHaveBeenCalled();
  expect(made.copyImage(shot, 'data:image/png;base64,CCCC')).toBe(true);
  expect(vi.mocked(deps.writeImage)).toHaveBeenCalledTimes(1);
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
