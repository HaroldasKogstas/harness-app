import { expect, test } from 'vitest';
import { refusal } from './gate.ts';

test('a refusal names the share with its label, and a thing that no share allows keeps its own text', () => {
  expect(refusal({ type: 'ext-watch', watch: 4, extension: 'git', data: 'repos' }, 'git', 'desk-pc')).toEqual([
    { type: 'remote-refused', kind: 'ext-watch', share: 'git', text: 'desk-pc does not share Git with this Device.' },
    { type: 'ext-data', watch: 4, error: 'desk-pc does not share Git with this Device.' },
  ]);
  expect(refusal({ type: 'ext-call', call: 7, extension: 'stats', action: 'read', input: null }, 'stats', 'desk-pc')[1]).toEqual({ type: 'ext-result', call: 7, error: 'desk-pc does not share Stats with this Device.' });
  expect(refusal({ type: 'open-remote', device: '6f1c2a90-3b4d-4e5f-8a7b-1c2d3e4f5a6b', view: 'window' }, 'window', 'desk-pc')[0]).toMatchObject({ share: 'sessions', text: 'desk-pc does not share Sessions with this Device.' });
  expect(refusal({ type: 'quit' } as never, 'never', 'desk-pc')[0]).toMatchObject({ share: 'never', text: 'This needs the Harness window on desk-pc.' });
  expect(refusal({ type: 'path-kind', id: 2, path: 'C:\\work\\demo' } as never, 'files', 'desk-pc', 'desk-pc shares only the files of its Projects.')[0]).toMatchObject({ text: 'desk-pc shares only the files of its Projects.', id: 2 });
});
