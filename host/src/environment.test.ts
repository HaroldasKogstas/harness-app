import { execFileSync } from 'node:child_process';
import { systemTool } from '@harness/protocol/config';
import { describe, expect, test } from 'vitest';
import { buildEnvironment, freshEnvironment, keptEnvironment, queryRegistry } from './environment.ts';

describe('buildEnvironment', () => {
  test('expands the registry values as Explorer does, and the user Path follows the system Path', () => {
    const env = buildEnvironment(
      {
        system: [
          { name: 'windir', type: 'REG_EXPAND_SZ', value: '%SystemRoot%' },
          { name: 'Path', type: 'REG_EXPAND_SZ', value: '%SystemRoot%\\system32;C:\\Tools' },
          { name: 'TEMP', type: 'REG_EXPAND_SZ', value: '%SystemRoot%\\TEMP' },
          { name: 'OS', type: 'REG_SZ', value: 'Windows_NT' },
        ],
        user: [
          { name: 'TEMP', type: 'REG_EXPAND_SZ', value: '%USERPROFILE%\\AppData\\Local\\Temp' },
          { name: 'PATH', type: 'REG_SZ', value: 'C:\\Users\\me\\bin' },
          { name: 'GREETING', type: 'REG_EXPAND_SZ', value: '%OS% %MISSING%' },
        ],
        volatile: [{ name: 'USERPROFILE', type: 'REG_SZ', value: 'C:\\Users\\me' }],
        volatileSession: [{ name: 'SESSIONNAME', type: 'REG_SZ', value: 'Console' }],
      },
      { SystemRoot: 'C:\\Windows' },
    );

    expect(env).toEqual({
      SystemRoot: 'C:\\Windows',
      USERPROFILE: 'C:\\Users\\me',
      windir: 'C:\\Windows',
      Path: 'C:\\Windows\\system32;C:\\Tools;C:\\Users\\me\\bin',
      TEMP: 'C:\\Users\\me\\AppData\\Local\\Temp',
      OS: 'Windows_NT',
      GREETING: 'Windows_NT %MISSING%',
      SESSIONNAME: 'Console',
    });
  });

  test('takes the base variables with any case of name, as Git Bash gives them in upper case, so PowerShell gets SystemRoot', () => {
    const env = freshEnvironment({ SYSTEMROOT: 'C:\\Windows', PROGRAMFILES: 'C:\\Program Files' });

    expect(env.SystemRoot).toBe('C:\\Windows');
    expect(env.ProgramFiles).toBe('C:\\Program Files');
  });
});

test('the fresh environment is read again only after the keep time, so a burst of starts reads the registry once', () => {
  let reads = 0;
  let clock = 0;
  const environment = keptEnvironment(() => ({ READ: String(++reads) }), 10_000, () => clock);

  expect(environment()).toEqual({ READ: '1' });
  clock = 9_999;
  expect(environment()).toEqual({ READ: '1' });
  clock = 10_000;
  expect(environment()).toEqual({ READ: '2' });
});

const reg = (args: string[]): string => execFileSync(systemTool('reg.exe'), args, { encoding: 'utf8', windowsHide: true });

test('reads the text values of a registry key and of its subkeys, with letters that the code page of the console does not have', () => {
  const key = `HKCU\\Software\\HarnessTest-${process.pid}-${Date.now()}`;
  reg(['add', key, '/v', 'USERPROFILE', '/t', 'REG_SZ', '/d', 'C:\\Users\\Žukas Ąžuolas', '/f']);
  reg(['add', key, '/v', 'Path', '/t', 'REG_EXPAND_SZ', '/d', '%USERPROFILE%\\bin', '/f']);
  reg(['add', key, '/v', 'EMPTY', '/t', 'REG_SZ', '/d', '', '/f']);
  reg(['add', key, '/v', 'COUNT', '/t', 'REG_DWORD', '/d', '7', '/f']);
  reg(['add', `${key}\\1`, '/v', 'SESSIONNAME', '/t', 'REG_SZ', '/d', 'Console', '/f']);
  try {
    expect(queryRegistry(key)).toEqual([
      { key, name: 'USERPROFILE', type: 'REG_SZ', value: 'C:\\Users\\Žukas Ąžuolas' },
      { key, name: 'Path', type: 'REG_EXPAND_SZ', value: '%USERPROFILE%\\bin' },
      { key, name: 'EMPTY', type: 'REG_SZ', value: '' },
      { key: `${key}\\1`, name: 'SESSIONNAME', type: 'REG_SZ', value: 'Console' },
    ]);
  } finally {
    reg(['delete', key, '/f']);
  }
});

test('the read of the environment starts no program, so the Session host does not stand still at each start of an Engine', () => {
  const took = (run: () => unknown): number => {
    const at = performance.now();
    run();
    return performance.now() - at;
  };
  freshEnvironment(process.env);

  expect(took(() => freshEnvironment(process.env))).toBeLessThan(took(() => reg(['query', 'HKCU\\Environment'])) / 2);
});
