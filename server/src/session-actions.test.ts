import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from 'vitest';
import { compileHelper } from '@harness/protocol/builds';
import type { ListedSession } from '@harness/protocol/sessions';
import { runProgram } from '@harness/protocol/programs';
import { createSessionActions } from './session-actions.ts';

let tmp: string;
let record: string;
let script: string;
let explorerDir: string;
let fakeExplorer: string;

beforeAll(() => {
  explorerDir = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-fake-explorer-'));
  const source = path.join(explorerDir, 'fake-explorer.cs');
  fs.writeFileSync(
    source,
    [
      'using System; using System.IO; using System.Runtime.InteropServices;',
      'class Fake {',
      '  [StructLayout(LayoutKind.Sequential)] struct Start { public int cb; public IntPtr reserved, desktop, title; public int x, y, width, height, columns, rows, fill, flags; public short show, reserved2; public IntPtr reserved3, input, output, error; }',
      '  [DllImport("kernel32.dll")] static extern void GetStartupInfoW(out Start start);',
      '  static void Main() {',
      '    Start start; GetStartupInfoW(out start);',
      '    string folder = AppDomain.CurrentDomain.BaseDirectory;',
      '    File.WriteAllText(Path.Combine(folder, "window.txt"), (start.flags & 1) != 0 && start.show == 0 ? "hidden" : "shown");',
      '    File.WriteAllText(Path.Combine(folder, "command-line.txt"), Environment.CommandLine);',
      '  }',
      '}',
    ].join('\n'),
  );
  fakeExplorer = path.join(explorerDir, 'explorer.exe');
  compileHelper(source, fakeExplorer);
});

afterAll(async () => {
  await fs.promises.rm(explorerDir, { recursive: true, force: true });
});

const commandLine = (): string => fs.readFileSync(path.join(explorerDir, 'command-line.txt'), 'utf8');

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-session-actions-'));
  record = path.join(tmp, 'record.json');
  script = path.join(tmp, 'fake-claude.mjs');
  fs.writeFileSync(
    script,
    `import fs from 'node:fs';
fs.writeFileSync(${JSON.stringify(record)}, JSON.stringify({ args: process.argv.slice(2), cwd: process.cwd(), env: { CLAUDE_CONFIG_DIR: process.env.CLAUDE_CONFIG_DIR ?? null, ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY ?? null, CLAUDECODE: process.env.CLAUDECODE ?? null } }));
if (process.argv.includes('fail-me')) { process.stderr.write('The made-up app is gone.'); process.exit(3); }
`,
  );
});

afterEach(async () => {
  await fs.promises.rm(tmp, { recursive: true, force: true });
});

const listed = (sessionId: string, folder: string): ListedSession => ({
  sessionId,
  file: path.join(tmp, `${sessionId}.jsonl`),
  name: 'Made up',
  project: null,
  folder,
  worktree: null,
  origin: 'cli',
  device: null,
  created: null,
  lastActivity: null,
  length: 1,
  link: null,
});

function actions(sessions: ListedSession[], claudeFolder = path.join(os.homedir(), '.claude')) {
  return createSessionActions({
    claude: { command: process.execPath, args: [script] },
    sessions: { list: () => sessions, get: (sessionId: string) => sessions.find((item) => item.sessionId === sessionId) },
    processEnv: { Path: process.env.Path ?? process.env.PATH ?? '', SystemRoot: process.env.SystemRoot ?? '', ANTHROPIC_API_KEY: 'made-up-key', CLAUDECODE: '1' },
    claudeFolder,
    explorer: { command: fakeExplorer, args: [] },
    rider: () => ({ command: process.execPath, args: [script] }),
    start: runProgram,
  });
}

const recorded = (): { args: string[]; cwd: string; env: Record<string, string | null> } => JSON.parse(fs.readFileSync(record, 'utf8'));

test('Open in the Claude app runs claude --desktop --resume <id> in the Session folder, with the clean environment', async () => {
  const folder = path.join(tmp, 'a folder with spaces');
  fs.mkdirSync(folder);
  const id = '5e55a0f1-0000-4000-8000-000000000001';
  expect(await actions([listed(id, folder)]).openInApp(id)).toBeNull();
  expect(recorded()).toEqual({ args: ['--desktop', '--resume', id], cwd: folder, env: { CLAUDE_CONFIG_DIR: null, ANTHROPIC_API_KEY: null, CLAUDECODE: null } });
});

test('with another Claude folder, the command gets CLAUDE_CONFIG_DIR', async () => {
  const folder = path.join(tmp, 'imported');
  fs.mkdirSync(folder);
  const claudeFolder = path.join(tmp, 'claude');
  expect(await actions([listed('s1', folder)], claudeFolder).openInApp('s1')).toBeNull();
  expect(recorded().env.CLAUDE_CONFIG_DIR).toBe(claudeFolder);
});

