import { findKey, setKey, type Environment } from '@harness/protocol/environment';
import type { Ffi, Handle } from '@harness/protocol/jobs';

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

type RegistryCalls = {
  RegOpenKeyExW(root: Handle, key: Buffer, options: number, access: number, opened: Buffer): number;
  RegEnumValueW(key: Handle, index: number, name: Buffer, nameLength: Buffer, reserved: Handle, type: Buffer, data: Buffer, dataLength: Buffer): number;
  RegEnumKeyExW(key: Handle, index: number, name: Buffer, nameLength: Buffer, reserved: Handle, className: Handle, classLength: Handle, written: Handle): number;
  RegCloseKey(key: Handle): number;
};

const roots: Record<string, Handle> = { HKCU: 0xffffffff80000001n, HKLM: 0xffffffff80000002n };
const readAccess = 0x20019;
const moreData = 234;
const nameChars = 16_384;
const dataBytes = 65_536;
const valueTypes: Record<number, RegistryValue['type']> = { 1: 'REG_SZ', 2: 'REG_EXPAND_SZ' };

let calls: RegistryCalls | undefined;

function loadCalls(): RegistryCalls {
  const registry = new (process.getBuiltinModule('node:ffi') as Ffi).DynamicLibrary('advapi32.dll');
  const signatures: Record<keyof RegistryCalls, string[]> = {
    RegOpenKeyExW: ['pointer', 'buffer', 'uint32', 'uint32', 'buffer'],
    RegEnumValueW: ['pointer', 'uint32', 'buffer', 'buffer', 'pointer', 'buffer', 'buffer', 'buffer'],
    RegEnumKeyExW: ['pointer', 'uint32', 'buffer', 'buffer', 'pointer', 'pointer', 'pointer', 'pointer'],
    RegCloseKey: ['pointer'],
  };
  return Object.fromEntries(Object.entries(signatures).map(([name, args]) => [name, registry.getFunction(name, { arguments: args, return: 'int32' })])) as unknown as RegistryCalls;
}

export function queryRegistry(key: string): Array<RegistryValue & { key: string }> {
  calls ??= loadCalls();
  const { RegOpenKeyExW, RegEnumValueW, RegEnumKeyExW, RegCloseKey } = calls;
  const [root = '', ...rest] = key.split('\\');
  const opened = Buffer.alloc(8);
  const failed = RegOpenKeyExW(roots[root] ?? 0n, Buffer.from(`${rest.join('\\')}\0`, 'utf16le'), 0, readAccess, opened);
  if (failed !== 0) throw new Error(`Windows did not open the registry key ${key} (error ${failed}).`);
  const handle = opened.readBigUInt64LE();
  const rows: Array<RegistryValue & { key: string }> = [];
  const name = Buffer.alloc(nameChars * 2);
  const nameLength = Buffer.alloc(4);
  const type = Buffer.alloc(4);
  const data = Buffer.alloc(dataBytes);
  const dataLength = Buffer.alloc(4);
  const nameText = (): string => name.toString('utf16le', 0, nameLength.readUInt32LE() * 2);
  try {
    for (let index = 0; ; index += 1) {
      nameLength.writeUInt32LE(nameChars);
      dataLength.writeUInt32LE(dataBytes);
      const ended = RegEnumValueW(handle, index, name, nameLength, 0n, type, data, dataLength);
      if (ended === moreData) continue;
      if (ended !== 0) break;
      const kind = valueTypes[type.readUInt32LE()];
      if (kind !== undefined && nameText() !== '') rows.push({ key, name: nameText(), type: kind, value: data.toString('utf16le', 0, dataLength.readUInt32LE()).split('\0')[0] ?? '' });
    }
    for (let index = 0; ; index += 1) {
      nameLength.writeUInt32LE(nameChars);
      if (RegEnumKeyExW(handle, index, name, nameLength, 0n, 0n, 0n, 0n) !== 0) break;
      rows.push(...queryRegistry(`${key}\\${nameText()}`));
    }
  } finally {
    RegCloseKey(handle);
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
    const volatileKey = 'HKCU\\Volatile Environment';
    const volatile = queryRegistry(volatileKey);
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
