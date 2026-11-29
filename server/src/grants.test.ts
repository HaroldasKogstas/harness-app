import { expect, test } from 'vitest';
import { allowedToolsOf } from './grants.ts';

test('the allow rules of the grants become the allowed tools of a new Engine', () => {
  expect(
    allowedToolsOf([
      { type: 'addRules', rules: [{ toolName: 'Bash', ruleContent: 'git push:*' }, { toolName: 'WebFetch' }], behavior: 'allow', destination: 'session' },
      { type: 'addRules', rules: [{ toolName: 'Bash', ruleContent: 'rm:*' }], behavior: 'deny', destination: 'session' },
      { type: 'setMode', mode: 'acceptEdits', destination: 'session' },
    ]),
  ).toEqual(['Bash(git push:*)', 'WebFetch']);
});