test('a command that fails gives its error, and an unknown Session gives an error', async () => {
  const folder = path.join(tmp, 'work');
  fs.mkdirSync(folder);
  expect(await actions([listed('fail-me', folder)]).openInApp('fail-me')).toBe('claude --desktop ended with code 3: The made-up app is gone.');
  expect(await actions([]).openInApp('missing')).toBe('The Session missing is not in the Session list.');
});

test('Show in Explorer runs explorer /select,<path> on the transcript', async () => {
  const folder = path.join(tmp, 'work');
  fs.mkdirSync(folder);
  expect(await actions([listed('s1', folder)]).showInExplorer('s1')).toBeNull();
  expect(commandLine()).toBe(`${fakeExplorer} /select,"${path.join(tmp, 's1.jsonl')}"`);
});

test('Open in editor runs rider64.exe --line <n> <path>, with no line it gives only the path, and with no Rider it says so', async () => {
  const file = path.join(tmp, 'src', 'main.ts');
  expect(await actions([]).openInEditor(file, 12)).toBeNull();
  expect(recorded().args).toEqual(['--line', '12', file]);
  expect(await actions([]).openInEditor(file, null)).toBeNull();
  expect(recorded().args).toEqual([file]);
  const none = createSessionActions({ claude: { command: process.execPath, args: [script] }, explorer: { command: process.execPath, args: [script] }, rider: () => null, sessions: { list: () => [], get: () => undefined }, processEnv: {}, claudeFolder: tmp, start: runProgram });
  expect(await none.openInEditor(file, 1)).toBe('No rider64.exe found. Set the Rider path in the General section of the Settings page.');
});

const made = (name: string): string => {
  const file = path.join(tmp, name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, name);
  return file;
};

test('Show in Explorer of a path runs explorer /select,"<path>", also for a space and forward slashes', async () => {
  for (const [target, shown] of [
    [made('a folder\\c d.txt'), path.join(tmp, 'a folder', 'c d.txt')],
    [made('y z\\out.md').replaceAll('\\', '/'), path.join(tmp, 'y z', 'out.md')],
  ] as const) {
    expect(await actions([]).showPath(target)).toBeNull();
    expect(commandLine()).toBe(`${fakeExplorer} /select,"${shown}"`);
  }
});

test('Open of a document, an image, or a text file opens it in its default app', async () => {
  for (const [target, shown] of [
    [made('notes\\a b.md'), `"${path.join(tmp, 'notes', 'a b.md')}"`],
    [made('shots\\x.png').replaceAll('\\', '/'), path.join(tmp, 'shots', 'x.png')],
    [made('docs\\Report.PDF'), path.join(tmp, 'docs', 'Report.PDF')],
  ] as const) {
    expect(await actions([]).openPath(target)).toBeNull();
    expect(commandLine()).toBe(`${fakeExplorer} ${shown}`);
  }
});

test('Open of any file that is not on the safe list shows it in Explorer and starts nothing', async () => {
  for (const name of ['setup.exe', 'run.BAT', 'site.url', 'tool.py', 'sheet.docm', 'no-type']) {
    const target = made(name);
    expect(await actions([]).openPath(target)).toBeNull();
    expect(commandLine()).toBe(`${fakeExplorer} /select,"${target}"`);
  }
});

test('Open and Show in Explorer refuse a path with a quote or a control character, a path with no drive letter, and a path that is not there', async () => {
  fs.rmSync(path.join(explorerDir, 'command-line.txt'), { force: true });
  for (const target of [`${made('q.pdf')}"`, `${made('c.pdf')}\n`, 'docs\\a.pdf', path.join(tmp, 'gone,a.pdf')]) {
    expect(await actions([]).openPath(target)).toMatch(/^(The Harness opens only a full local path with no quote|This path is not there): /);
    expect(await actions([]).showPath(target)).toMatch(/^(The Harness opens only a full local path with no quote|This path is not there): /);
  }
  expect(fs.existsSync(path.join(explorerDir, 'command-line.txt'))).toBe(false);
});

test('Open and Show in Explorer of a file or folder whose path holds a comma open the nearest folder above it with no comma and start nothing else', async () => {
  for (const [target, shown] of [
    [made('x.exe,a.pdf'), tmp],
    [made('a,b folder\\c,d\\e.txt'), tmp],
    [path.dirname(made('a,b\\inner\\f.txt')), tmp],
  ] as const) {
    expect(await actions([]).openPath(target)).toBeNull();
    expect(commandLine()).toBe(`${fakeExplorer} ${shown}`);
    expect(await actions([]).showPath(target)).toBeNull();
    expect(commandLine()).toBe(`${fakeExplorer} ${shown}`);
  }
  const deep = made('plain\\x,y.md');
  expect(await actions([]).showPath(deep)).toBeNull();
  expect(commandLine()).toBe(`${fakeExplorer} ${path.join(tmp, 'plain')}`);
});

