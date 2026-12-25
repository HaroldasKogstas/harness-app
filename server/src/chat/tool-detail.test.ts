import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, expect, test } from 'vitest';
import type { ContentBlock, SessionModel } from '@harness/extension-api';
import { createReading, readBuffer } from '../transcript/lines.ts';
import { readSession } from '../transcript/reader.ts';
import { promptMedia, toolDetail, toolFile, toolMedia } from './tool-detail.ts';

let tmp: string;
let model: SessionModel;
let sent: string;
const png = Buffer.from('made-up png').toString('base64');

beforeAll(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-tool-detail-'));
  sent = path.join(tmp, 'report.wav');
  fs.writeFileSync(sent, 'made-up audio');
  const base = { isSidechain: false, entrypoint: 'cli', cwd: 'C:\work\demo', sessionId: 's1', timestamp: '2026-10-14T09:00:00.000Z' };
  const lines = [
    { ...base, type: 'user', uuid: 'p1', parentUuid: null, origin: { kind: 'human' }, message: { role: 'user', content: 'Edit it.' } },
    { ...base, type: 'assistant', uuid: 'a1', parentUuid: 'p1', message: { id: 'm1', role: 'assistant', content: [{ type: 'tool_use', id: 'edit-1', name: 'Edit', input: { file_path: 'C:\work\demo\a.ts', old_string: 'a', new_string: 'b' } }] } },
    { ...base, type: 'user', uuid: 'r1', parentUuid: 'a1', toolUseResult: { structuredPatch: [{ oldStart: 3, newStart: 3, lines: ['-a', '+b'] }] }, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'edit-1', content: 'Done.' }] } },
    { ...base, type: 'assistant', uuid: 'a2', parentUuid: 'r1', message: { id: 'm2', role: 'assistant', content: [{ type: 'tool_use', id: 'shot-1', name: 'mcp__browser__shot', input: {} }] } },
    { ...base, type: 'user', uuid: 'r2', parentUuid: 'a2', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'shot-1', content: [{ type: 'text', text: 'A shot.' }, { type: 'image', source: { type: 'base64', media_type: 'image/png', data: png } }] }] } },
    { ...base, type: 'assistant', uuid: 'a3', parentUuid: 'r2', message: { id: 'm3', role: 'assistant', content: [{ type: 'tool_use', id: 'send-1', name: 'SendUserFile', input: { files: [sent] } }] } },
    { ...base, type: 'assistant', uuid: 'a4', parentUuid: 'a3', message: { id: 'm4', role: 'assistant', content: [{ type: 'tool_use', id: 'send-2', name: 'SendUserFile', input: { file_path: sent } }] } },
    { ...base, type: 'assistant', uuid: 'a5', parentUuid: 'a4', message: { id: 'm5', role: 'assistant', content: [{ type: 'tool_use', id: 'send-3', name: 'SendUserFile', input: { files: ['\\\\attacker.example@80\\s\\x.wav', 'report.wav'] } }] } },
  ];
  const file = path.join(tmp, 's1.jsonl');
  fs.writeFileSync(file, lines.map((line) => `${JSON.stringify(line)}\n`).join(''));
  model = await readSession(file);
});

afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

test('the detail of a tool call has its input, its result parts with image links, the toolUseResult of an Edit, and the files that it sends', async () => {
  expect(await toolDetail(model, 's1', 'edit-1')).toEqual({
    input: { file_path: 'C:\work\demo\a.ts', old_string: 'a', new_string: 'b' },
    result: [{ kind: 'text', text: 'Done.' }],
    error: false,
    meta: { structuredPatch: [{ oldStart: 3, newStart: 3, lines: ['-a', '+b'] }] },
    files: [],
  });
  expect((await toolDetail(model, 's1', 'shot-1'))?.result).toEqual([
    { kind: 'text', text: 'A shot.' },
    { kind: 'image', mime: 'image/png', src: '/tool-media?session=s1&tool=shot-1&index=0' },
  ]);
  expect((await toolDetail(model, 's1', 'send-1'))?.files).toEqual([{ path: sent, name: 'report.wav', size: 13, mime: 'audio/wav', src: '/tool-file?session=s1&tool=send-1&index=0' }]);
  expect(await toolDetail(model, 's1', 'none')).toBeNull();
});

test('a SendUserFile call with file_path gives its file in the card, as in Outputs', async () => {
  expect((await toolDetail(model, 's1', 'send-2'))?.files.map((file) => file.path)).toEqual([sent]);
  expect(toolFile(model, 'send-2', 0)).toBe(sent);
});

