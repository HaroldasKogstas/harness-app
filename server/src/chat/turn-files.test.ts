import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import type { ChatTurn } from '@harness/protocol/chat';
import { atOnce } from '@harness/protocol/slices';
import { solidPng } from '../../../test/helpers/png.ts';
import { readSession } from '../transcript/reader.ts';
import { chatBuilder, chatOf } from './model.ts';
import { localPathOf, sessionFilesOf } from './turn-files.ts';

let tmp: string;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-turn-files-'));
});

afterEach(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

const line = (uuid: string, parentUuid: string | null, extra: Record<string, unknown>): Record<string, unknown> => ({ parentUuid, isSidechain: false, uuid, timestamp: '2026-11-09T10:00:00.000Z', entrypoint: 'claude-desktop', cwd: tmp, ...extra });

const reply = (uuid: string, parentUuid: string, id: string, block: Record<string, unknown>, stop: string | null = null): Record<string, unknown> =>
  line(uuid, parentUuid, { type: 'assistant', message: { id, role: 'assistant', model: 'claude-opus-5-5', content: [block], stop_reason: stop } });

async function turnOf(lines: ReadonlyArray<Record<string, unknown>>): Promise<ChatTurn> {
  const file = path.join(tmp, 'c4a7e000-0000-4000-8000-000000000001.jsonl');
  fs.writeFileSync(file, lines.map((item) => `${JSON.stringify(item)}\n`).join(''));
  const turn = chatOf(await readSession(file)).rows.find((row) => row.kind === 'turn');
  if (turn?.kind !== 'turn') throw new Error('The chat has no Turn.');
  return turn;
}

test('the files of a Turn are its sent files and the images that its reply links, each once, in the order of first use', async () => {
  fs.mkdirSync(path.join(tmp, 'out'));
  for (const name of ['a.png', 'b.jpg', 'notes.pdf']) fs.writeFileSync(path.join(tmp, 'out', name), 'made-up');
  const first = path.join(tmp, 'out', 'a.png');

  const turn = await turnOf([
    line('p1', null, { type: 'user', message: { role: 'user', content: 'Draw two images.' }, origin: { kind: 'human' } }),
    reply('r1', 'p1', 'msg_1', { type: 'tool_use', id: 't1', name: 'SendUserFile', input: { files: [first, path.join(tmp, 'out', 'notes.pdf')], caption: 'The first image.' } }),
    line('u1', 'r1', { type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content: 'sent' }] } }),
    reply('r2', 'u1', 'msg_2', { type: 'text', text: `Here: [b](out/b.jpg), [a again](${first.replaceAll('\\', '/')}), and [gone](out/gone.png).` }, 'end_turn'),
  ]);

  const mtime = (name: string): number => Math.round(fs.statSync(path.join(tmp, 'out', name)).mtimeMs);
  expect(turn.files).toEqual([
    { path: first, name: 'a.png', image: true, caption: 'The first image.', size: 7, mtime: mtime('a.png'), exists: true },
    { path: path.join(tmp, 'out', 'notes.pdf'), name: 'notes.pdf', image: false, caption: 'The first image.', size: 7, mtime: mtime('notes.pdf'), exists: true },
    { path: path.join(tmp, 'out', 'b.jpg'), name: 'b.jpg', image: true, caption: null, size: 7, mtime: mtime('b.jpg'), exists: true },
    { path: path.join(tmp, 'out', 'gone.png'), name: 'gone.png', image: true, caption: null, size: null, mtime: null, exists: false },
  ]);
  expect(turn.links).toEqual({
    'out/b.jpg': { path: path.join(tmp, 'out', 'b.jpg'), exists: true },
    [first.replaceAll('\\', '/')]: { path: first, exists: true },
    'out/gone.png': { path: path.join(tmp, 'out', 'gone.png'), exists: false },
  });
});

test('a reply that names a file in a code span or as a bare path links it with its kind and line, shows its image with the size, and leaves a missing path plain', async () => {
  fs.mkdirSync(path.join(tmp, '.playwright-mcp'));
  fs.mkdirSync(path.join(tmp, 'src'));
  fs.writeFileSync(path.join(tmp, 'shot.png'), solidPng(640, 360, [217, 119, 87]));
  fs.writeFileSync(path.join(tmp, 'src', 'foo.ts'), 'made-up');
  const shot = path.join(tmp, 'shot.png');
  const text = [
    `I saved it as \`${shot}\`.`,
    'The browser added `.playwright-mcp` beside it.',
    'See `src/foo.ts:42` and `gone.png`, and the plain copy at',
    `${shot.replaceAll('\\', '/')}.`,
  ].join(' ');

  const turn = await turnOf([
    line('p1', null, { type: 'user', message: { role: 'user', content: 'Take a screenshot.' }, origin: { kind: 'human' } }),
    reply('r1', 'p1', 'msg_1', { type: 'text', text }, 'end_turn'),
  ]);

  expect(turn.links).toEqual({
    [shot]: { path: shot, exists: true },
    '.playwright-mcp': { path: path.join(tmp, '.playwright-mcp'), exists: true, folder: true },
    'src/foo.ts:42': { path: path.join(tmp, 'src', 'foo.ts'), exists: true, line: 42 },
    [shot.replaceAll('\\', '/')]: { path: shot, exists: true },
  });
  expect(turn.files).toEqual([{ path: shot, name: 'shot.png', image: true, caption: null, size: fs.statSync(shot).size, mtime: Math.round(fs.statSync(shot).mtimeMs), exists: true, width: 640, height: 360 }]);
});