test('Open and Show in Explorer start Explorer with its window shown, because Explorer keeps a window hidden when its start asks for that; Open of a folder with a dot folder in its path opens that folder', async () => {
  const folder = path.dirname(made('.claude\\tmp\\pfm\\REPORT.md'));
  const window = (): string => fs.readFileSync(path.join(explorerDir, 'window.txt'), 'utf8');
  expect(await actions([]).openPath(`${folder.replaceAll('\\', '/')}/`)).toBeNull();
  expect(commandLine()).toBe(`${fakeExplorer} ${folder}`);
  expect(window()).toBe('shown');
  expect(await actions([]).showPath(folder)).toBeNull();
  expect(commandLine()).toBe(`${fakeExplorer} /select,"${folder}"`);
  expect(window()).toBe('shown');
});

test('Open keeps the executable-type rule on the real name: a link named like a document to another place only shows in Explorer', async () => {
  fs.mkdirSync(path.join(tmp, 'real-folder'));
  const link = path.join(tmp, 'report.pdf');
  fs.symlinkSync(path.join(tmp, 'real-folder'), link, 'junction');
  expect(await actions([]).openPath(link)).toBeNull();
  expect(commandLine()).toBe(`${fakeExplorer} /select,"${link}"`);
});

test('Open and Show in Explorer never start a program for a UNC or device path', async () => {
  fs.rmSync(path.join(explorerDir, 'command-line.txt'), { force: true });
  for (const target of ['\\\\server\\share\\a.png', '//server/share/a.png', '\\\\?\\C:\\a.png', '\\\\.\\C:\\a.png']) {
    expect(await actions([]).openPath(target)).toBe('The Harness never opens a network or device path.');
    expect(await actions([]).showPath(target)).toBe('The Harness never opens a network or device path.');
  }
  expect(fs.existsSync(path.join(explorerDir, 'command-line.txt'))).toBe(false);
});

test('Show in Explorer of a Project opens its folder, and a folder that is no Project gives an error', async () => {
  const folder = path.join(tmp, 'work');
  fs.mkdirSync(folder);
  const session = { ...listed('s1', folder), project: { path: folder, name: 'work', folderGone: false } };
  expect(await actions([session]).showProject(folder)).toBeNull();
  expect(commandLine()).toBe(`${fakeExplorer} ${folder}`);
  expect(await actions([session]).showProject(path.join(tmp, 'other'))).toBe(`The Project ${path.join(tmp, 'other')} is not in the Session list.`);
  fs.rmdirSync(folder);
  expect(await actions([session]).showProject(folder)).toBe(`This folder is gone: ${folder}`);
});

test('with the window shell of the asking window, each Show in Explorer and each folder open goes to it as one request and starts no Explorer here', async () => {
  const folder = path.join(tmp, 'work');
  fs.mkdirSync(folder);
  const file = made('work\\a b.txt');
  const comma = made('x,y\\c.txt');
  const session = { ...listed('s1', folder), project: { path: folder, name: 'work', folderGone: false } };
  const asked: unknown[] = [];
  const show = async (request: unknown) => (asked.push(request), null);
  fs.rmSync(path.join(explorerDir, 'command-line.txt'), { force: true });
  const all = actions([session]);
  expect([await all.showPath(file, show), await all.openPath(folder, show), await all.showProject(folder, show), await all.showInExplorer('s1', show), await all.showPath(comma, show)]).toEqual([null, null, null, null, null]);
  expect(asked).toEqual([
    { mode: 'select', path: file },
    { mode: 'folder', path: folder },
    { mode: 'folder', path: folder },
    { mode: 'select', path: path.join(tmp, 's1.jsonl') },
    { mode: 'folder', path: tmp },
  ]);
  asked.length = 0;
  expect(await all.openShared('open', { path: 'Q:\\work\\demo', real: '', folder: true }, null, show)).toBeNull();
  expect(await all.openShared('show-in-explorer', { path: 'Q:\\work\\demo\\a.md', real: 'Q:\\work\\demo\\a.md', folder: false }, null, show)).toBeNull();
  expect(await all.openShared('open', { path: 'Q:\\work\\demo\\a.cmd', real: 'Q:\\work\\demo\\a.cmd', folder: false }, null, show)).toBeNull();
  expect(asked).toEqual([
    { mode: 'folder', path: 'Q:\\work\\demo' },
    { mode: 'select', path: 'Q:\\work\\demo\\a.md' },
    { mode: 'select', path: 'Q:\\work\\demo\\a.cmd' },
  ]);
  expect(fs.existsSync(path.join(explorerDir, 'command-line.txt'))).toBe(false);
  asked.length = 0;
  expect(await all.openShared('open', { path: '\\\\desk-pc\\C\\work', real: '', folder: true }, null, show)).toBeNull();
  expect(asked).toEqual([]);
  expect(commandLine()).toBe(`${fakeExplorer} \\\\desk-pc\\C\\work`);
});
