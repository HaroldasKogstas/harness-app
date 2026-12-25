import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';

type Line = Record<string, unknown>;
type RunRecord = { t?: number; dir: 'in' | 'out' | 'transcript' | 'pause' | 'hold' | 'exit' | 'file'; line: Line; ms?: number; temp?: boolean; path?: string; text?: string };

const claudeDir = process.env.CLAUDE_CONFIG_DIR;
if (claudeDir === undefined) {
  process.stderr.write('The fake Engine needs CLAUDE_CONFIG_DIR, so that it never writes into the real Claude folder.\n');
  process.exit(1);
}

if (process.argv[2] === 'agents') {
  const parentVariables = ['CLAUDECODE', 'CLAUDE_CODE_ENTRYPOINT', 'CLAUDE_CODE_SESSION_ID', 'ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'CLAUDE_CODE_OAUTH_TOKEN'];
  const leaked = Object.keys(process.env).filter((name) => parentVariables.includes(name.toUpperCase()));
  fs.appendFileSync(path.join(claudeDir, 'fake-agents-calls.jsonl'), `${JSON.stringify({ args: process.argv.slice(2), claudeFolder: claudeDir, leaked })}\n`);
  const sessions = path.join(claudeDir, 'sessions');
  for (const name of fs.existsSync(sessions) ? fs.readdirSync(sessions) : []) {
    const pid = Number(/^(\d+)\.json$/.exec(name)?.[1] ?? 0);
    if (pid === 0) continue;
    try {
      process.kill(pid, 0);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ESRCH') fs.rmSync(path.join(sessions, name), { force: true });
    }
  }
  const rows = path.join(claudeDir, 'fake-agents.json');
  process.stdout.write(fs.existsSync(rows) ? fs.readFileSync(rows, 'utf8') : '[]\n');
  process.exit(0);
}

const cliArgs = process.argv.slice(2);
if (cliArgs[0] === 'auth' || cliArgs[0] === 'mcp' || ((cliArgs[0] === '--session-id' || cliArgs[0] === '--resume') && !cliArgs.includes('--input-format'))) {
  await import('./fake-cli.ts');
  await new Promise(() => {});
}

const ephemeral = process.argv.includes('--no-session-persistence');
if (!ephemeral) fs.appendFileSync(path.join(claudeDir, 'fake-engine-starts.jsonl'), `${JSON.stringify(process.argv.slice(2))}\n`);
if (process.argv.some((arg) => arg.startsWith('--resume')) && fs.existsSync(path.join(claudeDir, 'fake-resume-fails'))) {
  process.stderr.write('No conversation found with this session ID.\n');
  process.exit(1);
}
const usageRun = path.join(claudeDir, 'fake-usage-run.jsonl');
const loginDir = process.env.CLAUDE_SECURESTORAGE_CONFIG_DIR ?? claudeDir;
const incognito = ephemeral && loginDir !== claudeDir;
const engineRun = path.join(loginDir, incognito ? 'fake-engine-incognito-run.jsonl' : 'fake-engine-run.jsonl');
const answerOnly = ephemeral && !incognito && !fs.existsSync(usageRun);
if (answerOnly && !fs.existsSync(engineRun)) process.exit(0);
const records = fs
  .readFileSync(ephemeral && !incognito && !answerOnly ? usageRun : engineRun, 'utf8')
  .split('\n')
  .filter((line) => line.trim() !== '')
  .map((line) => JSON.parse(line) as RunRecord);
const idArg = process.argv.find((arg) => arg.startsWith('--session-id=') || arg.startsWith('--resume='));
const sessionId = idArg?.slice(idArg.indexOf('=') + 1) ?? randomUUID();
const cwd = process.cwd();
const transcript = path.join(claudeDir, 'projects', cwd.replace(/[^a-zA-Z0-9]/g, '-'), `${sessionId}.jsonl`);
const requestIds = new Map<unknown, unknown>();
const uuids = new Map<unknown, unknown>();
const uuidKeys = ['uuid', 'parentUuid', 'logicalParentUuid', 'leafUuid'];
let promptUuid: unknown;
let promptContent: unknown;
const incoming: Line[] = [];
let wake: (() => void) | undefined;

const write = (line: Line): void => {
  process.stdout.write(`${JSON.stringify(line)}\n`);
};

const subtypeOf = (line: Line): unknown => (line.request as Line | undefined)?.subtype;

function appended(line: Line): boolean {
  if (line.type !== 'user' || line.shouldQuery !== false) return false;
  appendTranscript({ type: 'user', uuid: line.uuid, parentUuid: null, sessionId, cwd, timestamp: '', isSidechain: false, message: { role: 'user', content: (line.message as Line | undefined)?.content } }, true);
  return true;
}

function nextIncoming(): Promise<Line> {
  const line = incoming.shift();
  if (line !== undefined) return appended(line) ? nextIncoming() : Promise.resolve(line);
  return new Promise<void>((resolve) => (wake = resolve)).then(nextIncoming);
}

const pending = new Map<unknown, Line>();
const engineModels = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '..', 'test', 'fixtures', 'engine-models.json'), 'utf8')) as unknown;
const initRecord = records.find((record) => record.dir === 'out' && record.line.type === 'control_response' && ((record.line.response as Line | undefined)?.response as Line | undefined)?.account !== undefined);