test('a bare file name links when exactly one file with that name is among the files that the Session wrote, edited, or read before the reply; no match or two matches stay plain', async () => {
  const folder = path.join(tmp, '.claude', 'tmp', 'pfm');
  fs.mkdirSync(path.join(tmp, 'a'), { recursive: true });
  fs.mkdirSync(path.join(tmp, 'b'));
  fs.mkdirSync(folder, { recursive: true });
  for (const file of [path.join(folder, 'TEAMMATES.md'), path.join(folder, 'REPORT.md'), path.join(tmp, 'a', 'notes.md'), path.join(tmp, 'b', 'notes.md'), path.join(folder, 'later.md')]) fs.writeFileSync(file, 'made-up');
  const tool = (uuid: string, parent: string, id: string, name: string, file: string): Record<string, unknown> => reply(uuid, parent, `msg_${id}`, { type: 'tool_use', id, name, input: { file_path: file } });
  const result = (uuid: string, parent: string, id: string): Record<string, unknown> => line(uuid, parent, { type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: 'ok' }] } });
  const text = 'Text you can forward is in `TEAMMATES.md`. Files:\n\n- REPORT.md\n- notes.md\n- `later.md`\n- other.md';

  const turn = await turnOf([
    line('p1', null, { type: 'user', message: { role: 'user', content: 'Write the report.' }, origin: { kind: 'human' } }),
    tool('r1', 'p1', 't1', 'Write', path.join(folder, 'TEAMMATES.md')),
    result('u1', 'r1', 't1'),
    tool('r2', 'u1', 't2', 'Read', `${folder.replaceAll('\\', '/')}/REPORT.md`),
    result('u2', 'r2', 't2'),
    tool('r3', 'u2', 't3', 'Edit', path.join(tmp, 'a', 'notes.md')),
    result('u3', 'r3', 't3'),
    tool('r4', 'u3', 't4', 'Read', path.join(tmp, 'b', 'notes.md')),
    result('u4', 'r4', 't4'),
    reply('r5', 'u4', 'msg_5', { type: 'text', text }, 'end_turn'),
    line('p2', 'r5', { type: 'user', message: { role: 'user', content: 'Next.' }, origin: { kind: 'human' } }),
    tool('r6', 'p2', 't6', 'Read', path.join(folder, 'later.md')),
  ]);

  expect(turn.links).toEqual({
    'TEAMMATES.md': { path: path.join(folder, 'TEAMMATES.md'), exists: true },
    'REPORT.md': { path: path.join(folder, 'REPORT.md'), exists: true },
  });
});

test('a Session that works in a Repo outside its Session folder links a relative path in exactly one work folder, and a bare name in exactly one folder that the same text links', async () => {
  const repo = path.join(tmp, 'repo');
  const other = path.join(tmp, 'other');
  const samples = path.join(repo, '.claude', 'tmp', 'samples');
  for (const folder of [path.join(repo, '.git'), path.join(other, '.git'), path.join(repo, 'src'), path.join(repo, 'docs'), path.join(other, 'docs'), samples]) fs.mkdirSync(folder, { recursive: true });
  for (const file of [path.join(repo, 'src', 'a.ts'), path.join(other, 'b.ts'), path.join(repo, 'docs', 'both.md'), path.join(other, 'docs', 'both.md'), path.join(samples, 'samples.md'), path.join(samples, 'sheet.txt')]) fs.writeFileSync(file, 'made-up');
  const tool = (uuid: string, parent: string, id: string, file: string): Record<string, unknown> => reply(uuid, parent, `msg_${id}`, { type: 'tool_use', id, name: 'Edit', input: { file_path: file } });
  const result = (uuid: string, parent: string, id: string): Record<string, unknown> => line(uuid, parent, { type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: 'ok' }] } });
  const text = 'Folder: `.claude/tmp/samples`. `samples.md` lists the values, and sheet.txt is the contact sheet. See `src/a.ts:7`, `docs/both.md`, and `gone.md`.';

  const turn = await turnOf([
    line('p1', null, { type: 'user', message: { role: 'user', content: 'Make the samples.' }, origin: { kind: 'human' } }),
    tool('r1', 'p1', 't1', path.join(repo, 'src', 'a.ts')),
    result('u1', 'r1', 't1'),
    tool('r2', 'u1', 't2', path.join(other, 'b.ts')),
    result('u2', 'r2', 't2'),
    reply('r3', 'u2', 'msg_3', { type: 'text', text }, 'end_turn'),
  ]);

  expect(turn.links).toEqual({
    '.claude/tmp/samples': { path: samples, exists: true, folder: true },
    'samples.md': { path: path.join(samples, 'samples.md'), exists: true },
    'sheet.txt': { path: path.join(samples, 'sheet.txt'), exists: true },
    'src/a.ts:7': { path: path.join(repo, 'src', 'a.ts'), exists: true, line: 7 },
  });
  const allowed = sessionFilesOf((await readSession(path.join(tmp, 'c4a7e000-0000-4000-8000-000000000001.jsonl'))).lines, tmp);
  for (const file of [path.join(samples, 'samples.md'), path.join(samples, 'sheet.txt'), path.join(repo, 'src', 'a.ts')]) expect(allowed.has(file.toLowerCase())).toBe(true);
});

