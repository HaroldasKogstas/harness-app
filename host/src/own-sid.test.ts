import { execFileSync } from 'node:child_process';
import { expect, test } from 'vitest';
import { systemTool } from '@harness/protocol/config';
import { ownSid } from './own-sid.ts';

test('the Session host reads the ID of the Windows user itself, and it is the one that whoami prints', () => {
  const out = execFileSync(systemTool('whoami.exe'), ['/user', '/fo', 'csv', '/nh'], { encoding: 'utf8', windowsHide: true });

  expect(out).toContain(`"${ownSid()}"`);
});
