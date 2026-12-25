import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, test } from 'vitest';
import { apkDump, appFolder, appSource, buildApk, findTools, flagsFile, keepPhoneApp, nextVersionCode, phoneAppPlan, releaseProblems, testWire, variantFlags, variantManifest } from './android.ts';

type Device = { deviceId: string; name: string; kind: string; icon?: string | null; publicKey: string; origin: string | null };
type Request = { method: string; path: string; time: number; nonce: string; body: string; phone: string; receiver: string; bodyHash: string; text: string; publicKey: string; signature: string };
type Vectors = {
  pair: Array<{ code: string; plain: string; card: boolean; nonce: string; key: string; phone: Device; phoneCanonical: string; phoneProof: string; host: Device; hostCanonical: string; hostProof: string }>;
  names: Array<{ raw: string; name: string }>;
  requests: Request[];
  streams: Array<Omit<Request, 'body' | 'bodyHash'>>;
  answers: Array<{ receiver: string; nonce: string; body: string; bodyHash: string; text: string; publicKey: string; signature: string }>;
  clocks: Array<{ receiver: string; nonce: string; time: string; publicKey: string; signature: string }>;
};

const vectors = JSON.parse(fs.readFileSync(path.join(appSource, 'test', 'vectors.json'), 'utf8')) as Vectors;
const canonical = (d: Device): string => JSON.stringify({ deviceId: d.deviceId, name: d.name, kind: d.kind, icon: d.icon, publicKey: d.publicKey, origin: d.origin });
const spki = (key: string): crypto.KeyObject => crypto.createPublicKey({ key: Buffer.from(key, 'base64'), format: 'der', type: 'spki' });

const pcRoot = process.env.HARNESS_PC_CODE ?? path.join(import.meta.dirname, '..');
const pcFiles = ['protocol/src/devices.ts', 'server/src/devices/pairing.ts', 'server/src/devices/signed.ts'].map((file) => path.join(pcRoot, file));
const [pcDevices, pcPairing, pcSigned] = pcFiles.every((file) => fs.existsSync(file)) ? await Promise.all(pcFiles.map((file) => import(pathToFileURL(file).href))) : [];

const verifyOnPc = (v: Request, publicKey: string, signature: string): { ok: boolean } =>
  pcSigned
    .createSigner({
      identity: { deviceId: v.receiver, publicKey: '', sign: () => '' },
      trust: { trusted: (id: string) => (id === v.phone ? { deviceId: v.phone, publicKey } : null) },
      now: () => v.time,
    })
    .verifySigned({ method: v.method, url: v.path, headers: { 'x-harness-device': v.phone, 'x-harness-time': String(v.time), 'x-harness-nonce': v.nonce, 'x-harness-signature': signature } }, v.body);