test('the media and file routes give only the images of that result and the files that the call names', async () => {
  expect(await toolMedia(model, 'shot-1', 0)).toEqual({ mime: 'image/png', body: Buffer.from('made-up png') });
  expect(await toolMedia(model, 'shot-1', 1)).toBeNull();
  expect(toolFile(model, 'send-1', 0)).toBe(sent);
  expect(toolFile(model, 'send-1', 1)).toBeNull();
  expect(toolFile(model, 'edit-1', 0)).toBeNull();
});

test('the lines hold no picture data: each picture comes from its place in the file, also after the file grows and after it is written again', async () => {
  const file = path.join(tmp, 's2.jsonl');
  const base = { isSidechain: false, sessionId: 's2', timestamp: '2026-10-14T09:00:00.000Z' };
  const image = (text: string, first: boolean) => {
    const data = Buffer.from(text).toString('base64');
    return { type: 'image', source: first ? { type: 'base64', data, media_type: 'image/png' } : { type: 'base64', media_type: 'image/jpeg', data } };
  };
  const prompt = { ...base, type: 'user', uuid: 'p1', parentUuid: null, origin: { kind: 'human' }, message: { role: 'user', content: [image('ąone', false), { type: 'text', text: 'Say "data":"no picture" ąčę.' }, image('two', true)] } };
  const thought = { ...base, type: 'assistant', uuid: 'a1', parentUuid: 'p1', message: { id: 'm1', role: 'assistant', content: [{ type: 'thinking', thinking: '', signature: 'c2lnbmF0dXJl' }, { type: 'tool_use', id: 'shot-2', name: 'mcp__browser__shot', input: { data: 'plain' } }] } };
  const result = { ...base, type: 'user', uuid: 'r1', parentUuid: 'a1', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'shot-2', content: [image('three', true), image('four', true)] }] } };
  const write = (lines: object[]) => fs.writeFileSync(file, lines.map((line) => `${JSON.stringify(line)}\n`).join(''));
  const pictures = async () => {
    const read = await readSession(file);
    const bodies = [await promptMedia(read, 'p1', 0), await promptMedia(read, 'p1', 1), await toolMedia(read, 'shot-2', 0), await toolMedia(read, 'shot-2', 1)];
    return { read, texts: bodies.map((media) => media?.body.toString() ?? null) };
  };

  write([prompt, thought]);
  const first = await pictures();
  expect(first.texts).toEqual(['ąone', 'two', null, null]);
  expect((first.read.lines[0]?.content as ContentBlock[])[1]).toEqual({ type: 'text', text: 'Say "data":"no picture" ąčę.' });
  expect(first.read.lines[1]?.content).toEqual([{ type: 'thinking', thinking: '', signature: '' }, { type: 'tool_use', id: 'shot-2', name: 'mcp__browser__shot', input: { data: 'plain' } }]);

  fs.appendFileSync(file, `${JSON.stringify(result)}\n`);
  const grown = await pictures();
  expect(grown.texts).toEqual(['ąone', 'two', 'three', 'four']);
  expect(JSON.stringify(grown.read.lines)).not.toContain(Buffer.from('three').toString('base64'));

  write([{ ...prompt, uuid: 'p0' }, { ...prompt, parentUuid: 'p0' }, thought, result]);
  expect((await pictures()).texts).toEqual(['ąone', 'two', 'three', 'four']);
  fs.writeFileSync(file, 'gone\n');
  expect(await toolMedia(grown.read, 'shot-2', 0)).toBeNull();
});

test('a line that ends in the middle of a picture is no line, and the read goes on', () => {
  const read = createReading();
  readBuffer(Buffer.from('{"type":"user","uuid":"u1","message":{"content":[{"type":"image","source":{"type":"base64","data":"AAAA\n{"type":"assistant","uuid":"a1","message":{"content":[{"type":"thinking","thinking":"","signature":"AAAA\n{"type":"user","uuid":"u2","message":{"content":"Fix the build."}}\n'), read);
  expect(read.lines.map((line) => line.uuid)).toEqual(['u2']);
});

test('a sent file with a UNC path or no drive letter is never opened: no size in the card and no file for the route', async () => {
  expect((await toolDetail(model, 's1', 'send-3'))?.files.map((file) => [file.name, file.size])).toEqual([
    ['x.wav', null],
    ['report.wav', null],
  ]);
  expect(toolFile(model, 'send-3', 0)).toBeNull();
  expect(toolFile(model, 'send-3', 1)).toBeNull();
});
