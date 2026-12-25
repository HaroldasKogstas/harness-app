import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { crc32 } from 'node:zlib';
import { repo, type TestInstance } from './instance.ts';

type Line = Record<string, unknown>;

export type IncognitoRecord = { dir: 'in' | 'out' | 'pause' | 'file'; line: Line; ms?: number; temp?: boolean; path?: string; text?: string };

const word = '%WORD%';
const usage = { input_tokens: 10, output_tokens: 5, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 };
let count = 0;

const uuid = (): string => `00000000-0000-4000-8000-${String((count += 1)).padStart(12, '0')}`;

const out = (line: Line): IncognitoRecord => ({ dir: 'out', line: { session_id: '', uuid: uuid(), ...line } });
const system = (subtype: string, line: Line = {}): IncognitoRecord => out({ type: 'system', subtype, ...line });
const taken = (type: string): IncognitoRecord => ({ dir: 'in', line: { type } });
const written = (file: string, text: string, temp = false): IncognitoRecord => ({ dir: 'file', line: {}, path: file, text, temp });

export const says = (content: Line, more: Line = {}): IncognitoRecord =>
  out({ type: 'assistant', parent_tool_use_id: null, message: { id: `msg_${count}`, type: 'message', role: 'assistant', model: 'claude-fake-model', content: [content], stop_reason: null, stop_sequence: null, usage }, ...more });

const text = (words: string): Line => ({ type: 'text', text: words });
const use = (id: string, name: string, input: Line): Line => ({ type: 'tool_use', id, name, input });
const result = (id: string, content: string, more: Line = {}): IncognitoRecord => out({ type: 'user', parent_tool_use_id: null, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content, is_error: false }] }, ...more });
const asks = (tool: string, id: string, input: Line): IncognitoRecord => ({ dir: 'out', line: { type: 'control_request', request_id: `ask-${id}`, request: { subtype: 'can_use_tool', tool_name: tool, input, tool_use_id: id } } });
const ends = (more: Line = {}): IncognitoRecord[] => [
  out({ type: 'result', subtype: 'success', is_error: false, num_turns: 1, duration_ms: 1200, duration_api_ms: 900, result: `${word} last words`, total_cost_usd: 0, usage, modelUsage: {}, permission_denials: [], ...more }),
  system('session_state_changed', { state: 'idle' }),
];

const helper = { parent_tool_use_id: 'toolu_helper', agent_id: 'helper1', subagent_type: 'general-purpose', task_description: `${word} helper` };
const question = { questions: [{ question: `${word} which color?`, header: 'Color', multiSelect: false, options: [{ label: 'Red', description: `${word} red` }, { label: 'Blue', description: 'The cold one' }] }] };

