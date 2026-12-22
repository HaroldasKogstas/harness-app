export type SlashCommand = { name: string; description: string; argumentHint: string; builtin?: boolean };

export type CommandSource = 'managed' | 'user' | 'project' | 'added' | 'plugin';

export const definitionMax = 256 * 1024;

export type CommandFile = { source: CommandSource; plugin?: string; kind: 'skill' | 'command'; path: string; text: string; size: number; cut: boolean };

const unquoted = (value: string): string => {
  const trimmed = value.trim();
  const quoted = /^"(.*)"$/.exec(trimmed) ?? /^'(.*)'$/.exec(trimmed);
  return quoted === null ? trimmed : (quoted[1] ?? '');
};

export function frontMatter(text: string): { fields: Array<[string, string]>; body: string } {
  const clean = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const found = /^---[ \t]*\r?\n(?:([\s\S]*?)\r?\n)?---[ \t]*(?:\r?\n|$)/.exec(clean);
  if (found === null) return { fields: [], body: clean };
  const fields: Array<[string, string]> = [];
  for (const line of (found[1] ?? '').split(/\r?\n/)) {
    const field = /^([\w-]+):(?:[ \t]+(.*))?$/.exec(line);
    const last = fields.at(-1);
    if (field !== null) fields.push([field[1] ?? '', /^[>|][+-]?$/.test((field[2] ?? '').trim()) ? '' : unquoted(field[2] ?? '')]);
    else if (last !== undefined && line.trim() !== '' && !line.trim().startsWith('#')) {
      const item = /^\s*-\s+(.*)$/.exec(line);
      const part = item === null ? line.trim() : unquoted(item[1] ?? '');
      last[1] = last[1] === '' ? part : `${last[1]}${item === null ? ' ' : ', '}${part}`;
    }
  }
  return { fields, body: clean.slice(found[0].length) };
}

export type HarnessRoute = { target: string; description: string; argumentHint: string; extension?: string };

const route = (target: string, description: string, argumentHint = '', extension?: string): HarnessRoute => ({ target, description, argumentHint, ...(extension === undefined ? {} : { extension }) });

export const harnessRoutes: Readonly<Record<string, HarnessRoute>> = {
  model: route('prompt.model', 'Open the model menu, or set the model', '[name]'),
  effort: route('prompt.effort', 'Open the effort menu, or set the effort', '[level]'),
  fast: route('prompt.fast', 'Switch fast mode for the Session', '[on|off]'),
  plan: route('prompt.plan', 'Set plan mode, and send the task', '[task]'),
  copy: route('core.copy', 'Copy the Markdown of the Nth latest reply', '[N]'),
  help: route('core.help', 'Show all commands and the keys'),
  'rate-limit-options': route('limits.options', 'Show the Limit options'),
  diff: route('diff-review.toggle', 'Open or close the Diff pane', '', 'diff-review'),
  login: route('dialogs.login', 'Run claude auth login in a Terminal'),
  logout: route('dialogs.logout', 'Run claude auth logout in a Terminal'),
  plugin: route('dialogs.plugin', 'Manage plugins'),
  permissions: route('dialogs.permissions', 'Manage the permission rules'),
  hooks: route('dialogs.hooks', 'Manage the hooks'),
  memory: route('dialogs.memory', 'Edit the memory files'),
  skills: route('dialogs.skills', 'List the skills'),
  'auto-mode-setup': route('dialogs.auto-mode-setup', 'Set up auto mode'),
  rewind: route('forks.rewind', 'Open the rewind menu'),
  branch: route('forks.branch', 'Make a Fork at the end of the Session', '[name]'),
  fork: route('forks.fork', 'Make a Fork at the end of the Session', '[prompt]'),
  rename: route('sessions.rename', 'Rename the Session', '[name]'),
  move: route('sessions.move', 'Move the Session to another Project', '[Project or folder]'),
  'admin-mode': route('sessions.admin-mode', 'Turn Admin mode on or off, or show it', '[on|off]'),
  'keep-going': route('sessions.keep-going', 'Turn Keep going on or off, or show it', '[on|off]'),
  'keep-warm': route('sessions.keep-warm', 'Keep the prompt cache of the Session warm, or turn it off', '[how long] [interval] | off | all'),
  autocompact: route('sessions.autocompact', 'Set the Auto-compact window of the Session, or show it', '[auto|<size>|default]'),
  btw: route('sessions.side-chat', 'Ask the agent a side question while it works, in the Side chat', '[question]'),
  'remote-control': route('sessions.remote-control', 'Connect the Session to claude.ai and the Claude app, or disconnect it', '[name]'),
  rc: route('sessions.remote-control', 'Short for /remote-control: connect the Session to the Claude app, or disconnect it', '[name]'),
  clear: route('tabs.clear', 'Make a new Session in the same Tab'),
  exit: route('tabs.exit', 'Close the Tab and stop the Engine'),
  background: route('tabs.background', 'Close the Tab, and keep the Session running'),
  resume: route('sidebar.resume', 'Find a Session, or open one', '[id or name]'),
  context: route('rail.context', 'Open the Context Module'),
  mcp: route('rail.mcp', 'Open the MCP servers Module'),
  tasks: route('rail.tasks', 'Open the Background tasks Module'),
  stop: route('engines.stop', 'Stop the Engine of the Session'),
  'add-dir': route('engines.add-dir', 'Add a folder to the Session', '[path]'),
  config: route('settings.open', 'Open the Settings page'),
  devices: route('devices.open', 'Open the Devices page'),
  status: route('settings.engine', 'Open the Engine section of the Settings page'),
  export: route('export-import.export', 'Write the Markdown export', '[file]', 'export-import'),
  stats: route('stats.page', 'Open the Stats page', '', 'stats'),
  usage: route('stats.usage', 'Show the usage of this Session', '', 'stats'),
  cost: route('stats.cost', 'Show the cost of this Session', '', 'stats'),
  storage: route('storage.page', 'Open the Storage page', '', 'storage'),
};

export const engineCommands = ['goal', 'loop', 'subtask', 'recap'] as const;

export const commandFolder = (folder: string): string => folder.replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase();

export function matchRank(name: string, query: string): number | null {
  if (query === '') return 0;
  const lower = name.toLowerCase();
  const q = query.toLowerCase();
  if (lower.startsWith(q) || lower.slice(lower.lastIndexOf(':') + 1).startsWith(q)) return 0;
  for (const found of lower.matchAll(/[-_:\s.]/g)) if (lower.startsWith(q, (found.index ?? 0) + 1)) return 1;
  return null;
}

export function parseSlash(text: string): { name: string; arg: string } | null {
  const found = /^\s*\/([^\s/]+)(?:\s+([\s\S]*))?$/.exec(text);
  if (found === null) return null;
  return { name: found[1] ?? '', arg: (found[2] ?? '').trim() };
}
