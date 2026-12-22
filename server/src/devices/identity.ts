import { execFileSync } from 'node:child_process';
import { createPrivateKey, createPublicKey, generateKeyPairSync, randomUUID, sign, type KeyObject } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { systemTool, userSid } from '@harness/protocol/config';
import { DeviceId } from '@harness/protocol/devices';

export type Identity = { deviceId: string; publicKey: string; sign(text: string): string };

const KeyFile = z.object({ v: z.literal(1), deviceId: DeviceId, key: z.string().min(1).max(4000) });

export const keyFileName = 'device-key';

export function protectFile(file: string): void {
  if (process.platform !== 'win32') return;
  execFileSync(systemTool('icacls.exe'), [file, '/inheritance:r', '/grant:r', `*${userSid()}:F`], { stdio: 'ignore', windowsHide: true });
}

export const keyUnreadable = 'The device key cannot be read. The Harness keeps the file. Move it away by hand to make a new key, and pair each Device again.';

function readKey(file: string): { deviceId: string; privateKey: KeyObject } | null {
  let text: string;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw new Error(keyUnreadable);
  }
  const key = keyOf(text);
  if (key === null) throw new Error(keyUnreadable);
  return key;
}

function keyOf(text: string): { deviceId: string; privateKey: KeyObject } | null {
  try {
    const parsed = KeyFile.safeParse(JSON.parse(text));
    if (!parsed.success) return null;
    const privateKey = createPrivateKey({ key: Buffer.from(parsed.data.key, 'base64'), format: 'der', type: 'pkcs8' });
    return privateKey.asymmetricKeyType === 'ec' && privateKey.asymmetricKeyDetails?.namedCurve === 'prime256v1' ? { deviceId: parsed.data.deviceId, privateKey } : null;
  } catch {
    return null;
  }
}

function writeKey(file: string, protect: (file: string) => void): { deviceId: string; privateKey: KeyObject } {
  const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const deviceId = randomUUID();
  const temp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temp, '', { flag: 'w' });
  protect(temp);
  fs.writeFileSync(temp, JSON.stringify({ v: 1, deviceId, key: privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64') }));
  fs.renameSync(temp, file);
  return { deviceId, privateKey };
}

export function loadIdentity(dataDir: string, protect: (file: string) => void = protectFile): Identity {
  const file = path.join(dataDir, keyFileName);
  fs.mkdirSync(dataDir, { recursive: true });
  const { deviceId, privateKey } = readKey(file) ?? writeKey(file, protect);
  const publicKey = createPublicKey(privateKey).export({ format: 'der', type: 'spki' }).toString('base64');
  return { deviceId, publicKey, sign: (text) => sign('sha256', Buffer.from(text, 'utf8'), privateKey).toString('base64') };
}

export function publicKeyOf(text: string): KeyObject | null {
  try {
    const key = createPublicKey({ key: Buffer.from(text, 'base64'), format: 'der', type: 'spki' });
    return key.asymmetricKeyType === 'ec' && key.asymmetricKeyDetails?.namedCurve === 'prime256v1' ? key : null;
  } catch {
    return null;
  }
}
