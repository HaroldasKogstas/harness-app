import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import type { DraftPart } from '@harness/protocol/draft';
import { attachError, createAttachments } from './attachments.ts';

let tmp: string;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-attachments-'));
});

afterEach(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('a pasted file is copied into the folder of its Session, a New Session page uses new-<Tab ID>, and the first send moves the copies to the new Session', () => {
  const attachments = createAttachments(path.join(tmp, 'data'));
  const image = attachments.save('s1', 'shot.png', 'image/png', Buffer.from('png'));
  expect(image).toMatchObject({ kind: 'file', text: '', name: 'shot.png', size: 3, mime: 'image/png' });
  expect(path.dirname(image.path)).toBe(path.join(tmp, 'data', 'attachments', 's1'));
  expect(fs.readFileSync(image.path, 'utf8')).toBe('png');

  const draft = attachments.save('tab:t9', 'notes.pdf', 'application/pdf', Buffer.from('pdf'));
  expect(path.dirname(draft.path)).toBe(path.join(tmp, 'data', 'attachments', 'new-t9'));
  const parts: DraftPart[] = [{ kind: 'text', text: 'Read this' }, draft];

  const moved = attachments.move('tab:t9', 's2', parts);

  const file = moved[1];
  expect(file?.kind === 'file' && path.dirname(file.path)).toBe(path.join(tmp, 'data', 'attachments', 's2'));
  expect(file?.kind === 'file' && fs.readFileSync(file.path, 'utf8')).toBe('pdf');
  expect(fs.existsSync(path.join(tmp, 'data', 'attachments', 'new-t9'))).toBe(false);
  expect(moved[0]).toEqual(parts[0]);
});

test('an attached file of the Project keeps its own path; a file from outside, and every image and audio file, goes as a copy; a folder keeps its path, and a file that is gone gives an error', async () => {
  const attachments = createAttachments(path.join(tmp, 'data'));
  const project = path.join(tmp, 'app');
  fs.mkdirSync(path.join(project, 'docs'), { recursive: true });
  fs.writeFileSync(path.join(project, 'docs', 'spec.md'), 'spec');
  fs.writeFileSync(path.join(project, 'docs', 'logo.png'), 'png');
  fs.writeFileSync(path.join(tmp, 'outside.pdf'), 'pdf');

  expect(await attachments.fromPath('s1', path.join(project, 'docs', 'spec.md'), [project])).toEqual({ kind: 'file', text: '', name: 'spec.md', path: path.join(project, 'docs', 'spec.md'), size: 4, mime: 'text/markdown' });
  expect(path.dirname((await attachments.fromPath('s1', path.join(project, 'docs', 'logo.png'), [project])).path)).toBe(path.join(tmp, 'data', 'attachments', 's1'));
  const outside = await attachments.fromPath('s1', path.join(tmp, 'outside.pdf'), [project]);
  expect(outside.mime).toBe('application/pdf');
  expect(path.dirname(outside.path)).toBe(path.join(tmp, 'data', 'attachments', 's1'));
  expect(await attachments.fromPath('s1', path.join(tmp, 'app'), [])).toMatchObject({ name: 'app', path: path.join(tmp, 'app'), size: 0 });
  expect(await attachments.fromPath('s1', path.join(tmp, 'gone.pdf'), []).catch(attachError)).toBe('the file is gone');
});

test('the sweep keeps each copy that something names and deletes the rest, and the file URL serves only copies', () => {
  const attachments = createAttachments(path.join(tmp, 'data'));
  const kept = attachments.save('s1', 'a.png', 'image/png', Buffer.from('a'));
  const gone = attachments.save('s1', 'b.png', 'image/png', Buffer.from('b'));

  attachments.sweep((file) => file === kept.path);

  expect(fs.existsSync(kept.path)).toBe(true);
  expect(fs.existsSync(gone.path)).toBe(false);
  expect(attachments.servable(kept.path)).toBe(true);
  expect(attachments.servable(path.join(tmp, 'data', 'token'))).toBe(false);
  expect(attachments.servable(path.join(tmp, 'data', 'attachments', '..', 'token'))).toBe(false);
});
