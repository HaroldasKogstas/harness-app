import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { afterEach, expect, test, vi } from 'vitest';
import { createSoundPlayer, longestSoundMs, stuckMs, type PlayerWindow } from './sound-player.ts';

let tmp: string;

afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

test('with the dev-only sound file, a play writes the file into the dev file and makes no window, and a missing file does not play', async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-sound-'));
  const sound = path.join(tmp, 'a.wav');
  fs.writeFileSync(sound, 'RIFF');
  const devFile = path.join(tmp, 'dev-sounds.txt');
  let windows = 0;
  const player = createSoundPlayer({ devFile, makeWindow: () => (windows++, { run: async () => true, destroy: () => {} }) });

  expect(await player.play(sound, 0.5)).toBe(true);
  expect(await player.play(path.join(tmp, 'missing.wav'), 1)).toBe(false);

  expect(fs.readFileSync(devFile, 'utf8')).toBe(`${sound}\n`);
  expect(windows).toBe(0);
});

test('without it, the player makes one hidden window and plays each file there with its volume, one after the other', async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-sound-'));
  const sound = path.join(tmp, 'b.mp3');
  fs.writeFileSync(sound, 'ID3');
  const scripts: string[] = [];
  let windows = 0;
  const window: PlayerWindow = { run: async (script) => (scripts.push(script), !script.includes('fails')), destroy: () => {} };
  const player = createSoundPlayer({ devFile: null, makeWindow: () => (windows++, window) });

  expect(await Promise.all([player.play(sound, 0.25), player.play(sound, 1)])).toEqual([true, true]);
  expect(windows).toBe(1);
  expect(scripts).toHaveLength(2);
  expect(scripts[0]).toContain('file:///');
  expect(scripts[0]).toContain('b.mp3');
  expect(scripts[0]).toContain('0.25');
});

test('a sound that plays longer than 10 s, or stalls, stops at 10 s, and the next Alert sound plays', async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-sound-'));
  const sound = path.join(tmp, 'long.wav');
  fs.writeFileSync(sound, 'RIFF');
  const audios: Array<{ paused: boolean; onended: (() => void) | null }> = [];
  class Audio {
    paused = false;
    volume = 1;
    onended: (() => void) | null = null;
    onerror: (() => void) | null = null;
    constructor() {
      audios.push(this);
    }
    play() {
      return audios.length === 1 ? Promise.resolve() : new Promise(() => {});
    }
    pause() {
      this.paused = true;
    }
  }
  vi.useFakeTimers();
  try {
    const window: PlayerWindow = { run: (script) => vm.runInNewContext(script, { Audio, setTimeout, clearTimeout, Promise }) as Promise<boolean>, destroy: () => {} };
    const player = createSoundPlayer({ devFile: null, makeWindow: () => window });
    const first = player.play(sound, 1);
    const second = player.play(sound, 1);
    const third = player.play(sound, 1);
    await vi.advanceTimersByTimeAsync(longestSoundMs);
    expect(await first).toBe(true);
    expect(audios[0]?.paused).toBe(true);

    await vi.advanceTimersByTimeAsync(longestSoundMs);
    expect(await second).toBe(true);
    await vi.advanceTimersByTimeAsync(1);
    audios[2]?.onended?.();
    expect(await third).toBe(true);
    expect(audios[2]?.paused).toBe(false);
  } finally {
    vi.useRealTimers();
  }
});

test('a player window whose run fails is closed and logged, and the next sound plays in a new window', async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-sound-'));
  const sound = path.join(tmp, 'c.wav');
  fs.writeFileSync(sound, 'RIFF');
  const made: string[] = [];
  const logged: string[] = [];
  const gone: PlayerWindow = { run: async () => Promise.reject(new Error('Render frame was disposed')), destroy: () => made.push('destroyed') };
  const fresh: PlayerWindow = { run: async () => true, destroy: () => {} };
  const player = createSoundPlayer({ devFile: null, makeWindow: () => (made.push('made'), made.length === 1 ? gone : fresh), log: (line) => logged.push(line) });

  expect(await player.play(sound, 1)).toBe(false);
  expect(await player.play(sound, 1)).toBe(true);

  expect(made).toEqual(['made', 'destroyed', 'made']);
  expect(logged).toEqual([expect.stringContaining('Render frame was disposed')]);
});

test('a player window that never answers is closed and logged after the time limit, so the sounds after it still play', async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-sound-'));
  const sound = path.join(tmp, 'd.wav');
  fs.writeFileSync(sound, 'RIFF');
  const made: string[] = [];
  const logged: string[] = [];
  const hung: PlayerWindow = { run: () => new Promise(() => {}), destroy: () => made.push('destroyed') };
  const fresh: PlayerWindow = { run: async () => true, destroy: () => {} };
  vi.useFakeTimers();
  try {
    const player = createSoundPlayer({ devFile: null, makeWindow: () => (made.push('made'), made.length === 1 ? hung : fresh), log: (line) => logged.push(line) });
    const first = player.play(sound, 1);
    const second = player.play(sound, 1);
    await vi.advanceTimersByTimeAsync(stuckMs);
    expect(await first).toBe(false);
    expect(await second).toBe(true);
    expect(made).toEqual(['made', 'destroyed', 'made']);
    expect(logged).toEqual([expect.stringContaining('did not end')]);
  } finally {
    vi.useRealTimers();
  }
});