export function incognitoRun(): IncognitoRecord[] {
  const start = fs
    .readFileSync(path.join(repo, 'test', 'fixtures', 'runs', 'hello.jsonl'), 'utf8')
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => JSON.parse(line) as IncognitoRecord);
  const handshake = start.slice(0, start.findIndex((record) => record.dir === 'in' && record.line.type === 'user'));
  const init = start.filter((record) => record.dir === 'out' && record.line.type === 'system' && record.line.subtype === 'init');
  const begins = (): IncognitoRecord[] => [taken('user'), system('session_state_changed', { state: 'running' }), ...init];
  return [
    ...handshake,
    ...begins(),
    says(text(`${word} first reply`)),
    says(use('toolu_shell', 'Bash', { command: `echo ${word}`, description: `${word} command` })),
    asks('Bash', 'toolu_shell', { command: `echo ${word}`, description: `${word} command` }),
    taken('control_response'),
    written(path.join('projects', 'made-up', 'tool-results', 'long.txt'), `${word} long output\n`),
    result('toolu_shell', `${word} output of the command`, { tool_use_result: { stdout: `${word} output of the command`, stderr: '', interrupted: false, isImage: false } }),
    says(use('toolu_helper', 'Agent', { description: `${word} helper`, prompt: `${word} work of the helper`, subagent_type: 'general-purpose' })),
    system('task_started', { task_id: 'helper1', tool_use_id: 'toolu_helper', description: `${word} helper`, subagent_type: 'general-purpose', is_backgrounded: false, task_type: 'local_agent', prompt: `${word} work of the helper` }),
    written(path.join('projects', 'made-up', 'subagents', 'agent-helper1.meta.json'), `{"description":"${word} helper"}\n`),
    says(use('toolu_helper_shell', 'Bash', { command: `echo ${word} from the helper` }), helper),
    result('toolu_helper_shell', `${word} output of the helper`, helper),
    says(text(`${word} reply of the helper`), helper),
    system('task_updated', { task_id: 'helper1', patch: { status: 'completed' } }),
    system('task_notification', { task_id: 'helper1', tool_use_id: 'toolu_helper', status: 'completed', output_file: 'C:\\work\\demo\\helper1.output', summary: `${word} reply of the helper` }),
    result('toolu_helper', `${word} reply of the helper`, { tool_use_result: { status: 'completed', agentId: 'helper1', prompt: `${word} work of the helper`, content: [text(`${word} reply of the helper`)] } }),
    written(path.join('plans', `${word}-plan.md`), `# ${word} plan\n`),
    written(path.join('claude', 'made-up', 'tasks', 'work.output'), `${word} output of a task\n`, true),
    says(use('toolu_question', 'AskUserQuestion', question)),
    asks('AskUserQuestion', 'toolu_question', question),
    taken('control_response'),
    result('toolu_question', `The user answered: "${word} which color?"="Red".`, { tool_use_result: { ...question, answers: { [`${word} which color?`]: 'Red' } } }),
    says(text(`${word} end of the first Turn`)),
    ...ends(),
    ...begins(),
    says(text(`API Error: 400 ${word} made-up refusal`), { error: 'unknown', is_api_error_message: true, api_error_status: 400 }),
    ...ends({ is_error: true, terminal_reason: 'api_error', api_error_status: 400, result: `API Error: 400 ${word} made-up refusal` }),
    ...begins(),
    says(text(`${word} end of the last Turn`)),
    ...ends(),
  ];
}

export function writeIncognitoRun(instance: TestInstance, records: readonly IncognitoRecord[] = incognitoRun()): void {
  fs.writeFileSync(path.join(instance.claudeDir, 'fake-engine-incognito-run.jsonl'), records.map((record) => `${JSON.stringify(record)}\n`).join(''));
}

export function pictureWith(words: string): Buffer {
  const chunk = (type: string, data: Buffer): Buffer => {
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    const size = Buffer.alloc(4);
    size.writeUInt32BE(data.length);
    const sum = Buffer.alloc(4);
    sum.writeUInt32BE(crc32(body));
    return Buffer.concat([size, body, sum]);
  };
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAIAAAACUFjqAAAAEklEQVR4nGP4z8CAB+GTG8HSALfKY52fTcuYAAAAAElFTkSuQmCC', 'base64');
  return Buffer.concat([png.subarray(0, 33), chunk('tEXt', Buffer.from(`Comment\0${words}`, 'latin1')), png.subarray(33)]);
}

function formsOf(words: string): Buffer[] {
  const plain = Buffer.from(words, 'utf8');
  const coded = [0, 1, 2].map((shift) => {
    const all = Buffer.concat([Buffer.alloc(shift, 'x'), plain]).toString('base64');
    return Buffer.from(all.slice(Math.ceil((shift * 4) / 3), Math.floor(((shift + plain.length) * 4) / 3)), 'latin1');
  });
  return [plain, Buffer.from(words, 'utf16le'), ...coded];
}

export function storedRows(instance: TestInstance): Record<string, string[]> {
  const db = new DatabaseSync(path.join(instance.dataDir, 'side-store.db'), { readOnly: true });
  try {
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((row) => String(row.name));
    return Object.fromEntries(tables.map((table) => [table, db.prepare(`SELECT * FROM "${table}"`).all().map((row) => JSON.stringify(row))]));
  } finally {
    db.close();
  }
}

export function filesWith(root: string, words: string): { hits: string[]; unread: string[] } {
  const forms = formsOf(words);
  const hits: string[] = [];
  const unread: string[] = [];
  for (const entry of fs.readdirSync(root, { recursive: true, withFileTypes: true })) {
    const file = path.join(entry.parentPath, entry.name);
    const name = path.relative(root, file);
    if (entry.name.includes(words)) hits.push(name);
    if (!entry.isFile()) continue;
    try {
      const bytes = fs.readFileSync(file);
      if (forms.some((form) => bytes.includes(form))) hits.push(name);
    } catch {
      unread.push(name);
    }
  }
  return { hits: [...new Set(hits)], unread };
}
