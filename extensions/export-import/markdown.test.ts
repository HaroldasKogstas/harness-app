import { expect, test } from 'vitest';
import type { ListedSession, SessionModel, TranscriptLine } from '@harness/extension-api';
import { renderMarkdown } from './markdown.ts';

const at = (minute: number): string => new Date(Date.UTC(2026, 10, 1, 9, minute)).toISOString();

const user = (uuid: string, parent: string | null, kind: TranscriptLine['kind'], content: TranscriptLine['content'], minute = 0): TranscriptLine => ({ uuid, parent, type: 'user', kind, sidePath: false, content, timestamp: at(minute) });
const claude = (uuid: string, parent: string, content: TranscriptLine['content'], minute = 0): TranscriptLine => ({ uuid, parent, type: 'assistant', kind: 'reply', sidePath: false, content, model: 'claude-opus-5-5', timestamp: at(minute), cwd: 'C:\\work\\motor' });

const longOutput = `${'a'.repeat(1_600)}MIDDLE${'z'.repeat(600)}`;

const lines: TranscriptLine[] = [
  user('p1', null, 'prompt', [{ type: 'text', text: 'Make the motor louder.' }, { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AAAA' } }], 1),
  claude('t1', 'p1', [{ type: 'thinking', thinking: 'The gain knob is the place.' }]),
  claude('c1', 't1', [{ type: 'tool_use', id: 'tool-1', name: 'Bash', input: { command: 'npm test\nmore' } }]),
  user('o1', 'c1', 'tool-result', [{ type: 'tool_result', tool_use_id: 'tool-1', content: longOutput }]),
  claude('c2', 'o1', [{ type: 'tool_use', id: 'tool-2', name: 'Agent', input: { description: 'Check the knobs', prompt: 'Look at each knob.' } }]),
  user('o2', 'c2', 'tool-result', [{ type: 'tool_result', tool_use_id: 'tool-2', content: [{ type: 'text', text: 'All knobs work. ``` fence' }] }]),
  claude('c3', 'o2', [{ type: 'tool_use', id: 'tool-3', name: 'Read', input: { file_path: 'C:\\work\\motor\\shot.png' } }]),
  user('o3', 'c3', 'tool-result', [{ type: 'tool_result', tool_use_id: 'tool-3', content: [{ type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'BBBB' } }] }]),
  user('h1', 'o3', 'meta', 'Injected hook text that stays out.'),
  claude('r1', 'h1', [{ type: 'text', text: 'The motor is louder now.' }], 2),
  user('k1', 'r1', 'compaction', 'Conversation compacted'),
  user('s1', 'k1', 'compact-summary', 'The summary that stays out.'),
  user('p2', 's1', 'command', '<command-name>/model</command-name><command-args>opus</command-args>', 3),
  user('p3', 'p2', 'prompt', 'And now quieter.', 4),
  claude('r3', 'p3', [{ type: 'text', text: 'Done.' }], 5),
  user('side', 'r1', 'prompt', 'A side path Prompt that stays out.'),
];

const model = {
  sessionId: 's-1',
  file: 'C:/claude/projects/P/s-1.jsonl',
  lines,
  mainLine: ['p1', 't1', 'c1', 'o1', 'c2', 'o2', 'c3', 'o3', 'h1', 'r1', 'k1', 's1', 'p2', 'p3', 'r3'],
  sidePaths: [{ leavesAt: 'r1', lines: ['side'] }],
  turns: [],
  subagents: [],
  lastToolCall: null,
  customTitles: [],
  aiTitles: [],
  queue: [],
} as unknown as SessionModel;

const session: ListedSession = {
  sessionId: 's-1',
  file: model.file,
  name: 'Louder motor',
  project: { path: 'C:\\work\\motor', name: 'motor', folderGone: false },
  folder: 'C:\\work\\motor',
  worktree: null,
  origin: 'harness',
  device: null,
  created: Date.UTC(2026, 10, 1, 9, 1),
  lastActivity: Date.UTC(2026, 10, 1, 9, 5),
  length: 15,
  link: null,
};

test('the Markdown export holds the header, the Prompts and replies, folded thinking and output, one line per tool call, the image placeholders, and one compaction marker', async () => {
  const text = renderMarkdown(model, session);
  await expect(text).toMatchFileSnapshot('./fixtures/louder-motor.md');
  expect(text).toContain('`Bash(npm test)`');
  expect(text).toContain('`Agent(Check the knobs)`');
  expect(text).not.toContain('MIDDLE');
  expect(text).not.toContain('stays out');
  expect(text.match(/Conversation compacted/g)).toHaveLength(1);
});

test('the bundle form puts the real images in place of the placeholders', () => {
  const text = renderMarkdown(model, session, { image: (_block, index) => `![Image ${index}](images/${index}.png)` });
  expect(text).toContain('![Image 1](images/1.png)');
  expect(text).toContain('![Image 2](images/2.png)');
});

test('a tool call with backticks in its command stays one code span', () => {
  const ticks: TranscriptLine[] = [user('q1', null, 'prompt', 'Log.'), claude('q2', 'q1', [{ type: 'tool_use', id: 'b1', name: 'Bash', input: { command: 'git log --format=`%h`' } }])];
  const text = renderMarkdown({ ...model, lines: ticks, mainLine: ['q1', 'q2'], sidePaths: [] } as unknown as SessionModel, session);
  expect(text).toContain('`` Bash(git log --format=`%h`) ``');
});