test('a network path links to the local file when it is on this PC and to the path when a paired PC holds it, and the path of a stranger stays plain', async () => {
  fs.writeFileSync(path.join(tmp, 'shot.png'), solidPng(64, 36, [217, 119, 87]));
  const network = {
    names: () => 'desk-pc|travel-laptop',
    home: (text: string) => (text.startsWith('\\\\desk-pc\\work\\') ? path.join(tmp, text.slice('\\\\desk-pc\\work\\'.length)) : null),
    peer: (text: string) => (text.startsWith('\\\\travel-laptop\\C\\') ? ({} as never) : null),
  };
  const file = path.join(tmp, 'c4a7e000-0000-4000-8000-000000000001.jsonl');
  const text = 'See `\\\\desk-pc\\work\\shot.png`, `\\\\travel-laptop\\C\\notes.txt:12`, [the plan](\\\\travel-laptop\\C\\plan.md), and `\\\\nas\\C\\x.txt`.';
  const lines = [line('p1', null, { type: 'user', message: { role: 'user', content: 'Look.' }, origin: { kind: 'human' } }), reply('r1', 'p1', 'msg_1', { type: 'text', text }, 'end_turn')];
  fs.writeFileSync(file, lines.map((item) => `${JSON.stringify(item)}\n`).join(''));
  const session = await readSession(file);
  const turn = atOnce(chatBuilder(network)(session)).rows.find((row) => row.kind === 'turn') as ChatTurn;
  expect(turn.links).toEqual({
    '\\\\desk-pc\\work\\shot.png': { path: path.join(tmp, 'shot.png'), exists: true },
    '\\\\travel-laptop\\C\\notes.txt:12': { path: '\\\\travel-laptop\\C\\notes.txt', exists: true, line: 12 },
    '\\\\travel-laptop\\C\\plan.md': { path: '\\\\travel-laptop\\C\\plan.md', exists: true },
  });
  expect(turn.files?.map((item) => item.path)).toEqual([path.join(tmp, 'shot.png')]);
  expect(sessionFilesOf(session.lines, tmp, [], network).has(path.join(tmp, 'shot.png').toLowerCase())).toBe(true);
});

test('a link resolves when it is relative, absolute, or a file URL, and a UNC or device path, a web link, or another scheme is no local file', () => {
  const folder = 'C:\\work\\demo';

  expect(localPathOf('out/a.png', folder)).toBe('C:\\work\\demo\\out\\a.png');
  expect(localPathOf('..\\b.txt', folder)).toBe('C:\\work\\b.txt');
  expect(localPathOf('C:\\data\\c.exe', folder)).toBe('C:\\data\\c.exe');
  expect(localPathOf('C:/data/My%20File.md', folder)).toBe('C:\\data\\My File.md');
  expect(localPathOf('file:///D:/x/y.png', folder)).toBe('D:\\x\\y.png');
  expect(localPathOf('out/a.png', null)).toBeNull();
  for (const href of ['\\\\server\\share\\a.png', '//server/share/a.png', '%5C%5Cserver%5Cshare%5Ca.png', '\\\\?\\C:\\a.png', '\\\\.\\C:\\a.png', 'file://server/share/a.png', 'file:////server/share/a.png', 'https://example.com/a.png', 'mailto:a@b.c', 'javascript:alert(1)', '#top', '/etc/a.png']) {
    expect([href, localPathOf(href, folder)]).toEqual([href, null]);
  }
  expect(localPathOf('a.png', '\\\\server\\share')).toBeNull();
});

test('the files of a Session are all sent and linked files, and nothing else', () => {
  const folder = 'C:\\work\\demo';
  const lines = [{ uuid: 'r1', parent: null, type: 'assistant', kind: 'reply', sidePath: false, content: [{ type: 'text', text: 'See [a](a.png) and [far](\\\\server\\x.png).' }] }] as const;

  expect([...sessionFilesOf(lines, folder)]).toEqual(['c:\\work\\demo\\a.png']);
  const named = [{ uuid: 'r1', parent: null, type: 'assistant', kind: 'reply', sidePath: false, content: [{ type: 'text', text: 'Saved `out/b.png` and D:\\shots\\c.png; ran `npm test`.' }] }] as const;
  expect([...sessionFilesOf(named, folder, ['E:\\more'])]).toEqual(['c:\\work\\demo\\out\\b.png', 'e:\\more\\out\\b.png', 'd:\\shots\\c.png']);
});
