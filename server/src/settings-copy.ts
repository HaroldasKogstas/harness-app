import fs from 'node:fs';
import path from 'node:path';
import { sharesFor } from '@harness/protocol/devices';
import { replaceFile } from '@harness/protocol/files';
import { settingsFrom } from '@harness/protocol/settings';
import { checkedValues, copyChange, homeValues, previewOf, settingGroups, settingsAnswerLimit, SettingsAnswer, type Checked, type SchemaOf, type SettingGroup, type SettingsCopyClientMessage, type SettingsCopyServerMessage } from '@harness/protocol/settings-copy';
import type { Devices } from './devices/devices.ts';
import { sendJson } from './devices/listener.ts';
import type { SettingsWatcher } from './settings.ts';

export const settingsPath = '/device/settings';

export const backupName = 'settings.before-copy.json';

export const readMs = 10_000;

export const keepReadMs = 10 * 60_000;

export type SettingsCopy = {
  handle(message: SettingsCopyClientMessage, send: (message: SettingsCopyServerMessage) => void): Promise<void>;
  close(): void;
};

export type SettingsCopyOptions = {
  devices: Pick<Devices, 'routes' | 'trust' | 'signer'>;
  settings: Pick<SettingsWatcher, 'current' | 'picked' | 'change'>;
  settingsFile: string;
  version: string;
  extensionSchema: SchemaOf;
  now?: () => number;
};

type Read = { deviceId: string; at: number; name: string; version: string; checked: Checked };

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

async function limitedText(response: Response, limit: number): Promise<string> {
  if (Number(response.headers.get('content-length') ?? '0') > limit) throw new Error('The answer is too large.');
  const reader = response.body?.getReader();
  if (reader === undefined) return '';
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      throw new Error('The answer is too large.');
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString('utf8');
}

export function createSettingsCopy(options: SettingsCopyOptions): SettingsCopy {
  const now = options.now ?? Date.now;
  const backup = path.join(path.dirname(options.settingsFile), backupName);
  let last: Read | null = null;
  const removeRoute = options.devices.routes.add({
    path: settingsPath,
    methods: ['GET'],
    proof: 'signed',
    handle: (_req, res, context) => {
      const device = context.device;
      if (device === null) return sendJson(res, 401, { error: 'The request has no signature.' });
      const shares = sharesFor(device.kind, options.settings.current().devices.shares, device.shares);
      if (!shares.sessions || !shares.settings) return sendJson(res, 403, { error: 'This Device does not share its settings.' });
      sendJson(res, 200, { v: 1, version: options.version, values: homeValues(options.settings.current(), options.settings.picked()) });
    },
  });

  const undoAt = (): number | null => {
    try {
      return fs.statSync(backup).mtimeMs;
    } catch {
      return null;
    }
  };

  async function read(deviceId: string): Promise<Read> {
    const device = options.devices.trust.trusted(deviceId);
    if (device === null || device.kind !== 'pc' || device.origin === null) throw new Error('This Device is not a paired PC.');
    let response: Response;
    try {
      response = await options.devices.signer().signedFetch(device, 'GET', settingsPath, undefined, readMs);
    } catch {
      throw new Error(`${device.name} gave no answer in ${readMs / 1000} seconds.`);
    }
    if (response.status === 403) throw new Error(`${device.name} does not share its settings.`);
    if (response.status === 404) throw new Error(`The Harness on ${device.name} is too old to give its settings.`);
    if (response.status !== 200) throw new Error(`${device.name} refused the request (${response.status}).`);
    let json: unknown;
    try {
      json = JSON.parse(await limitedText(response, settingsAnswerLimit));
    } catch (error) {
      throw new Error(`The answer of ${device.name} cannot be read: ${messageOf(error)}`);
    }
    const answer = SettingsAnswer.safeParse(json);
    if (!answer.success) throw new Error(`The answer of ${device.name} has a wrong form.`);
    last = { deviceId, at: now(), name: device.name, version: answer.data.version, checked: checkedValues(answer.data.values, options.extensionSchema) };
    return last;
  }

  function saveBackup(): string | null {
    const before = fs.existsSync(backup) ? fs.readFileSync(backup, 'utf8') : null;
    let text = '{}\n';
    try {
      text = fs.readFileSync(options.settingsFile, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    const next = `${backup}.${process.pid}.tmp`;
    fs.writeFileSync(next, text);
    replaceFile(next, backup);
    return before;
  }

  function putBack(before: string | null): void {
    if (before === null) fs.rmSync(backup, { force: true });
    else fs.writeFileSync(backup, before);
  }

  function copy(checked: Checked, groups: readonly SettingGroup[], keepBackup: boolean): { changed: number; restart: boolean } {
    const { change, count } = copyChange(options.settings.current(), checked.values, groups, checked.skip);
    if (count === 0) return { changed: 0, restart: false };
    const before = keepBackup ? saveBackup() : null;
    if (!options.settings.change(change, 'copy')) {
      if (keepBackup) putBack(before);
      throw new Error('settings.json cannot be changed now. Check that it is valid JSON.');
    }
    return { changed: count, restart: Object.hasOwn(change, 'extensions') };
  }

  function undo(): { changed: number; restart: boolean } {
    let raw: unknown;
    try {
      raw = JSON.parse(fs.readFileSync(backup, 'utf8'));
    } catch {
      throw new Error('There is no copy to undo.');
    }
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new Error('The saved settings cannot be read.');
    const saved = raw as Record<string, unknown>;
    const done = copy(checkedValues(homeValues(settingsFrom(saved).settings, Object.keys(saved), false), options.extensionSchema, false), settingGroups, false);
    fs.rmSync(backup, { force: true });
    return done;
  }

  return {
    async handle(message, send) {
      if (message.type === 'device-settings-read') {
        try {
          const found = await read(message.deviceId);
          send({ type: 'device-settings', id: message.id, preview: { device: found.name, version: found.version, groups: previewOf(options.settings.current(), found.checked.values, found.checked.skip), dropped: found.checked.dropped.length }, undo: undoAt(), error: null });
        } catch (error) {
          send({ type: 'device-settings', id: message.id, preview: null, undo: undoAt(), error: messageOf(error) });
        }
      } else if (message.type === 'device-settings-apply') {
        try {
          const found = last !== null && last.deviceId === message.deviceId && now() - last.at < keepReadMs ? last : await read(message.deviceId);
          const done = copy(found.checked, message.groups, true);
          send({ type: 'device-settings-done', id: message.id, ...done, undo: undoAt(), error: null });
        } catch (error) {
          send({ type: 'device-settings-done', id: message.id, changed: 0, restart: false, undo: undoAt(), error: messageOf(error) });
        }
      } else {
        try {
          send({ type: 'device-settings-done', id: message.id, ...undo(), undo: undoAt(), error: null });
        } catch (error) {
          send({ type: 'device-settings-done', id: message.id, changed: 0, restart: false, undo: undoAt(), error: messageOf(error) });
        }
      }
    },
    close: removeRoute,
  };
}
