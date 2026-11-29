import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { systemTool } from '@harness/protocol/config';
import { moveToRecycleBin, type RecycleBinHelper } from '../../server/src/recycle-bin.ts';
import { compileRecycleBin } from '../../tools/build.ts';

let tmp: string;
let helper: RecycleBinHelper;
let drive: string | undefined;

function shellBin(folder: string, restore: boolean): string[] {
  const script = [
    "$ProgressPreference = 'SilentlyContinue'",
    '[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false',
    `$under = '${folder.replaceAll("'", "''")}\\'`,
    '$bin = (New-Object -ComObject Shell.Application).Namespace(10)',
    'foreach ($item in @($bin.Items())) {',
    "  $from = [string]$item.ExtendedProperty('System.Recycle.DeletedFrom')",
    '  if (-not "$from\\".StartsWith($under, [StringComparison]::OrdinalIgnoreCase)) { continue }',
    "  [Console]::Out.WriteLine((Join-Path $from $item.ExtendedProperty('System.FileName')))",
    restore ? "  $item.InvokeVerb('undelete')" : '',
    '}',
  ].join('\n');
  const output = execFileSync(
    systemTool('WindowsPowerShell\\v1.0\\powershell.exe'),
    ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')],
    { encoding: 'utf8', windowsHide: true },
  );
  return output.split(/\r?\n/).filter((line) => line !== '');
}

function freeDrive(): string {
  const letter = [...'ZYXWVUTSRQPONMLKJIHGFE'].find((name) => !fs.existsSync(`${name}:\\`));
  if (letter === undefined) throw new Error('No drive letter is free for the subst drive.');
  return `${letter}:`;
}

function write(file: string): string {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, file);
  return file;
}

beforeAll(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-recycle-bin-'));
  const exe = path.join(tmp, 'recycle-bin.exe');
  compileRecycleBin(exe);
  helper = { command: exe, args: [] };
  fs.mkdirSync(path.join(tmp, 'no-bin'));
  drive = freeDrive();
  execFileSync(systemTool('subst.exe'), [drive, path.join(tmp, 'no-bin')], { windowsHide: true });
});

afterAll(async () => {
  if (drive !== undefined) execFileSync(systemTool('subst.exe'), [drive, '/d'], { windowsHide: true });
  shellBin(tmp, true);
  let left = shellBin(tmp, false);
  for (let tries = 0; left.length > 0 && tries < 50; tries++) {
    await new Promise((resolve) => setTimeout(resolve, 200));
    left = shellBin(tmp, false);
  }
  if (left.length > 0) throw new Error(`These test files stay in the Recycle Bin. Restore or delete them by hand:\n${left.join('\n')}`);
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
}, 30_000);

test('files and folders on C: reach the Recycle Bin, and the helper stops each item on a drive with no bin', async () => {
  const noBinFile = write(`${drive}\\transcript.jsonl`);
  const noBinFolder = path.dirname(write(`${drive}\\session\\subagents\\agent-1.jsonl`));
  const transcript = write(path.join(tmp, 'transcript.jsonl'));
  const sessionFolder = path.dirname(write(path.join(tmp, 'session', 'subagents', 'agent-1.jsonl')));
  const nonAscii = write(path.join(tmp, 'sesija ąčęėįšųūž 日本.jsonl'));

  const results = await moveToRecycleBin(helper, [noBinFile, transcript, sessionFolder, noBinFolder, nonAscii]);

  expect(results).toEqual([
    { path: noBinFile, result: 'stopped' },
    { path: transcript, result: 'recycled' },
    { path: sessionFolder, result: 'recycled' },
    { path: noBinFolder, result: 'stopped' },
    { path: nonAscii, result: 'recycled' },
  ]);
  expect(fs.readFileSync(noBinFile, 'utf8')).toBe(noBinFile);
  expect(fs.existsSync(path.join(noBinFolder, 'agent-1.jsonl'))).toBe(true);
  for (const moved of [transcript, sessionFolder, nonAscii]) expect(fs.existsSync(moved)).toBe(false);
  expect(shellBin(tmp, false).sort()).toEqual([transcript, sessionFolder, nonAscii].sort());
});

test('a missing path and a path that is not a full path never reach the Shell file operation', async () => {
  const gone = path.join(tmp, 'gone.jsonl');

  expect(await moveToRecycleBin(helper, [gone, 'transcript.jsonl'])).toEqual([
    { path: gone, result: 'missing' },
    { path: 'transcript.jsonl', result: 'failed', error: 'Not a full path' },
  ]);
});
