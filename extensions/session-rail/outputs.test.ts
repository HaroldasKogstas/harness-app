import { expect, test } from 'vitest';
import type { TranscriptLine } from '@harness/extension-api';
import { outputsOf } from './outputs.ts';

let n = 0;
const reply = (content: TranscriptLine['content']): TranscriptLine => ({ uuid: `l${n++}`, parent: null, type: 'assistant', kind: 'reply', sidePath: false, content });
const tool = (name: string, input: Record<string, unknown>): TranscriptLine => reply([{ type: 'tool_use', id: `t${n}`, name, input }]);

const repo = 'C:\\work\\demo';
const exists = (file: string): boolean => !file.includes('gone');

test('the files that Claude wrote, sent, or linked show newest first, once each, with their folder', () => {
  const lines = [
    tool('Write', { file_path: 'C:\\notes\\plan.md' }),
    tool('SendUserFile', { files: ['C:\\notes\\chart.png'] }),
    reply([{ type: 'text', text: 'See [the report](C:\\notes\\report.pdf) and [the plan](C:\\notes\\plan.md).' }]),
    tool('Read', { file_path: 'C:\\notes\\read-only.md' }),
  ];

  expect(outputsOf(lines, { gitRoot: null, exists })).toEqual([
    { path: 'C:\\notes\\plan.md', name: 'plan.md', folder: 'C:\\notes', exists: true },
    { path: 'C:\\notes\\report.pdf', name: 'report.pdf', folder: 'C:\\notes', exists: true },
    { path: 'C:\\notes\\chart.png', name: 'chart.png', folder: 'C:\\notes', exists: true },
  ]);
});

test('inside the git repo of the Project only documents and media files show, so code edits stay in the diff', () => {
  const lines = [tool('Write', { file_path: `${repo}\\src\\main.ts` }), tool('Write', { file_path: `${repo}\\docs\\guide.md` }), tool('Write', { file_path: `${repo}\\out\\clip.mp4` })];

  expect(outputsOf(lines, { gitRoot: repo, exists }).map((output) => output.name)).toEqual(['clip.mp4', 'guide.md']);
  expect(outputsOf(lines, { gitRoot: null, exists }).map((output) => output.name)).toEqual(['clip.mp4', 'guide.md', 'main.ts']);
});

test('at most 50 files show, and a file that no longer exists is marked', () => {
  const lines = [tool('Write', { file_path: 'C:\\notes\\gone.md' }), ...Array.from({ length: 60 }, (_, i) => tool('Write', { file_path: `C:\\notes\\f${i}.txt` }))];

  const outputs = outputsOf(lines, { gitRoot: null, exists });

  expect(outputs).toHaveLength(50);
  expect(outputs[0]?.name).toBe('f59.txt');
  expect(outputsOf([tool('Write', { file_path: 'C:\\notes\\gone.md' })], { gitRoot: null, exists })).toEqual([{ path: 'C:\\notes\\gone.md', name: 'gone.md', folder: 'C:\\notes', exists: false }]);
});

test('a link with a bad percent escape keeps its raw text, and the other files still show', () => {
  const lines = [tool('Write', { file_path: 'C:\\x\\plan.md' }), reply([{ type: 'text', text: 'See [the report](C:/x/100%.md).' }])];

  expect(outputsOf(lines, { gitRoot: null, exists }).map((output) => output.path)).toEqual(['C:\\x\\100%.md', 'C:\\x\\plan.md']);
});

test('a SendUserFile call with file_path or path lists its file, as the sent-file card does', () => {
  const lines = [tool('SendUserFile', { file_path: 'C:\\x\\a.png' }), tool('SendUserFile', { path: 'C:\\x\\b.png' })];

  expect(outputsOf(lines, { gitRoot: null, exists }).map((output) => output.name)).toEqual(['b.png', 'a.png']);
});

test('a file that Claude wrote with forward slashes and then linked shows once, with backslashes', () => {
  const lines = [tool('Write', { file_path: 'C:/notes/plan.md' }), reply([{ type: 'text', text: 'See [the plan](C:/notes/plan.md).' }])];

  expect(outputsOf(lines, { gitRoot: null, exists })).toEqual([{ path: 'C:\\notes\\plan.md', name: 'plan.md', folder: 'C:\\notes', exists: true }]);
});
