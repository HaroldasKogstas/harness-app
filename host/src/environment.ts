import { execFileSync } from 'node:child_process';
import { systemTool } from '@harness/protocol/config';
import { findKey, setKey, type Environment } from '@harness/protocol/environment';

export type RegistryValue = { name: string; type: 'REG_SZ' | 'REG_EXPAND_SZ'; value: string };

export type RegistryEnvironment = {
  system: RegistryValue[];
  user: RegistryValue[];
  volatile: RegistryValue[];
  volatileSession: RegistryValue[];
};

const baseNames = [
  'ALLUSERSPROFILE',
  'CommonProgramFiles',
  'CommonProgramFiles(x86)',
  'CommonProgramW6432',
  'COMPUTERNAME',
  'ProgramData',
  'ProgramFiles',
  'ProgramFiles(x86)',
  'ProgramW6432',
  'PUBLIC',
  'SystemDrive',
  'SystemRoot',
];

function expand(env: Environment, value: string): string {
  return value.replace(/%([^%]+)%/g, (all, name: string) => {
    const key = findKey(env, name);
    return key === undefined ? all : (env[key] ?? all);
  });
}

function applyKey(env: Environment, values: RegistryValue[], appendPath: boolean): void {
  for (const type of ['REG_SZ', 'REG_EXPAND_SZ'] as const) {
    for (const { name, value } of values.filter((v) => v.type === type)) {
      const resolved = type === 'REG_EXPAND_SZ' ? expand(env, value) : value;
      const pathKey = findKey(env, 'Path');
      if (appendPath && name.toUpperCase() === 'PATH' && pathKey !== undefined) {
        env[pathKey] = resolved === '' ? (env[pathKey] ?? '') : `${env[pathKey]};${resolved}`;
      } else {
        setKey(env, name, resolved);
      }
    }
  }
}

export function buildEnvironment(registry: RegistryEnvironment, base: Environment): Environment {
  const env: Environment = { ...base };
  applyKey(env, registry.volatile, false);
  applyKey(env, registry.system, false);
  applyKey(env, registry.user, true);
  applyKey(env, registry.volatile, false);
  applyKey(env, registry.volatileSession, false);
  return env;
}

export function queryRegistry(key: string): Array<RegistryValue & { key: string }> {
  const out = execFileSync(systemTool('cmd.exe'), ['/d', '/c', 'chcp', '65001', '>nul', '&', systemTool('reg.exe'), 'query', key, '/s'], { encoding: 'utf8', windowsHide: true });
  const rows: Array<RegistryValue & { key: string }> = [];
  let current = key;
  for (const line of out.split(/\r?\n/)) {
    if (line.startsWith('HKEY_')) {
      current = line.trim();
      continue;
    }
    const match = /^ {4}(.+?) {4}(REG_SZ|REG_EXPAND_SZ)(?: {4}(.*))?$/.exec(line);
    if (match?.[1] !== undefined) {
      rows.push({ key: current, name: match[1], type: match[2] as RegistryValue['type'], value: match[3] ?? '' });
    }
  }
  return rows;
}

export function freshEnvironment(processEnv: Record<string, string | undefined>): Record<string, string | undefined> {
  const base: Environment = {};
  for (const name of baseNames) {
    const key = Object.keys(processEnv).find((item) => item.toUpperCase() === name.toUpperCase());
    const value = key === undefined ? undefined : processEnv[key];
    if (value !== undefined) base[name] = value;
  }
  try {
    const volatileKey = 'HKEY_CURRENT_USER\\Volatile Environment';
    const volatile = queryRegistry('HKCU\\Volatile Environment');
    return buildEnvironment(
      {
        system: queryRegistry('HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment'),
        user: queryRegistry('HKCU\\Environment'),
        volatile: volatile.filter((row) => row.key === volatileKey),
        volatileSession: volatile.filter((row) => row.key !== volatileKey),
      },
      base,
    );
  } catch {
    return { ...processEnv };
  }
}

export function keptEnvironment(read: () => Record<string, string | undefined>, keepMs = 10_000, now: () => number = Date.now): () => Record<string, string | undefined> {
  let kept: { at: number; env: Record<string, string | undefined> } | null = null;
  return () => {
    if (kept === null || now() - kept.at >= keepMs) kept = { at: now(), env: read() };
    return kept.env;
  };
}
