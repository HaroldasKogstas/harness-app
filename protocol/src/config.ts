import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseJson } from './files.ts';
import { scratchFolderName } from './launch.ts';
import { Settings } from './settings.ts';

export type HarnessConfig = {
  dataDir: string;
  port: number;
  pipeName: string;
  claudeFolder: string;
  tokenFile: string;
  logsDir: string;
  settingsFile: string;
  scratchFolder: string;
  settingsProblem: string | null;
};

export class ConfigError extends Error {}

const HandEditSettings = Settings.pick({ port: true, pipeName: true, claudeFolder: true });

const handEditKeys = ['port', 'pipeName', 'claudeFolder'] as const;

export const sidVariable = 'HARNESS_USER_SID';

let cachedSid: string | undefined;

export function defaultClaudeFolder(): string {
  return path.join(os.homedir(), '.claude');
}

export function defaultPipeName(): string {
  return `\\\\.\\pipe\\harness-${userSid()}`;
}

export function systemTool(name: string): string {
  return path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', name);
}

export function userSid(): string {
  cachedSid ??= process.env[sidVariable];
  if (cachedSid === undefined) {
    const out = execFileSync(systemTool('whoami.exe'), ['/user', '/fo', 'csv', '/nh'], { encoding: 'utf8', windowsHide: true });
    const sid = /"(S-1-[\d-]+)"/.exec(out)?.[1];
    if (sid === undefined) throw new ConfigError('Cannot read the user SID from whoami.');
    cachedSid = sid;
  }
  return cachedSid;
}

function readSettings(file: string): { given: Record<string, unknown>; problem: string | null } {
  let text: string;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch {
    return { given: {}, problem: null };
  }
  let json: unknown;
  try {
    json = parseJson(text);
  } catch {
    return { given: {}, problem: `${file} is not valid JSON.` };
  }
  const parsed = HandEditSettings.safeParse(json);
  const bad = parsed.success ? [] : parsed.error.issues.map((issue) => issue.path[0]);
  const given = Object.fromEntries(Object.entries(json ?? {}).filter(([key]) => !bad.includes(key)));
  return { given, problem: parsed.success ? null : `${file} has a bad hand-edit setting: ${parsed.error.message}` };
}

export function loadConfig(env: Record<string, string | undefined>): HarnessConfig {
  const moved = env.HARNESS_DATA_DIR;
  const localAppData = env.LOCALAPPDATA ?? path.join(os.homedir(), 'AppData', 'Local');
  const dataDir = moved ?? path.join(localAppData, 'Harness');
  const settingsFile = path.join(dataDir, 'settings.json');
  const { given, problem } = readSettings(settingsFile);
  if (moved !== undefined) {
    if (problem !== null) throw new ConfigError(problem);
    const missing = handEditKeys.filter((key) => given[key] === undefined);
    if (missing.length > 0) {
      throw new ConfigError(`HARNESS_DATA_DIR is set, so ${settingsFile} must give ${missing.join(', ')}.`);
    }
  }
  const settings = HandEditSettings.parse(given);
  return {
    dataDir,
    port: settings.port,
    pipeName: settings.pipeName ?? defaultPipeName(),
    claudeFolder: settings.claudeFolder ?? defaultClaudeFolder(),
    tokenFile: path.join(dataDir, 'token'),
    logsDir: path.join(dataDir, 'logs'),
    settingsFile,
    scratchFolder: path.join(os.tmpdir(), scratchFolderName),
    settingsProblem: problem,
  };
}

