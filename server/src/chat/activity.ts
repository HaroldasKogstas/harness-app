import { toolLine } from '@harness/protocol/tools';

type Input = Readonly<Record<string, unknown>>;

const verbs: Readonly<Record<string, string>> = { Bash: 'Run', PowerShell: 'Run', Read: 'Read', Write: 'Write', Edit: 'Edit', MultiEdit: 'Edit', NotebookEdit: 'Edit', Glob: 'Find', Skill: 'Use the skill' };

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
  const values: Input = input !== null && typeof input === 'object' && !Array.isArray(input) ? (input as Input) : {};
  const description = firstLine(str(values.description));
  if (description !== '') return description;
  const mcp = /^mcp__.+?__(.+)$/.exec(name);
  if (mcp !== null) return `${mcp[1] ?? name} ${firstLine(str(Object.values(values).find((value) => typeof value === 'string')))}`.trim();
  const { argument } = toolLine(name === 'MultiEdit' ? 'Edit' : name, values, cwd);
  if (argument === '') return name;
  if (name === 'Grep') return `Search for ${argument}`;
  if (name === 'WebFetch') return `Fetch ${hostOf(argument)}`;
  if (name === 'WebSearch') return `Search the web for ${argument}`;
  return `${verbs[name] ?? name} ${argument}`;
}
