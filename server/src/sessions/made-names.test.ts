import { expect, test } from 'vitest';
import type { TranscriptLine } from '@harness/extension-api';
import { cleanName, nameInput } from './made-names.ts';

type Line = Omit<TranscriptLine, 'sidePath'>;

const line = (uuid: string, parent: string | null, kind: TranscriptLine['kind'], content: string, extra: Partial<Line> = {}): Line => ({ uuid, parent, type: kind === 'reply' ? 'assistant' : 'user', kind, content, ...extra });

test('the name input holds the Project, the branch, the skill with the start of its text, the first Prompts, and the start of the first reply, and none of the Subagent lines', () => {
  const lines = [
    line('s1', null, 'command', '<command-message>prepare-for-merge</command-message>\n<command-name>/prepare-for-merge</command-name>', { gitBranch: 'feature/lighthouse-beam' }),
    line('s2', 's1', 'meta', `I am about to merge this branch.\n\n${'x'.repeat(400)}`, { isMeta: true }),
    line('r1', 's2', 'reply', 'Scope against `dev` is very large.'),
    line('a1', 'r1', 'prompt', 'A Subagent ask', { isSidechain: true }),
    line('p1', 'r1', 'prompt', 'go'),
  ];

  expect(nameInput(lines, 'the-motor')).toBe(
    [
      'Project: the-motor',
      'Git branch: feature/lighthouse-beam',
      'Skill: /prepare-for-merge',
      `Start of the skill text: I am about to merge this branch. ${'x'.repeat(267)}…`,
      'Prompt: go',
      'Start of the first reply: Scope against `dev` is very large.',
    ].join('\n'),
  );
  expect(nameInput(lines.slice(2, 4), 'the-motor')).toBeNull();
  expect(nameInput(lines.slice(0, 2), 'the-motor')).not.toBeNull();
  expect(nameInput(lines.slice(0, 2), 'the-motor', true)).toBeNull();
});

test('a clean name is the first line of the answer with no quotes, no label, and no final period, and a slash command is no name', () => {
  expect(cleanName('\n"Prepare lighthouse-beam branch for merge."\nMore')).toBe('Prepare lighthouse-beam branch for merge');
  expect(cleanName('Title: **Fix the login check**')).toBe('Fix the login check');
  expect(cleanName('/prepare-for-merge')).toBeNull();
  expect(cleanName('  ')).toBeNull();
  expect(cleanName('fix the login check')).toBe('Fix the login check');
});