function taskOutput(): Line {
  const file = path.join(claudeDir as string, 'fake-task-output.json');
  return fs.existsSync(file) ? (JSON.parse(fs.readFileSync(file, 'utf8')) as Line) : { output: '' };
}

function mcpStatus(): Line {
  const file = path.join(claudeDir as string, 'fake-mcp-status.json');
  return fs.existsSync(file) ? (JSON.parse(fs.readFileSync(file, 'utf8')) as Line) : { mcpServers: [] };
}

const defaultContextUsage: Line = {
  categories: [
    { id: 'messages', name: 'Messages', tokens: 1200, color: 'x', kind: 'used' },
    { id: 'free_space', name: 'Free space', tokens: 198800, color: 'x', kind: 'free' },
  ],
  totalTokens: 1200,
  maxTokens: 200000,
  rawMaxTokens: 200000,
  percentage: 0.6,
  gridRows: [],
  model: 'claude-fake-model',
  memoryFiles: [],
  mcpTools: [],
  agents: [],
  isAutoCompactEnabled: true,
  apiUsage: null,
};

function contextUsage(): Line {
  const file = path.join(claudeDir as string, 'fake-context-usage.json');
  return fs.existsSync(file) ? (JSON.parse(fs.readFileSync(file, 'utf8')) as Line) : defaultContextUsage;
}

function sideAnswer(line: Line): void {
  const request = line.request as Line;
  const file = path.join(claudeDir as string, 'fake-side-delay.txt');
  const delay = fs.existsSync(file) ? Number(fs.readFileSync(file, 'utf8')) : 0;
  const earlier = Array.isArray(request.history) ? request.history.length : 0;
  const response = `**Side answer** to: ${String(request.question)}\n\n- It read the conversation.\n- It saw ${earlier} earlier side questions.`;
  setTimeout(() => write({ type: 'control_response', response: { subtype: 'success', request_id: line.request_id, response: { response, synthetic: false } } }), delay);
}

function answer(line: Line): void {
  if (line.type === 'control_request') {
    if (subtypeOf(line) === 'side_question') return sideAnswer(line);
    const model = subtypeOf(line) === 'set_model' ? (line.request as Line).model : undefined;
    if (model !== undefined && fs.existsSync(path.join(claudeDir as string, `fake-no-model-${String(model)}`))) return write({ type: 'control_response', response: { subtype: 'error', request_id: line.request_id, error: `Model '${String(model)}' not found` } });
    if (subtypeOf(line) === 'set_permission_mode' && (line.request as Line).mode === 'bypassPermissions' && !['--allow-dangerously-skip-permissions', '--permission-mode=bypassPermissions'].some((arg) => process.argv.includes(arg))) return write({ type: 'control_response', response: { subtype: 'error', request_id: line.request_id, error: 'Cannot set permission mode to bypassPermissions because the session was not launched with --dangerously-skip-permissions' } });
    if (subtypeOf(line) === 'set_permission_mode' && fs.existsSync(path.join(claudeDir as string, `fake-no-mode-${String((line.request as Line).mode)}`))) return write({ type: 'control_response', response: { subtype: 'error', request_id: line.request_id, error: `Cannot set permission mode to ${String((line.request as Line).mode)} because it is disabled by settings or configuration` } });
    if (subtypeOf(line) === 'rewind_files') fs.appendFileSync(path.join(claudeDir as string, 'fake-rewinds.jsonl'), `${JSON.stringify(line.request)}\n`);
    const recorded = subtypeOf(line) === 'rewind_files' ? { canRewind: true, ...((line.request as Line).dry_run === true ? { filesChanged: ['C:\\work\\demo\\a.ts'] } : {}) } : subtypeOf(line) === 'initialize' ? { ...(((initRecord?.line.response as Line | undefined)?.response as Line | undefined) ?? {}), models: engineModels } : subtypeOf(line) === 'get_context_usage' ? contextUsage() : subtypeOf(line) === 'mcp_status' ? mcpStatus() : subtypeOf(line) === 'get_task_output' ? taskOutput() : {};
    const redelivery = subtypeOf(line) === 'initialize' ? { pending_permission_requests: [...pending.values()].filter((item) => subtypeOf(item) === 'can_use_tool'), pending_user_dialog_requests: [...pending.values()].filter((item) => subtypeOf(item) === 'request_user_dialog'), pending_elicitation_requests: [...pending.values()].filter((item) => subtypeOf(item) === 'elicitation') } : {};
    write({ type: 'control_response', response: { subtype: 'success', request_id: line.request_id, response: recorded, ...redelivery } });
    if (subtypeOf(line) === 'initialize') write({ type: 'system', subtype: 'background_tasks_changed', tasks: [], uuid: randomUUID(), session_id: sessionId });
  }
  if (line.type === 'control_response') pending.delete((line.response as Line | undefined)?.request_id);
}

