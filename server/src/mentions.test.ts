import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { systemTool } from '@harness/protocol/config';
import { createMentions, mentionPath } from './mentions.ts';

let tmp: string;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-mentions-'));
});

afterEach(async () => {
  await fs.promises.rm(tmp, { recursive: true, force: true });
});

const write = (file: string, text = 'x'): void => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};

test('the list holds the files and folders of the Project and its extra folders, without git-ignored files, and a path with a space is quoted', async () => {
  const project = path.join(tmp, 'app');
  const extra = path.join(tmp, 'shared lib');
  write(path.join(project, '.gitignore'), 'build/\n*.log\n');
  write(path.join(project, 'src', 'main.ts'));
  write(path.join(project, 'src', 'my notes.md'));
  write(path.join(project, 'build', 'out.js'));
  write(path.join(project, 'debug.log'));
  write(path.join(extra, 'util.ts'));
  execFileSync('git', ['init', '-q'], { cwd: project, env: Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.toUpperCase().startsWith('GIT_'))), windowsHide: true });

  const items = await createMentions().list({ cwd: project, folders: [project, extra] });

  const extraPath = mentionPath(project, path.join(extra, 'util.ts'));
  expect(items.map((item) => [item.kind, item.label, item.insert]).sort()).toEqual(
    [
      ['file', '.gitignore', '@.gitignore'],
      ['folder', 'src/', '@src/'],
      ['file', 'src/main.ts', '@src/main.ts'],
      ['file', 'src/my notes.md', '@"src/my notes.md"'],
      ['file', extraPath, `@"${extraPath}"`],
    ].sort(),
  );
  expect(extraPath).toBe(path.join(extra, 'util.ts').replaceAll(path.sep, '/'));
});

test('a Project in a folder that the Repo around it ignores lists its files', async () => {
  const project = path.join(tmp, 'app', 'play', 'demo');
  write(path.join(tmp, 'app', '.gitignore'), 'play/\n');
  write(path.join(project, 'src', 'main.ts'));
  execFileSync('git', ['init', '-q'], { cwd: path.join(tmp, 'app'), env: Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.toUpperCase().startsWith('GIT_'))), windowsHide: true });

  expect((await createMentions().list({ cwd: project, folders: [project] })).map((item) => item.label)).toEqual(['src/', 'src/main.ts']);
});

test('a git file list that runs past its 30 s limit ends with its whole process tree, and the folder is walked instead', async () => {
  const project = path.join(tmp, 'app');
  write(path.join(project, 'a.txt'));
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.toUpperCase().startsWith('GIT_')));
  execFileSync('git', ['init', '-q'], { cwd: project, env, windowsHide: true });
  const mark = `3600.${process.pid}${Date.now() % 1000}`;
  execFileSync('git', ['config', 'core.fsmonitor', `sleep ${mark}`], { cwd: project, env, windowsHide: true });
  execFileSync('git', ['config', 'core.fsmonitorHookVersion', '2'], { cwd: project, env, windowsHide: true });
  const processes = (): string[] =>
    execFileSync(systemTool('WindowsPowerShell\\v1.0\\powershell.exe'), ['-NoProfile', '-NonInteractive', '-Command', `Get-CimInstance Win32_Process | Where-Object { $_.ProcessId -ne $PID -and $_.CommandLine -like '*${mark}*' } | ForEach-Object { $_.Name }`], { encoding: 'utf8', windowsHide: true })
      .split(/\r?\n/)
      .filter((name) => name.trim() !== '');
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  try {
    const listed = createMentions().list({ cwd: project, folders: [project] });
    while (!processes().includes('sleep.exe')) await new Promise((resolve) => setImmediate(resolve));
    vi.advanceTimersByTime(29_999);
    expect(processes()).toContain('sleep.exe');
    vi.advanceTimersByTime(1);
    expect((await listed).map((item) => item.label)).toEqual(['a.txt']);
  } finally {
    vi.useRealTimers();
  }
  await vi.waitFor(() => expect(processes()).toEqual([]), { timeout: 15_000, interval: 500 });
});

test('a folder that is not a git repo is walked, and each item provider adds its items', async () => {
  write(path.join(tmp, 'plain', 'a.txt'));
  const mentions = createMentions([async () => [{ kind: 'file', label: 'one', insert: '@one' }], async () => { throw new Error('broken'); }]);
  expect(await mentions.list({ cwd: tmp, folders: [] })).toEqual([{ kind: 'file', label: 'one', insert: '@one' }]);
  expect((await createMentions().list({ cwd: path.join(tmp, 'plain'), folders: [path.join(tmp, 'plain')] })).map((item) => item.label)).toEqual(['a.txt']);
});

test('the @ list answers with the list that it knows and sends a new one only after a change, and an extra folder above the Project lists the files of the Project one time', async () => {
  const project = path.join(tmp, 'work', 'app');
  write(path.join(project, 'src', 'main.ts'));
  write(path.join(tmp, 'work', 'notes', 'plan.md'));
  const mentions = createMentions();
  const replies: string[][] = [];
  const ask = (): Promise<void> => mentions.follow({ cwd: project, folders: [project, path.join(tmp, 'work')] }, (items) => replies.push(items.map((item) => path.basename(item.label))));
  await ask();
  expect(replies).toEqual([['src', 'main.ts', 'notes', 'plan.md']]);
  await ask();
  expect(replies).toHaveLength(2);
  write(path.join(project, 'src', 'other.ts'));
  await ask();
  expect(replies.slice(2)).toEqual([['src', 'main.ts', 'notes', 'plan.md'], ['src', 'main.ts', 'other.ts', 'notes', 'plan.md']]);
});
