import { describe, expect, test } from 'vitest';
import { buildEnvironment, freshEnvironment, keptEnvironment } from './environment.ts';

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
