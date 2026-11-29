import type { TranscriptLine } from '@harness/extension-api';

type Line = Omit<TranscriptLine, 'sidePath'>;

const at = (second: number): string => new Date(Date.UTC(2026, 10, 1, 10, 0, second)).toISOString();

const line = (uuid: string, second: number, fields: Partial<Line>): Line => ({ uuid, parent: null, type: 'user', kind: 'user', timestamp: at(second), ...fields });
const prompt = (uuid: string, second: number): Line => line(uuid, second, { kind: 'prompt', content: 'Fix the login.' });
const reply = (uuid: string, second: number, message: string, model: string, content: Line['content'], stopReason: string | null = 'tool_use', agentId?: string): Line =>
  line(uuid, second, { type: 'assistant', kind: 'reply', messageId: message, model, content, stopReason, ...(agentId === undefined ? {} : { agentId, isSidechain: true }) });
const use = (id: string, name: string, input: Record<string, unknown>) => ({ type: 'tool_use', id, name, input });
const result = (uuid: string, second: number, id: string, text: string, error = false, agentId?: string): Line =>
  line(uuid, second, { kind: 'tool-result', content: [{ type: 'tool_result', tool_use_id: id, content: text, is_error: error }], ...(agentId === undefined ? {} : { agentId, isSidechain: true }) });

export const start = Date.parse(at(0));

export const mainLines: Line[] = [
  prompt('p1', 0),
  reply('a1', 2, 'm1', 'claude-opus-4-5', [
    use('t-read', 'Read', { file_path: 'C:\\work\\demo\\src\\auth\\tokens.ts' }),
    use('t-bash', 'Bash', { command: 'npm test -- --token=secret', description: 'Run the tests' }),
    use('t-web', 'WebFetch', { url: 'https://user:pw@example.com/path?q=1' }),
  ]),
  result('r1', 3, 't-read', 'export const token = 1;'),
  result('r2', 4, 't-bash', 'Exit code 1', true),
  result('r3', 5, 't-web', "The user doesn't want to proceed with this tool use. The tool use was rejected.", true),
  reply('a2', 7, 'm2', 'claude-sonnet-4-5', [use('t-agent', 'Agent', { description: 'Find the bug', prompt: 'Look for the bug.' })]),
  result('r4', 20, 't-agent', 'Found it.'),
  reply('a3', 22, 'm3', 'claude-sonnet-4-5', [{ type: 'text', text: 'Done.' }], 'end_turn'),
  line('h1', 23, { type: 'attachment', kind: 'attachment', attachmentType: 'hook_blocking_error' }),
  line('s1', 24, { type: 'system', kind: 'system', subtype: 'stop_hook_summary' }),
];

export const agentLines: Line[] = [
  line('k0', 8, { kind: 'user', content: 'Look for the bug.', agentId: 'k1', isSidechain: true }),
  reply('k1', 10, 'km1', 'claude-haiku-4-5', [use('t-grep', 'Grep', { pattern: 'login' })], 'tool_use', 'k1'),
  result('k2', 11, 't-grep', 'src/login.ts', false, 'k1'),
  reply('k3', 13, 'km2', 'claude-haiku-4-5', [{ type: 'text', text: 'Found it.' }], 'end_turn', 'k1'),
];

export const laterLines: Line[] = [
  prompt('p2', 30),
  reply('a4', 32, 'm4', 'claude-sonnet-4-5', [use('t-edit', 'Edit', { file_path: 'C:\\work\\demo\\src\\login.ts', old_string: 'a', new_string: 'b' })]),
];
