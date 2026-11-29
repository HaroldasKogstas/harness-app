import fs from 'node:fs';
import path from 'node:path';
import { defaultClaudeFolder, defaultPipeName } from '@harness/protocol/config';
import { isDefault, Settings } from '@harness/protocol/settings';
import { replaceFile } from '@harness/protocol/files';
import { callEach } from './listeners.ts';

export type SettingsWatcher = {
  current(): Settings;
  notice(): string | null;
  noticeAt(): number | null;
  change(values: Partial<Settings>): boolean;
  subscribe(listener: () => void): () => void;
  close(): void;
};

const settleMs = 100;

const inEffect = (settings: Settings): Settings => ({
  ...settings,
  pipeName: settings.pipeName ?? defaultPipeName(),
  claudeFolder: settings.claudeFolder ?? defaultClaudeFolder(),
});

const noticeOf = (detail: string): string => `settings.json has an error, so the Harness keeps the last good settings. ${detail}`;

function read(file: string): { settings: Settings } | { notice: string } {
  let text: string;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { settings: Settings.parse({}) };
    return { notice: noticeOf(`It cannot be read: ${String(error)}`) };
  }
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (error) {
    return { notice: noticeOf(`It is not valid JSON: ${error instanceof Error ? error.message : String(error)}`) };
  }
  const parsed = Settings.safeParse(json);
  if (!parsed.success) return { notice: noticeOf(parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ')) };
  return { settings: parsed.data };
}

function readObject(file: string): Record<string, unknown> | null {
  let text: string;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'ENOENT' ? {} : null;
  }
  try {
    const json: unknown = JSON.parse(text);
    return typeof json === 'object' && json !== null && !Array.isArray(json) ? (json as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export function watchSettings(file: string): SettingsWatcher {
  const listeners = new Set<() => void>();
  let current = inEffect(Settings.parse({}));
  let notice: string | null = null;
  let noticeAt: number | null = null;
  let timer: NodeJS.Timeout | undefined;

  function apply(): boolean {
    const before = JSON.stringify([current, notice, noticeAt]);
    const reading = read(file);
    if ('settings' in reading) {
      current = inEffect(reading.settings);
      notice = null;
      noticeAt = null;
    } else {
      notice = reading.notice;
      try {
        noticeAt = fs.statSync(file).mtimeMs;
      } catch {
        noticeAt = Date.now();
      }
    }
    return JSON.stringify([current, notice, noticeAt]) !== before;
  }

  apply();
  const watcher = fs.watch(path.dirname(file), (_event, name) => {
    if (name !== null && name !== path.basename(file)) return;
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (apply()) callEach(listeners, []);
    }, settleMs);
  });

  return {
    current: () => current,
    notice: () => notice,
    noticeAt: () => noticeAt,
    change(values) {
      const object = readObject(file);
      if (object === null) return false;
      for (const [key, value] of Object.entries(values)) {
        if (value === undefined || isDefault(key as keyof Settings, value)) delete object[key];
        else object[key] = value;
      }
      const parsed = Settings.safeParse(object);
      if (!parsed.success) return false;
      const next = `${file}.${process.pid}.tmp`;
      fs.writeFileSync(next, `${JSON.stringify(object, null, 2)}\n`);
      replaceFile(next, file);
      current = inEffect(parsed.data);
      notice = null;
      callEach(listeners, []);
      return true;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    close() {
      clearTimeout(timer);
      watcher.close();
    },
  };
}
