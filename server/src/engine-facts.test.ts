import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { createEngineFacts } from './engine-facts.ts';

let tmp: string;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-engine-facts-'));
});

afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

const write = (name: string, value: unknown): void => fs.writeFileSync(path.join(tmp, name), JSON.stringify(value));

test('the Engine facts hold the Engine version, the sign-in from the Claude Code config and the last Engine start, the New Session defaults, and the shell of ! commands', () => {
  write('settings.json', { model: 'opus', effortLevel: 'xhigh', permissions: { defaultMode: 'auto' }, defaultShell: 'bash' });
  write('.claude.json', { oauthAccount: { emailAddress: 'someone@example.test', organizationName: 'Made-up Org' } });
  const facts = createEngineFacts({ claudeFolder: tmp, configFile: path.join(tmp, '.claude.json'), version: '2.1.316' });
  const seen: number[] = [];
  facts.subscribe(() => seen.push(seen.length));

  expect(facts.get()).toEqual({ version: '2.1.316', account: { email: 'someone@example.test', organization: 'Made-up Org', plan: null }, model: 'opus', effort: 'xhigh', permissionMode: 'auto', defaultShell: 'bash' });
  facts.seen({ email: 'someone@example.test', subscriptionType: 'max' });
  expect(facts.get().account?.plan).toBe('max');

  write('.claude.json', { oauthAccount: { emailAddress: 'other@example.test', organizationName: 'Other Org' } });
  facts.changed();
  expect(facts.get().account).toEqual({ email: 'other@example.test', organization: 'Other Org', plan: 'max' });
  expect(seen).toEqual([0, 1]);
});

test('with no sign-in and no settings, the facts say so', () => {
  const facts = createEngineFacts({ claudeFolder: tmp, configFile: path.join(tmp, '.claude.json'), version: '2.1.316' });

  expect(facts.get()).toEqual({ version: '2.1.316', account: null, model: null, effort: null, permissionMode: null, defaultShell: null });
});
