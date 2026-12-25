import { toolLine, withoutFolder } from '@harness/protocol/tools';

type Input = Readonly<Record<string, unknown>>;

const verbs: Readonly<Record<string, string>> = { Bash: 'Run', PowerShell: 'Run', Read: 'Read', Write: 'Write', Edit: 'Edit', MultiEdit: 'Edit', NotebookEdit: 'Edit', Glob: 'Find', Skill: 'Use the skill' };

const sayings: Readonly<Record<string, string>> = { AskUserQuestion: 'Ask you a question', ExitPlanMode: 'Show you the plan' };

const str = (value: unknown): string => (typeof value === 'string' ? value : '');

const firstLine = (value: string): string => value.split(/\r?\n/).find((line) => line.trim() !== '')?.trim() ?? '';

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

export function activityOf(name: string, input: unknown, cwd?: string): string {
  const saying = sayings[name];
  if (saying !== undefined) return saying;
  const values: Input = input !== null && typeof input === 'object' && !Array.isArray(input) ? (input as Input) : {};
  const description = firstLine(str(values.description));
  if (description !== '') return description;
  const { argument } = toolLine(name === 'MultiEdit' ? 'Edit' : name, values, cwd);
  if (name.startsWith('mcp__')) return argument;
  if (argument === '') return name;
  if (name === 'Grep') return `Search for ${argument}`;
  if (name === 'WebFetch') return `Fetch ${hostOf(argument)}`;
  if (name === 'WebSearch') return `Search the web for ${argument}`;
  return `${verbs[name] ?? name} ${verbs[name] === 'Run' ? withoutFolder(argument) : argument}`;
}