function rewrite(line: Line): Line {
  const out: Line = { ...line };
  if ('session_id' in out) out.session_id = sessionId;
  if (out.type === 'system' && out.subtype === 'init') out.cwd = cwd;
  if (out.type === 'control_response') {
    const response = out.response as Line;
    out.response = { ...response, request_id: requestIds.get(response.request_id) ?? response.request_id, ...(line === initRecord?.line ? { response: { ...(response.response as Line), models: engineModels } } : {}) };
  }
  return out;
}

function lastUuidOf(file: string): unknown {
  try {
    const lines = fs.readFileSync(file, 'utf8').split('\n').filter((line) => line.trim() !== '');
    for (const line of lines.reverse()) {
      const uuid = (JSON.parse(line) as Line).uuid;
      if (typeof uuid === 'string') return uuid;
    }
  } catch {}
  return null;
}

let lastWritten: unknown = lastUuidOf(transcript);
const resumedRun = lastWritten !== null;
const messageIds = new Map<string, string>();
let lastRecorded: unknown = null;

function appendTranscript(line: Line, own = false): void {
  if (ephemeral) return;
  const out: Line = { ...line };
  if (own) out.parentUuid = lastWritten;
  if ('sessionId' in out) out.sessionId = sessionId;
  if ('cwd' in out) out.cwd = cwd;
  if ('timestamp' in out) out.timestamp = new Date().toISOString();
  if (promptUuid !== undefined && out.type === 'user' && typeof (out.message as Line | undefined)?.content === 'string') {
    uuids.set(out.uuid, promptUuid);
    if (typeof promptContent === 'string') out.message = { ...(out.message as Line), content: promptContent };
    promptUuid = undefined;
  }
  if (!own && resumedRun && typeof out.uuid === 'string' && !uuids.has(out.uuid)) uuids.set(out.uuid, randomUUID());
  const message = out.message as Line | undefined;
  if (!own && resumedRun && typeof message?.id === 'string') {
    if (!messageIds.has(message.id)) messageIds.set(message.id, `msg_${randomUUID()}`);
    out.message = { ...message, id: messageIds.get(message.id) };
  }
  for (const key of uuidKeys) if (uuids.has(out[key])) out[key] = uuids.get(out[key]);
  if (!own && 'parentUuid' in out && (out.parentUuid ?? null) === lastRecorded) out.parentUuid = lastWritten;
  if (typeof out.uuid === 'string') {
    lastWritten = out.uuid;
    if (!own) lastRecorded = out.uuid;
  }
  fs.mkdirSync(path.dirname(transcript), { recursive: true });
  fs.appendFileSync(transcript, `${JSON.stringify(out)}\n`);
}

if (ephemeral && process.argv.includes('--fork-session')) {
  const flag = (name: string): string | null => process.argv.find((arg) => arg.startsWith(`${name}=`))?.slice(name.length + 1) ?? null;
  const file = path.join(claudeDir, 'fake-side-delay.txt');
  const delay = fs.existsSync(file) ? Number(fs.readFileSync(file, 'utf8')) : 0;
  fs.appendFileSync(path.join(claudeDir, 'fake-side-runs.jsonl'), `${JSON.stringify(process.argv.slice(2))}\n`);
  readline
    .createInterface({ input: process.stdin })
    .on('line', (text) => {
      const line = JSON.parse(text) as Line;
      if (line.type !== 'user') return answer(line);
      const content = (line.message as Line | undefined)?.content;
      const prompt = typeof content === 'string' ? content : Array.isArray(content) ? content.map((block) => String((block as Line).text ?? '')).join('') : '';
      const question = prompt.split('Side question: ').at(-1) ?? '';
      const earlier = prompt.split('Earlier side question: ').length - 1;
      const model = flag('--model') ?? 'claude-fake-model';
      setTimeout(() => {
        write({ type: 'system', subtype: 'init', session_id: sessionId, cwd, model, tools: [], mcp_servers: [], permissionMode: 'default', apiKeySource: 'none', slash_commands: [], output_style: 'default', uuid: randomUUID() });
        write({ type: 'result', subtype: 'success', is_error: false, result: `**Side run answer** to: ${question}\n\n- It ran on ${model} with ${flag('--effort') ?? 'the default'} effort.\n- It saw ${earlier} earlier side questions.`, session_id: sessionId, duration_ms: 1, duration_api_ms: 1, num_turns: 1, total_cost_usd: 0, usage: {}, modelUsage: {}, permission_denials: [], uuid: randomUUID() });
      }, delay);
    })
    .on('close', () => process.exit(0));
  await new Promise(() => {});
}

