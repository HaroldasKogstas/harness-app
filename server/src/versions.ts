import type { DatabaseSync } from 'node:sqlite';
import type { HarnessEvent } from '@harness/extension-api';

export type Release = { product: 'Agent SDK' | 'Electron' | 'Node'; version: string; url: string };

export type FetchJson = (url: string) => Promise<unknown>;

const dayMs = 24 * 60 * 60 * 1000;

const record = (value: unknown): Record<string, unknown> => (value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : {});

export const versionUrls = {
  sdk: 'https://registry.npmjs.org/@anthropic-ai/claude-agent-sdk/latest',
  electron: 'https://registry.npmjs.org/electron/latest',
  node: 'https://nodejs.org/dist/index.json',
};

export async function latestReleases(fetchJson: FetchJson): Promise<Release[]> {
  const releases: Release[] = [];
  const sdk = record(await fetchJson(versionUrls.sdk)).version;
  if (typeof sdk === 'string') releases.push({ product: 'Agent SDK', version: sdk, url: 'https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/CHANGELOG.md' });
  const electron = record(await fetchJson(versionUrls.electron)).version;
  if (typeof electron === 'string') releases.push({ product: 'Electron', version: electron, url: `https://releases.electronjs.org/release/v${electron}` });
  const nodes = await fetchJson(versionUrls.node);
  const node = (Array.isArray(nodes) ? nodes : []).map((item) => record(item).version).find((version): version is string => typeof version === 'string' && version.startsWith('v26.'));
  if (node !== undefined) releases.push({ product: 'Node', version: node.slice(1), url: `https://github.com/nodejs/node/blob/main/doc/changelogs/CHANGELOG_V26.md#${node.slice(1)}` });
  return releases;
}

export type VersionCheckOptions = {
  db: DatabaseSync;
  fetchJson: FetchJson;
  emit(event: Extract<HarnessEvent, { kind: 'version' }> extends infer E ? Omit<E, 'at'> : never): void;
  now?: () => number;
  log?: (event: string, data: Record<string, unknown>) => void;
};

export function checkVersions(options: VersionCheckOptions): { check(): Promise<void>; stop(): void } {
  const now = options.now ?? Date.now;
  const get = options.db.prepare('SELECT value FROM version_checks WHERE name = ?');
  const set = options.db.prepare('INSERT INTO version_checks (name, value) VALUES (?, ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value');
  const valueOf = (name: string): string | undefined => (get.get(name) as { value: string } | undefined)?.value;
  let running = false;

  async function check(): Promise<void> {
    const checked = Number(valueOf('checked_at') ?? 0);
    if (running || now() - checked < dayMs) return;
    running = true;
    try {
      const releases = await latestReleases(options.fetchJson);
      for (const release of releases) {
        const reported = valueOf(`reported:${release.product}`);
        if (reported !== undefined && reported !== release.version) options.emit({ kind: 'version', ...release });
        set.run(`reported:${release.product}`, release.version);
      }
      set.run('checked_at', String(now()));
    } catch (error) {
      options.log?.('version-check-failed', { error: String(error) });
    } finally {
      running = false;
    }
  }

  const timer = setInterval(() => void check(), 60 * 60 * 1000);
  timer.unref();
  return { check, stop: () => clearInterval(timer) };
}
