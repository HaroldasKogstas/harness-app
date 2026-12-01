import { expect, test } from 'vitest';
import { failureText } from './updates.ts';

test('the failure text of an update has no npm banner lines, no step lines, and no empty lines at its start', () => {
  const output = ['', '> harness@0.0.0 update', '> node tools/update.ts', '', 'Update step: fetch', 'The checkout C:/work/demo has local changes. Commit or remove them, then update again.', ''].join('\r\n');
  expect(failureText(output)).toBe('The checkout C:/work/demo has local changes. Commit or remove them, then update again.');
  expect(failureText('npm install failed:\nnpm ERR! made up\n')).toBe('npm install failed:\nnpm ERR! made up');
});
