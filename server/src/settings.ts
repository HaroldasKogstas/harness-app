import fs from 'node:fs';
import path from 'node:path';
import { defaultClaudeFolder, defaultPipeName } from '@harness/protocol/config';
import { Settings, settingsFrom, type RefusedSetting } from '@harness/protocol/settings';
import { parseJson, replaceFile } from '@harness/protocol/files';
import { callEach } from './listeners.ts';

export type SettingsSource = 'here' | 'file' | 'copy' | 'sync';

export type SettingsWatcher = {
  current(): Settings;
  notice(): string | null;
  noticeAt(): number | null;
  picked(): string[];
  refused(): string[];
  change(values: Partial<Settings>, source?: SettingsSource): boolean;
  subscribe(listener: (source: SettingsSource) => void): () => void;
  close(): void;
};

const settleMs = 100;

const inEffect = (settings: Settings): Settings => ({
  ...settings,
  pipeName: settings.pipeName ?? defaultPipeName(),
  claudeFolder: settings.claudeFolder ?? defaultClaudeFolder(),
});

const noticeOf = (detail: string): string => `settings.json has an error, so the Harness keeps the last good settings. ${detail.replace(/\.?$/, '.')} Repair the file: until then, the Harness saves no change of a setting.`;

const refusedNotice = (refused: RefusedSetting[]): string | null =>
  refused.length === 0
    ? null
    : `settings.json has a value that this version of the Harness does not accept, so ${refused.map((item) => item.key).join(', ')} ${refused.length === 1 ? 'uses its default' : 'use their defaults'}. All other settings stay in effect. Set the value again in the Settings page to replace it. ${refused.map((item) => item.problem).join('; ')}`;

function read(file: string): { settings: Settings; refused: RefusedSetting[]; picked: string[] } | { notice: string } {
  let text: string;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { settings: Settings.parse({}), refused: [], picked: [] };
    return { notice: noticeOf(`It cannot be read: ${String(error)}`) };
  }
  let json: unknown;
  try {
    json = parseJson(text);
  } catch (error) {
    return { notice: noticeOf(`It is not valid JSON: ${error instanceof Error ? error.message : String(error)}`) };
  }
  if (typeof json !== 'object' || json === null || Array.isArray(json)) return { notice: noticeOf('It is not a JSON object.') };
  return { ...settingsFrom(json as Record<string, unknown>), picked: Object.keys(json) };
}

function readObject(file: string): Record<string, unknown> | null {
  let text: string;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'ENOENT' ? {} : null;
  }
  try {
    const json: unknown = parseJson(text);
    return typeof json === 'object' && json !== null && !Array.isArray(json) ? (json as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export function watchSettings(file: string): SettingsWatcher {
  const listeners = new Set<(source: SettingsSource) => void>();
  let current = inEffect(Settings.parse({}));
  let notice: string | null = null;
  let noticeAt: number | null = null;
  let refusedSeen: string | null = null;
  let refusedKeys: string[] = [];
  let picked: string[] = [];
  let timer: NodeJS.Timeout | undefined;

  function editTime(): number {
    try {
      return fs.statSync(file).mtimeMs;
    } catch {
      return Date.now();
    }
  }

  function take(refused: RefusedSetting[]): void {
    refusedKeys = refused.map((item) => item.key);
    const seen = JSON.stringify(refused);
    if (seen === refusedSeen) return;
    refusedSeen = seen;
    notice = refusedNotice(refused);
    noticeAt = notice === null ? null : editTime();
  }

  function apply(): boolean {
    const before = JSON.stringify([current, notice, noticeAt, picked]);
    const reading = read(file);
    if ('settings' in reading) {
      current = inEffect(reading.settings);
      picked = reading.picked;
      take(reading.refused);
    } else {
      notice = reading.notice;
      noticeAt = editTime();
      refusedSeen = null;
    }
    return JSON.stringify([current, notice, noticeAt, picked]) !== before;
  }

  apply();
  const watcher = fs.watch(path.dirname(file), (_event, name) => {
    if (name !== null && name !== path.basename(file)) return;
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (apply()) callEach(listeners, ['file']);
    }, settleMs);
  });

  return {
    current: () => current,
    notice: () => notice,
    noticeAt: () => noticeAt,
    picked: () => picked,
    refused: () => refusedKeys,
    change(values, source = 'here') {
      const object = readObject(file);
      if (object === null) return false;
      for (const [key, value] of Object.entries(values)) {
        if (value === undefined) delete object[key];
        else object[key] = value;
      }
      const reading = settingsFrom(object);
      if (reading.refused.some((item) => Object.hasOwn(values, item.key))) return false;
      const next = `${file}.${process.pid}.tmp`;
      try {
        fs.writeFileSync(next, `${JSON.stringify(object, null, 2)}\n`, { flush: true });
        replaceFile(next, file);
      } catch (error) {
        fs.rmSync(next, { force: true });
        notice = `The Harness cannot write settings.json, so the change is lost: ${error instanceof Error ? error.message : String(error)}`;
        noticeAt = Date.now();
        refusedSeen = null;
        callEach(listeners, [source]);
        return false;
      }
      current = inEffect(reading.settings);
      picked = Object.keys(object);
      take(reading.refused);
      callEach(listeners, [source]);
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
