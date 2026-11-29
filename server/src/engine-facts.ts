import fs from 'node:fs';
import type { EngineFacts } from '@harness/protocol/launch';
import { readEngineSettings } from './engine-defaults.ts';
import { callEach } from './listeners.ts';

export type EngineFactsStore = {
  get(): EngineFacts;
  seen(account: { email?: string; organization?: string; subscriptionType?: string }): void;
  changed(): void;
  subscribe(listener: () => void): () => void;
};

const text = (value: unknown): string | null => (typeof value === 'string' && value !== '' ? value : null);

function signedIn(configFile: string): { email: string | null; organization: string | null } | null {
  try {
    const account = (JSON.parse(fs.readFileSync(configFile, 'utf8')) as { oauthAccount?: Record<string, unknown> }).oauthAccount;
    if (account === undefined || account === null) return null;
    return { email: text(account.emailAddress), organization: text(account.organizationName) };
  } catch {
    return null;
  }
}

export function createEngineFacts(options: { claudeFolder: string; configFile: string; version: string | null }): EngineFactsStore {
  let plan: string | null = null;
  const listeners = new Set<() => void>();
  const changed = (): void => callEach(listeners, []);
  return {
    get() {
      const settings = readEngineSettings(options.claudeFolder);
      const account = signedIn(options.configFile);
      return { version: options.version, account: account === null ? null : { ...account, plan }, model: settings.model, effort: settings.effort, permissionMode: settings.permissionMode, defaultShell: settings.defaultShell };
    },
    seen(account) {
      plan = account.subscriptionType ?? null;
      changed();
    },
    changed,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}