test('a Harness build makes the phone app only where a key store is, never probes more without it, and skips an unchanged source', () => {
  const calls: string[] = [];
  const probe = (keystore: boolean, current: boolean, tools: boolean) => ({
    keystore: () => (calls.push('keystore'), keystore),
    current: () => (calls.push('current'), current),
    tools: () => (calls.push('tools'), tools),
  });
  expect(phoneAppPlan(probe(false, false, true))).toBe('none');
  expect(calls).toEqual(['keystore']);
  expect([phoneAppPlan(probe(true, true, false)), phoneAppPlan(probe(true, false, false)), phoneAppPlan(probe(true, false, true))]).toEqual(['current', 'no-tools', 'build']);
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-phone-plan-'));
  try {
    expect(keepPhoneApp(dataDir, { HARNESS_ANDROID_TOOLS: path.join(dataDir, 'none') })).toBeNull();
    expect(fs.existsSync(appFolder(dataDir))).toBe(false);
    fs.mkdirSync(appFolder(dataDir), { recursive: true });
    fs.writeFileSync(path.join(appFolder(dataDir), 'harness.keystore'), '');
    expect(keepPhoneApp(dataDir, { HARNESS_ANDROID_TOOLS: path.join(dataDir, 'none') })).toMatch(/toolchain is not complete .*npm run android -- --fetch-tools/);
  } finally {
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test('the version code of a new build is one more than the last build, from latest.json and from the APK names', () => {
  expect(nextVersionCode([], null)).toBe(1);
  expect(nextVersionCode(['harness-3.apk', 'harness-2.apk', 'latest.json', 'harness.keystore'], { versionCode: 2 })).toBe(4);
  expect(nextVersionCode(['harness-3.apk'], { versionCode: 7 })).toBe(8);
  expect(nextVersionCode(['harness-x.apk', 'other-9.apk'], { versionCode: 'nine' })).toBe(1);
});

test('the release manifest refuses cleartext traffic, and only the debug variant allows it and drops the pairing link', () => {
  const text = fs.readFileSync(path.join(appSource, 'AndroidManifest.xml'), 'utf8');
  const release = variantManifest(text, 'release');
  expect(release).toBe(text);
  expect(release).toContain('package="app.harness.phone"');
  expect(release).not.toMatch(/networkSecurityConfig|usesCleartextTraffic|debuggable|showWhenLocked|turnScreenOn/);
  const debug = variantManifest(text, 'debug');
  expect(debug).toContain('android:usesCleartextTraffic="true"');
  expect(debug).toContain('android:label="Harness debug"');
  expect(debug).not.toContain('android:scheme="harness"');
  for (const trait of ['android:usesCleartextTraffic="false"', 'android:networkSecurityConfig="@xml/net"', 'android:debuggable="true"', 'android:showWhenLocked="true"', 'android:turnScreenOn="true"']) {
    expect(() => variantManifest(text.replace('<application', `<application ${trait}`), 'release')).toThrow();
  }
  const flags = fs.readFileSync(path.join(appSource, flagsFile), 'utf8');
  expect(variantFlags(flags, 'release')).toContain('DEBUG = false;');
  expect(variantFlags(flags, 'debug')).toContain('DEBUG = true;');
  expect(() => variantFlags(flags.replace('DEBUG = false;', 'DEBUG = true;'), 'release')).toThrow();
});

const dexOf = (value: string | null): string =>
  `Class #0            -\n  Class descriptor  : 'Lapp/harness/phone/BuildFlags;'\n  Static fields     -\n    #0              : (in Lapp/harness/phone/BuildFlags;)\n      name          : 'DEBUG'\n      type          : 'Z'\n      access        : 0x0019 (PUBLIC STATIC FINAL)\n${value === null ? '' : `      value         : ${value}\n`}  Instance fields   -\n`;

test('the release check refuses an APK with a debug application ID, a debug manifest attribute, or the debug constant set', () => {
  const clean = 'N: android=http://schemas.android.com/apk/res/android\n  E: manifest (line=2)\n    A: package="app.harness.phone" (Raw: "app.harness.phone")\n';
  expect(releaseProblems(clean, dexOf('false'))).toEqual([]);
  expect(releaseProblems(clean, dexOf(null))).toEqual([]);
  expect(releaseProblems(clean, dexOf('true'))).toEqual(['BuildFlags.DEBUG is true']);
  expect(releaseProblems(clean, 'no classes')).toEqual(['the APK has no BuildFlags.DEBUG']);
  expect(releaseProblems(clean.replaceAll('app.harness.phone"', 'app.harness.phone.debug"'), dexOf('false'))).toEqual(['the application ID is app.harness.phone.debug, not app.harness.phone']);
  for (const trait of ['debuggable', 'usesCleartextTraffic', 'showWhenLocked', 'turnScreenOn', 'networkSecurityConfig']) {
    expect(releaseProblems(`${clean}        A: http://schemas.android.com/apk/res/android:${trait}(0x0101000f)=true\n`, dexOf('false'))).toEqual([`the manifest has ${trait}`]);
  }
});

test('the app code uses no regular expression flag that the ICU regex of Android refuses', () => {
  const folder = path.join(appSource, 'src', 'app', 'harness', 'phone');
  for (const name of fs.readdirSync(folder)) expect(fs.readFileSync(path.join(folder, name), 'utf8'), name).not.toMatch(/"\(\?[a-zA-Z-]*[Uu]/);
});

test('the pairing vectors follow the pairing protocol version 1', () => {
  for (const v of vectors.pair) {
    expect(v.code.toUpperCase().replaceAll('-', '').replaceAll(/[IL]/g, '1').replaceAll('O', '0')).toBe(v.plain);
    const key = Buffer.from(crypto.hkdfSync('sha256', Buffer.from(v.plain, 'utf8'), Buffer.from(v.nonce, 'base64'), Buffer.from('harness-pair-v1', 'utf8'), 32));
    expect(key.toString('hex')).toBe(v.key);
    expect(canonical(v.phone)).toBe(v.phoneCanonical);
    expect(canonical(v.host)).toBe(v.hostCanonical);
    expect(crypto.createHmac('sha256', key).update(v.phoneCanonical, 'utf8').digest('base64')).toBe(v.phoneProof);
    expect(crypto.createHmac('sha256', key).update(`${v.hostCanonical}|${v.phone.publicKey}`, 'utf8').digest('base64')).toBe(v.hostProof);
  }
});

test('the signed request vectors follow the signed requests version 1', () => {
  for (const v of vectors.requests) {
    expect(crypto.createHash('sha256').update(Buffer.from(v.body, 'utf8')).digest('hex')).toBe(v.bodyHash);
    expect(v.text).toBe(['harness-device-v1', v.method, v.path, String(v.time), v.nonce, v.bodyHash, v.receiver].join('\n'));
    expect(v.nonce).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(crypto.verify('sha256', Buffer.from(v.text, 'utf8'), spki(v.publicKey), Buffer.from(v.signature, 'base64'))).toBe(true);
    expect(crypto.verify('sha256', Buffer.from(`${v.text}x`, 'utf8'), spki(v.publicKey), Buffer.from(v.signature, 'base64'))).toBe(false);
  }
});

test.skipIf(pcSigned === undefined)('the vectors match the pairing and signed request code of the PC', () => {
  for (const v of vectors.pair) {
    expect(pcDevices.pairingCode(v.code)).toBe(v.plain);
    const key: Buffer = pcPairing.pairKey(v.plain, v.nonce);
    expect(key.toString('hex')).toBe(v.key);
    expect(pcDevices.canonicalCard(v.phone)).toBe(v.phoneCanonical);
    expect(pcDevices.canonicalCard(v.host)).toBe(v.hostCanonical);
    expect(pcPairing.pairProof(key, v.phoneCanonical)).toBe(v.phoneProof);
    expect(pcPairing.pairProof(key, `${v.hostCanonical}|${v.phone.publicKey}`)).toBe(v.hostProof);
    if (!v.card) continue;
    for (const sent of [v.phoneCanonical, v.hostCanonical]) {
      const parsed = pcDevices.DeviceCard.safeParse(JSON.parse(sent));
      expect(parsed.success).toBe(true);
      expect(pcDevices.canonicalCard(parsed.data)).toBe(sent);
    }
  }
  for (const v of vectors.names) expect(pcDevices.DeviceName.safeParse(v.name).data).toBe(v.name);
  for (const v of vectors.requests) {
    expect(pcSigned.bodyHash(v.body)).toBe(v.bodyHash);
    expect(pcSigned.signedText(v.method, v.path, String(v.time), v.nonce, v.bodyHash, v.receiver)).toBe(v.text);
    expect(verifyOnPc(v, v.publicKey, v.signature).ok).toBe(true);
    expect(verifyOnPc({ ...v, body: `${v.body} ` }, v.publicKey, v.signature).ok).toBe(false);
  }
  for (const v of vectors.streams) {
    expect(pcSigned.signedText(v.method, v.path, String(v.time), v.nonce, pcSigned.streamHash, v.receiver)).toBe(v.text);
    const signer = () => pcSigned.createSigner({ identity: { deviceId: v.receiver, publicKey: '', sign: () => '' }, trust: { trusted: (id: string) => (id === v.phone ? { deviceId: v.phone, publicKey: v.publicKey } : null) }, now: () => v.time });
    const request = { method: v.method, url: v.path, headers: { 'x-harness-device': v.phone, 'x-harness-time': String(v.time), 'x-harness-nonce': v.nonce, 'x-harness-signature': v.signature } };
    expect(signer().verifyStream(request).ok).toBe(true);
    expect(signer().verifySigned(request, '').ok).toBe(false);
  }
  for (const v of vectors.answers) {
    expect(pcSigned.bodyHash(v.body)).toBe(v.bodyHash);
    expect(pcSigned.answerText(v.receiver, v.nonce, v.bodyHash)).toBe(v.text);
    expect(crypto.verify('sha256', Buffer.from(v.text, 'utf8'), spki(v.publicKey), Buffer.from(v.signature, 'base64'))).toBe(true);
  }
  for (const v of vectors.clocks) {
    const signer = pcSigned.createSigner({ identity: { deviceId: v.receiver, publicKey: '', sign: () => '' }, trust: { trusted: () => ({ publicKey: v.publicKey }) }, now: () => 0 });
    expect(signer.answered('pc', v.nonce, 401, { 'x-harness-time': v.time, 'x-harness-answer': v.signature })).toBe(true);
    expect(signer.clockOf('pc')).toBe(Number(v.time));
  }
  const ticket = vectors.requests[0];
  expect(pcDevices.TicketRequest.safeParse(JSON.parse(ticket?.body ?? '')).success).toBe(true);
});

const toolsFolder = process.env.HARNESS_ANDROID_TOOLS;
const found = toolsFolder === undefined ? null : findTools(toolsFolder);

test.skipIf(found === null || 'missing' in found)('the Java wire code of the phone app passes the same vectors, its path rule passes its tests, and Node accepts its signature', () => {
  if (found === null || 'missing' in found) return;
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-wire-'));
  try {
    const out = testWire(found.tools, appSource, work);
    expect(out).toMatch(/\d+ checks, 0 failures/);
    expect(out).toMatch(/\d+ path checks, 0 failures/);
    const [, publicKey = '', signature = ''] = /JAVA-SIGNED (\S+) (\S+)/.exec(out) ?? [];
    const first = vectors.requests[0];
    if (first === undefined) throw new Error('The vectors have no request.');
    expect(crypto.verify('sha256', Buffer.from(first.text, 'utf8'), spki(publicKey), Buffer.from(signature, 'base64'))).toBe(true);
    if (pcSigned !== undefined) {
      expect(verifyOnPc(first, publicKey, signature).ok).toBe(true);
      expect(verifyOnPc(first, first.publicKey, signature).ok).toBe(false);
    }
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
});

test.skipIf(found === null || 'missing' in found)('a release build passes the release check, the debug APK fails it, and a release build with the debug constant set fails', { timeout: 180_000 }, () => {
  if (found === null || 'missing' in found) return;
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-apk-'));
  try {
    const release = buildApk(dataDir, found.tools, { versionName: '0.0.1' });
    expect(path.basename(release.apk)).toBe('harness-1.apk');
    const debug = buildApk(dataDir, found.tools, { versionName: '0.0.1', variant: 'debug' });
    expect(path.dirname(debug.apk)).toBe(appFolder(dataDir, 'debug'));
    const dump = apkDump(found.tools, debug.apk, path.join(dataDir, 'check'));
    const problems = releaseProblems(dump.manifest, dump.dex);
    expect(problems).toEqual(['the application ID is app.harness.phone.debug, not app.harness.phone', 'the manifest has usesCleartextTraffic', 'BuildFlags.DEBUG is true']);
    const source = path.join(dataDir, 'source');
    fs.cpSync(appSource, source, { recursive: true });
    const flags = path.join(source, flagsFile);
    fs.writeFileSync(flags, fs.readFileSync(flags, 'utf8').replace('DEBUG = false;', 'DEBUG = true;'));
    expect(() => buildApk(dataDir, found.tools, { versionName: '0.0.1', source, force: true })).toThrow(/DEBUG = false/);
    expect(fs.readdirSync(appFolder(dataDir)).filter((name) => name.endsWith('.apk'))).toEqual(['harness-1.apk']);
  } finally {
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
