import path from 'node:path';

export type Environment = Record<string, string>;

const tokenNames = ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'CLAUDE_CODE_OAUTH_TOKEN'];

const cleanNames = new Set(
  [
    'CLAUDE_CODE_ENTRYPOINT',
    'CLAUDECODE',
    'CLAUDE_CODE_SESSION_ID',
    'CLAUDE_CODE_HOST_SESSION_ID',
    'CLAUDE_CODE_MESSAGING_SOCKET',
    'CLAUDE_CODE_MESSAGING_TOKEN',
    'CLAUDE_CONFIG_DIR',
    ...tokenNames,
  ].map((name) => name.toUpperCase()),
);

export function findKey(env: Environment, name: string): string | undefined {
  const upper = name.toUpperCase();
  return Object.keys(env).find((key) => key.toUpperCase() === upper);
}

export function setKey(env: Environment, name: string, value: string): void {
  env[findKey(env, name) ?? name] = value;
}

export function childEnvironment(
  fresh: Record<string, string | undefined>,
  options: { claudeFolder: string; defaultClaudeFolder: string; named: Record<string, string | undefined> },
): Environment {
  const env: Environment = {};
  for (const [name, value] of Object.entries(fresh)) {
    if (value !== undefined && !cleanNames.has(name.toUpperCase())) env[name] = value;
  }
  if (path.resolve(options.claudeFolder).toLowerCase() !== path.resolve(options.defaultClaudeFolder).toLowerCase()) {
    env.CLAUDE_CONFIG_DIR = options.claudeFolder;
  }
  for (const [name, value] of Object.entries(options.named)) {
    if (value !== undefined && !tokenNames.includes(name.toUpperCase())) setKey(env, name, value);
  }
  return env;
}
