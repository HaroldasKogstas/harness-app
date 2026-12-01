import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from 'vitest';
import { packageOf, packageStop } from './app-package.ts';

const inside = '"node.exe (Demo)","4242","68,060 K","Demo_1.2.3.0_x64__abc123"\r\n"conhost.exe (Demo)","4243","10,768 K","Demo_1.2.3.0_x64__abc123"\r\n';
const outside = 'INFO: No tasks are running which match the specified criteria.\r\n';

test('reads the package of the process from the tasklist output, in any language of Windows', () => {
  expect(packageOf(inside, 4242)).toBe('Demo_1.2.3.0_x64__abc123');
  expect(packageOf(inside, 42)).toBeNull();
  expect(packageOf(outside, 4242)).toBeNull();
  expect(packageOf('INFORMACIJA: nėra vykdomų užduočių.\r\n', 4242)).toBeNull();
  expect(packageOf('', 4242)).toBeNull();
});

test('stops only inside a package, names the package, and never stops a test instance', () => {
  const asked: number[] = [];
  const list = (pid: number): string => {
    asked.push(pid);
    return inside;
  };
  const text = packageStop('build', {}, 4242, 'C:\\work\\demo', list);
  expect(text).toContain('inside the app package Demo_1.2.3.0_x64__abc123');
  expect(text).toContain('Nothing changed.');
  expect(text).toContain("CommandLine = 'cmd /c npm run build > ");
  expect(text).toContain("CurrentDirectory = 'C:\\work\\demo'");
  expect(asked).toEqual([4242]);
  expect(packageStop('build', {}, 4242, "C:\\work\\o'demo", () => inside)).toContain("CurrentDirectory = 'C:\\work\\o''demo'");
  expect(packageStop('build', {}, 4242, 'C:\\work\\demo', () => outside)).toBeNull();
  expect(packageStop('build', { HARNESS_DATA_DIR: 'C:\\work\\data' }, 4242, 'C:\\work\\demo', list)).toBeNull();
  expect(asked).toEqual([4242]);
});

test('each command that writes the data folder checks the package before it does anything', () => {
  for (const script of ['build', 'start', 'apply', 'update']) {
    const text = fs.readFileSync(path.join(import.meta.dirname, `${script}.ts`), 'utf8');
    const main = text.includes('if (import.meta.main) {') ? text.slice(text.indexOf('if (import.meta.main) {')) : text.replace(/^import[^\n]*\n/gm, '');
    expect(main.split('\n').map((line) => line.trim()).find((line) => line !== '' && line !== 'if (import.meta.main) {')).toBe(`stopInsidePackage('${script}');`);
  }
});
