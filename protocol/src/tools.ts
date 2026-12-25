export type ToolLine = { label: string; argument: string; quiet: boolean };

type Input = Readonly<Record<string, unknown>>;

const quietTools = new Set(['ToolSearch', 'ReadMcpResourceTool', 'ListMcpResourcesTool']);
const fileTools = new Set(['Read', 'Write', 'Edit', 'NotebookEdit']);
const shellTools = new Set(['Bash', 'PowerShell']);

const str = (value: unknown): string => (typeof value === 'string' ? value : '');
const firstLine = (value: string): string => value.split(/\r?\n/, 1)[0]?.trim() ?? '';
const count = (value: number, word: string): string => `${value} ${word}${value === 1 ? '' : word === 'match' ? 'es' : 's'}`;
const lineCount = (value: string): number => (value === '' ? 0 : value.replace(/\r?\n$/, '').split(/\r?\n/).length);

function shortPath(file: string, cwd: string | undefined): string {
  const slashes = (value: string): string => value.replaceAll('\\', '/');
  const base = cwd === undefined ? '' : `${slashes(cwd).replace(/\/$/, '')}/`;
  const full = slashes(file);
  return base !== '/' && base !== '' && full.toLowerCase().startsWith(base.toLowerCase()) ? full.slice(base.length) : full;
}

function wait(seconds: number): string {
  if (seconds < 60) return `in ${Math.round(seconds)}s`;
  if (seconds < 3600) return `in ${Math.round(seconds / 60)}m`;
  return `in ${Math.floor(seconds / 3600)}h ${Math.round((seconds % 3600) / 60)}m`;
}

const folderStep = /^\s*(?:cd|pushd|Set-Location)\s+(?:"[^"]*"|'[^']*'|[^\s;&|]+)\s*(?:2>\s*\S+\s*)?(?:&&|;)\s*(?=[^\s\\])/i;

export const withoutFolder = (command: string): string => command.replace(folderStep, '');

const words = (value: string): string => value.replaceAll('_', ' ').trim();

const serverWords = (server: string): string => words(server.replace(/^plugin_(.+)_\1$/, '$1').replace(/^(plugin|claude_ai)_/, ''));

const tellingKeys = ['description', 'title', 'query', 'url', 'command', 'path', 'file_path', 'filename', 'element', 'text', 'code', 'function', 'prompt', 'message', 'name'];

function mcpArgument(tool: string, input: Input): string {
  const telling = tellingKeys.map((key) => str(input[key]).trim()).find((value) => value !== '');
  const says = firstLine(telling ?? words(str(input.action)));
  return says === '' ? words(tool) : `${words(tool)}: ${says}`;
}

function argumentOf(name: string, input: Input, cwd: string | undefined): string {
  if (shellTools.has(name)) return firstLine(str(input.command));
  if (fileTools.has(name)) return shortPath(str(input.file_path) || str(input.notebook_path), cwd);
  if (name === 'Grep' || name === 'Glob') return str(input.pattern);
  if (name === 'WebFetch') return str(input.url);
  if (name === 'WebSearch' || name === 'ToolSearch') return str(input.query);
  if (name === 'Agent' || name === 'Task' || name === 'Workflow') return firstLine(str(input.description));
  if (name === 'Skill') return str(input.skill);
  if (name === 'SendMessage') return `${str(input.to)}: ${firstLine(str(input.message))}`;
  if (name === 'ScheduleWakeup' && typeof input.delaySeconds === 'number') return wait(input.delaySeconds);
  if (name === 'CronCreate') return str(input.cron);
  if (name === 'CronDelete') return '';
  if (name === 'EnterWorktree') return str(input.name) || str(input.path);
  const first = Object.values(input).find((value) => typeof value === 'string');
  return firstLine(str(first));
}

export function toolLine(name: string, input: unknown, cwd?: string): ToolLine {
  const values: Input = input !== null && typeof input === 'object' && !Array.isArray(input) ? (input as Input) : {};
  const mcp = /^mcp__(.+?)__(.+)$/.exec(name);
  if (mcp?.[1] === 'harness') {
    const step = mcp[2] === 'run_as_admin' ? firstLine(str(values.command)) : mcp[2] === 'screen_prompts' ? 'read the open dialogs' : mcp[2] === 'press_prompt' ? `press "${str(values.button)}"` : null;
    if (step !== null) return { label: 'Admin', argument: step, quiet: false };
  }
  if (mcp !== null) return { label: serverWords(mcp[1] ?? name), argument: mcpArgument(mcp[2] ?? '', values), quiet: false };
  return { label: name, argument: argumentOf(name, values, cwd), quiet: quietTools.has(name) };
}

export function toolName(name: string): string {
  const { label, argument } = toolLine(name, {});
  return argument === '' ? label : `${label}: ${argument}`;
}

export function toolSummary(name: string, input: unknown, cwd?: string): string {
  const { label, argument } = toolLine(name, input, cwd);
  return argument === '' ? label : `${label}(${argument})`;
}

export function toolResult(name: string, input: unknown, output: string, isError: boolean): string | null {
  const values: Input = input !== null && typeof input === 'object' && !Array.isArray(input) ? (input as Input) : {};
  if (shellTools.has(name)) return isError ? `exit ${/exit code (\d+)/i.exec(output)?.[1] ?? '1'}` : 'exit 0';
  if (name === 'mcp__harness__run_as_admin') return /^Exit code -?\d+/.exec(output)?.[0].toLowerCase().replace('exit code', 'exit') ?? (/^Stopped at the time limit/.test(output) ? 'time limit' : /^Stopped after/.test(output) ? 'stopped' : /^The Admin mode of this Session/.test(output) ? 'no rights' : 'error');
  if (isError) return 'error';
  if (name === 'Read') return count(lineCount(output), 'line');
  if (name === 'Write') return count(lineCount(str(values.content)), 'line');
  if (name === 'Edit') return `+${lineCount(str(values.new_string))} −${lineCount(str(values.old_string))}`;
  if (name === 'Grep') return count(/^No (matches|files) found/.test(output) ? 0 : lineCount(output), 'match');
  if (name === 'Glob') return count(/^No files found/.test(output) ? 0 : lineCount(output), 'file');
  return null;
}

const strings = (value: unknown): string[] => (typeof value === 'string' ? [value] : Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []);

export const sentFiles = (input: Input): string[] => [...strings(input.files), ...strings(input.file_path), ...strings(input.path)];