if (answerOnly) {
  readline
    .createInterface({ input: process.stdin })
    .on('line', (text) => {
      const line = JSON.parse(text) as Line;
      if (line.type === 'user') process.exit(0);
      answer(line);
    })
    .on('close', () => process.exit(0));
  await new Promise(() => {});
}

const replaysPrompts = process.argv.includes('--replay-user-messages');
let word = '';

function lastWord(content: unknown): string {
  const text = typeof content === 'string' ? content : Array.isArray(content) ? content.map((block) => String((block as Line).text ?? '')).join(' ') : '';
  return text.trim().split(/\s+/).at(-1) ?? '';
}

function withWord(record: RunRecord): RunRecord {
  const text = JSON.stringify(record);
  return text.includes('%WORD%') ? (JSON.parse(text.replaceAll('%WORD%', word)) as RunRecord) : record;
}

function writeOwnFile(record: RunRecord): void {
  const file = path.join(record.temp === true ? (process.env.CLAUDE_CODE_TMPDIR ?? os.tmpdir()) : (claudeDir as string), record.path ?? '');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, record.text ?? '');
}

const continuing = process.env.CLAUDE_CODE_RESUME_INTERRUPTED_TURN === '1';
fs.appendFileSync(path.join(claudeDir, 'fake-engine-continue.jsonl'), `${JSON.stringify({ args: process.argv.slice(2), continuing, maxAge: process.env.CLAUDE_CODE_RESUME_INTERRUPTED_TURN_MAX_AGE_MS ?? null })}\n`);

async function replay(): Promise<void> {
  let last = 0;
  let skipPrompt = continuing;
  for (const item of records) {
    const record = withWord(item);
    if (record.dir === 'in' && skipPrompt && record.line.type === 'user') {
      skipPrompt = false;
      continue;
    }
    if (record.dir === 'in') {
      for (;;) {
        const line = await nextIncoming();
        const same = line.type === record.line.type && (line.type !== 'control_request' || subtypeOf(line) === subtypeOf(record.line));
        if (line.type === 'control_response') pending.delete((line.response as Line | undefined)?.request_id);
        if (same) {
          if (line.type === 'control_request') requestIds.set(record.line.request_id, line.request_id);
          if (line.type === 'user' && typeof line.uuid === 'string') {
            promptUuid = line.uuid;
            promptContent = (line.message as Line | undefined)?.content;
          }
          if (line.type === 'user') {
            word = lastWord((line.message as Line | undefined)?.content);
            if (replaysPrompts) write({ ...line, session_id: sessionId, parent_tool_use_id: null, uuid: line.uuid ?? randomUUID(), timestamp: new Date().toISOString(), isReplay: true });
          }
          break;
        }
        answer(line);
      }
    } else if (record.dir === 'pause') {
      await new Promise((resolve) => setTimeout(resolve, record.ms ?? 0));
    } else if (record.dir === 'exit') {
      process.stdout.write('', () => process.exit(0));
      return;
    } else if (record.dir === 'hold') {
      for (;;) {
        const line = await nextIncoming();
        answer(line);
        if (line.type === 'control_request' && subtypeOf(line) === 'interrupt') break;
      }
    } else if (record.dir === 'out') {
      const gap = Math.min(Math.max((record.t ?? last) - last, 0), 25);
      if (gap > 0) await new Promise((resolve) => setTimeout(resolve, gap));
      const line = rewrite(record.line);
      if (line.type === 'control_request' && ['can_use_tool', 'request_user_dialog', 'elicitation'].includes(String(subtypeOf(line)))) pending.set(line.request_id, line);
      write(line);
    } else if (record.dir === 'file') {
      writeOwnFile(record);
    } else {
      appendTranscript(record.line);
    }
    last = record.t ?? last;
  }
  for (;;) answer(await nextIncoming());
}

readline
  .createInterface({ input: process.stdin })
  .on('line', (text) => {
    fs.appendFileSync(path.join(claudeDir, 'fake-engine-input.jsonl'), `${text}\n`);
    incoming.push(JSON.parse(text) as Line);
    wake?.();
  })
  .on('close', () => process.exit(0));

void replay();
