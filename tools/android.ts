import { execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { systemTool, userSid } from '@harness/protocol/config';
import { replaceFile } from '@harness/protocol/files';
import { fetchTools } from './android-tools.ts';
import { stopInsidePackage } from './app-package.ts';

export const minSdk = 30;
export const targetSdk = 34;
export const keyAlias = 'harness';

const repo = path.join(import.meta.dirname, '..');
export const appSource = path.join(repo, 'android');

export type Tools = {
  home: string;
  java: string;
  javac: string;
  jar: string;
  keytool: string;
  aapt2: string;
  zipalign: string;
  dexdump: string;
  d8: string;
  apksigner: string;
  lambdaStubs: string;
  androidJar: string;
};

export type Latest = { versionCode: number; versionName: string; sha256: string; size: number; file: string; signer: string; source: string };

export type Built = { latest: Latest; apk: string; madeKey: boolean; skipped: boolean };

export function dataFolder(env: NodeJS.ProcessEnv): string {
  return env.HARNESS_DATA_DIR ?? path.join(env.LOCALAPPDATA ?? path.join(os.homedir(), 'AppData', 'Local'), 'Harness');
}

export function toolsFolder(env: NodeJS.ProcessEnv, dataDir: string): string {
  return env.HARNESS_ANDROID_TOOLS ?? path.join(dataDir, 'android-tools');
}

export type Variant = 'release' | 'debug';

export const applicationId: Record<Variant, string> = { release: 'app.harness.phone', debug: 'app.harness.phone.debug' };

export const appFolder = (dataDir: string, variant: Variant = 'release'): string => (variant === 'release' ? path.join(dataDir, 'android') : path.join(dataDir, 'android', 'debug'));

const debugTraits = /usesCleartextTraffic|networkSecurityConfig|debuggable|showWhenLocked|turnScreenOn/;

export function variantManifest(text: string, variant: Variant): string {
  if (!text.includes(`package="${applicationId.release}"`) || debugTraits.test(text)) {
    throw new Error('The manifest must name the package app.harness.phone and have no cleartext, network security config, debuggable, showWhenLocked, or turnScreenOn attribute.');
  }
  if (variant === 'release') return text;
  const pair = text.indexOf('android:scheme="harness"');
  const start = text.lastIndexOf('<intent-filter>', pair);
  const end = text.indexOf('</intent-filter>', pair);
  if (pair === -1 || start === -1 || end === -1) throw new Error('The manifest has no intent filter for harness://pair.');
  const lineStart = text.lastIndexOf('\n', start);
  const withoutPair = text.slice(0, lineStart) + text.slice(end + '</intent-filter>'.length);
  return withoutPair.replace('android:label="Harness"', 'android:label="Harness debug"').replace('<application', '<application\n      android:usesCleartextTraffic="true"');
}

export const flagsFile = path.join('src', 'app', 'harness', 'phone', 'BuildFlags.java');

export function variantFlags(text: string, variant: Variant): string {
  if (!/public static final boolean DEBUG = false;/.test(text)) throw new Error(`${flagsFile} must say "public static final boolean DEBUG = false;".`);
  return variant === 'release' ? text : text.replace('DEBUG = false;', 'DEBUG = true;');
}

export function releaseProblems(manifestTree: string, dex: string): string[] {
  const problems: string[] = [];
  const id = /A: package="([^"]*)"/.exec(manifestTree)?.[1];
  if (id !== applicationId.release) problems.push(`the application ID is ${id ?? 'missing'}, not ${applicationId.release}`);
  for (const trait of ['debuggable', 'usesCleartextTraffic', 'showWhenLocked', 'turnScreenOn', 'networkSecurityConfig']) {
    if (manifestTree.includes(trait)) problems.push(`the manifest has ${trait}`);
  }
  const flag = /\(in Lapp\/harness\/phone\/BuildFlags;\)\s+name\s*:\s*'DEBUG'[\s\S]*?(?:value\s*:\s*(\w+)|\n\s*#|\n\s*Instance fields)/.exec(dex);
  if (flag === null) problems.push('the APK has no BuildFlags.DEBUG');
  else if (flag[1] !== undefined && flag[1] !== 'false') problems.push(`BuildFlags.DEBUG is ${flag[1]}`);
  return problems;
}

function findFile(folder: string, name: string, depth = 4): string | null {
  let level = [folder];
  for (let step = 0; step <= depth && level.length > 0; step++) {
    const next: string[] = [];
    for (const dir of level.sort()) {
      let entries: fs.Dirent[];
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
      } catch {
        continue;
      }
      const hit = entries.find((entry) => entry.isFile() && entry.name.toLowerCase() === name.toLowerCase());
      if (hit !== undefined) return path.join(dir, hit.name);
      next.push(...entries.filter((entry) => entry.isDirectory()).map((entry) => path.join(dir, entry.name)));
    }
    level = next;
  }
  return null;
}

const parts = {
  jdk: 'a JDK 17 (bin\\java.exe, bin\\javac.exe, bin\\jar.exe, bin\\keytool.exe)',
  'build-tools': 'the Android build-tools 34 (aapt2.exe, zipalign.exe, dexdump.exe, lib\\d8.jar, lib\\apksigner.jar, core-lambda-stubs.jar)',
  platform: `the Android platform 33 (android.jar)`,
} as const;

export function findTools(folder: string): { tools: Tools } | { missing: string[] } {
  const javac = findFile(path.join(folder, 'jdk'), 'javac.exe');
  const bin = javac === null ? null : path.dirname(javac);
  const inBin = (name: string): string | null => (bin !== null && fs.existsSync(path.join(bin, name)) ? path.join(bin, name) : null);
  const buildTools = path.join(folder, 'build-tools');
  const aapt2 = findFile(buildTools, 'aapt2.exe');
  const toolsDir = aapt2 === null ? null : path.dirname(aapt2);
  const inTools = (name: string): string | null => (toolsDir !== null && fs.existsSync(path.join(toolsDir, name)) ? path.join(toolsDir, name) : null);
  const found = {
    java: inBin('java.exe'),
    javac,
    jar: inBin('jar.exe'),
    keytool: inBin('keytool.exe'),
    aapt2,
    zipalign: inTools('zipalign.exe'),
    dexdump: inTools('dexdump.exe'),
    d8: inTools(path.join('lib', 'd8.jar')),
    apksigner: inTools(path.join('lib', 'apksigner.jar')),
    lambdaStubs: inTools('core-lambda-stubs.jar'),
    androidJar: findFile(path.join(folder, 'platform'), 'android.jar'),
  };
  const missing: string[] = [];
  if (found.java === null || found.javac === null || found.jar === null || found.keytool === null) missing.push(`${path.join(folder, 'jdk')}: ${parts.jdk}`);
  if (found.aapt2 === null || found.zipalign === null || found.dexdump === null || found.d8 === null || found.apksigner === null || found.lambdaStubs === null) missing.push(`${buildTools}: ${parts['build-tools']}`);
  if (found.androidJar === null) missing.push(`${path.join(folder, 'platform')}: ${parts.platform}`);
  if (missing.length > 0 || bin === null) return { missing };
  return { tools: { home: path.dirname(bin), ...found } as Tools };
}

export function missingText(folder: string, dataDir: string, missing: readonly string[]): string {
  return [
    `The Android toolchain is not complete in ${folder}. Missing:`,
    ...missing.map((line) => `- ${line}`),
    `Run "npm run android -- --fetch-tools" to download it into ${path.join(dataDir, 'android-tools')}, or set HARNESS_ANDROID_TOOLS to a folder that holds jdk, build-tools, and platform.`,
  ].join('\n');
}

export function nextVersionCode(names: readonly string[], latest: unknown): number {
  const codes = names.map((name) => /^harness-(\d+)\.apk$/i.exec(name)?.[1]).filter((code): code is string => code !== undefined).map(Number);
  const last = latest !== null && typeof latest === 'object' && Number.isSafeInteger((latest as { versionCode?: unknown }).versionCode) ? ((latest as { versionCode: number }).versionCode) : 0;
  return Math.max(0, last, ...codes) + 1;
}

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? sourceFiles(full) : [full];
  });
}

export function sourceHash(source: string, variant: Variant = 'release'): string {
  const hash = createHash('sha256').update(`harness-phone ${variant} min ${minSdk} target ${targetSdk}\n`);
  const files = [path.join(source, 'AndroidManifest.xml'), ...sourceFiles(path.join(source, 'res')), ...sourceFiles(path.join(source, 'src'))];
  for (const file of files.map((full) => path.relative(source, full).split(path.sep).join('/')).sort()) {
    hash.update(`${file}\n`).update(fs.readFileSync(path.join(source, file)).toString('utf8').replaceAll('\r\n', '\n')).update('\n');
  }
  return hash.digest('hex');
}

function readLatest(folder: string): Latest | null {
  try {
    return JSON.parse(fs.readFileSync(path.join(folder, 'latest.json'), 'utf8')) as Latest;
  } catch {
    return null;
  }
}

function run(tools: Tools, exe: string, args: readonly string[], env: NodeJS.ProcessEnv = {}): string {
  try {
    return execFileSync(exe, args, {
      encoding: 'utf8',
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, ...env, JAVA_HOME: tools.home },
      maxBuffer: 16 * 1024 * 1024,
    });
  } catch (error) {
    const failed = error as { stdout?: string; stderr?: string; message: string };
    throw new Error(`${path.basename(exe)} ${args.slice(0, 3).join(' ')} failed:\n${failed.stdout ?? ''}${failed.stderr ?? ''}${failed.message}`);
  }
}

const java = (tools: Tools, jar: string, args: readonly string[], env: NodeJS.ProcessEnv = {}): string => run(tools, tools.java, ['-Xmx1024M', '-Xss1m', ...(jar === tools.d8 ? ['-cp', jar, 'com.android.tools.r8.D8'] : ['-jar', jar]), ...args], env);

function secure(file: string): void {
  execFileSync(systemTool('icacls.exe'), [file, '/inheritance:r', '/grant:r', `*${userSid()}:F`], { stdio: 'ignore', windowsHide: true });
}

export function apkDump(tools: Tools, apk: string, folder: string): { manifest: string; dex: string } {
  fs.mkdirSync(folder, { recursive: true });
  execFileSync(systemTool('tar.exe'), ['-xf', apk, '-C', folder, 'classes.dex'], { stdio: 'ignore', windowsHide: true });
  return { manifest: run(tools, tools.aapt2, ['dump', 'xmltree', '--file', 'AndroidManifest.xml', apk]), dex: run(tools, tools.dexdump, [path.join(folder, 'classes.dex')]) };
}

export function testWire(tools: Tools, source: string, work: string): string {
  const classes = path.join(work, 'wire');
  fs.mkdirSync(classes, { recursive: true });
  run(tools, tools.javac, ['-encoding', 'UTF-8', '-d', classes, ...['Wire', 'Paths'].map((name) => path.join(source, 'src', 'app', 'harness', 'phone', `${name}.java`)), ...['WireTest', 'PathsTest'].map((name) => path.join(source, 'test', `${name}.java`))]);
  return run(tools, tools.java, ['-cp', classes, 'WireTest', path.join(source, 'test', 'vectors.json')]) + run(tools, tools.java, ['-Dfile.encoding=UTF-8', '-cp', classes, 'PathsTest']);
}

function ensureKeystore(tools: Tools, folder: string): { keystore: string; password: string; made: boolean } {
  const keystore = path.join(folder, 'harness.keystore');
  const passwordFile = path.join(folder, 'keystore.password');
  if (fs.existsSync(keystore)) {
    if (!fs.existsSync(passwordFile)) throw new Error(`${keystore} exists, but its password file ${passwordFile} is gone. Restore the folder from your backup.`);
    return { keystore, password: fs.readFileSync(passwordFile, 'utf8').trim(), made: false };
  }
  const password = randomBytes(32).toString('hex');
  fs.writeFileSync(passwordFile, password);
  secure(passwordFile);
  run(tools, tools.keytool, ['-genkeypair', '-keystore', keystore, '-storetype', 'PKCS12', '-alias', keyAlias, '-keyalg', 'EC', '-groupname', 'secp256r1', '-sigalg', 'SHA256withECDSA', '-validity', '10000', '-dname', 'CN=Harness phone app', '-storepass:env', 'HARNESS_ANDROID_KEY', '-keypass:env', 'HARNESS_ANDROID_KEY'], { HARNESS_ANDROID_KEY: password });
  secure(keystore);
  return { keystore, password, made: true };
}

function repoVersion(): string {
  const version: unknown = (JSON.parse(fs.readFileSync(path.join(repo, 'package.json'), 'utf8')) as { version?: unknown }).version;
  return typeof version === 'string' && version !== '' ? version : '0.0.0';
}

export function buildApk(dataDir: string, tools: Tools, options: { force?: boolean; source?: string; versionName?: string; variant?: Variant } = {}): Built {
  const source = options.source ?? appSource;
  const variant = options.variant ?? 'release';
  const folder = appFolder(dataDir, variant);
  fs.mkdirSync(folder, { recursive: true });
  const work = fs.mkdtempSync(path.join(folder, '.work-'));
  try {
    testWire(tools, source, work);
    const hash = sourceHash(source, variant);
    const last = readLatest(folder);
    if (options.force !== true && last !== null && last.source === hash && fs.existsSync(path.join(folder, last.file))) {
      return { latest: last, apk: path.join(folder, last.file), madeKey: false, skipped: true };
    }
    const versionCode = nextVersionCode(fs.readdirSync(folder), last);
    const versionName = options.versionName ?? repoVersion();
    const base = path.join(work, 'base.apk');
    const manifest = path.join(work, 'AndroidManifest.xml');
    fs.writeFileSync(manifest, variantManifest(fs.readFileSync(path.join(source, 'AndroidManifest.xml'), 'utf8'), variant));
    run(tools, tools.aapt2, ['compile', '--dir', path.join(source, 'res'), '-o', path.join(work, 'res.zip')]);
    const rename = variant === 'release' ? [] : ['--rename-manifest-package', applicationId[variant]];
    run(tools, tools.aapt2, ['link', '-o', base, '--manifest', manifest, ...rename, '-I', tools.androidJar, '--min-sdk-version', String(minSdk), '--target-sdk-version', String(targetSdk), '--version-code', String(versionCode), '--version-name', versionName, path.join(work, 'res.zip')]);
    const classes = path.join(work, 'classes');
    const flags = path.join(work, 'gen', flagsFile);
    fs.mkdirSync(path.dirname(flags), { recursive: true });
    fs.writeFileSync(flags, variantFlags(fs.readFileSync(path.join(source, flagsFile), 'utf8'), variant));
    const javaFiles = [...sourceFiles(path.join(source, 'src')).filter((file) => file.endsWith('.java') && path.resolve(file) !== path.resolve(source, flagsFile)), flags];
    run(tools, tools.javac, ['-source', '1.8', '-target', '1.8', '-Xlint:-options', '-encoding', 'UTF-8', '-bootclasspath', [tools.androidJar, tools.lambdaStubs].join(path.delimiter), '-d', classes, ...javaFiles]);
    const dex = path.join(work, 'dex');
    fs.mkdirSync(dex);
    java(tools, tools.d8, ['--release', '--min-api', String(minSdk), '--lib', tools.androidJar, '--output', dex, ...sourceFiles(classes).filter((file) => file.endsWith('.class'))]);
    run(tools, tools.jar, ['--update', '--no-manifest', '--file', base, '-C', dex, 'classes.dex']);
    const aligned = path.join(work, 'aligned.apk');
    run(tools, tools.zipalign, ['-f', '-p', '4', base, aligned]);
    const alignment = run(tools, tools.zipalign, ['-c', '-v', '-p', '4', aligned]);
    const arsc = alignment.split(/\r?\n/).find((line) => line.includes('resources.arsc'));
    if (arsc === undefined || arsc.includes('compressed')) throw new Error(`resources.arsc must be stored with no compression, or Android refuses the APK:\n${arsc ?? 'not in the APK'}`);
    const { keystore, password, made } = ensureKeystore(tools, folder);
    const signed = path.join(work, 'signed.apk');
    java(tools, tools.apksigner, ['sign', '--ks', keystore, '--ks-key-alias', keyAlias, '--ks-pass', 'env:HARNESS_ANDROID_KEY', '--key-pass', 'env:HARNESS_ANDROID_KEY', '--v4-signing-enabled', 'false', '--out', signed, aligned], { HARNESS_ANDROID_KEY: password });
    const verified = java(tools, tools.apksigner, ['verify', '-v', '--print-certs', signed]);
    const signer = /Signer #1 certificate SHA-256 digest: ([0-9a-f]{64})/i.exec(verified)?.[1]?.toLowerCase();
    if (!/^Verifies\b/.test(verified) || !/Verified using v[23] scheme \(APK Signature Scheme v[23]\): true/.test(verified) || signer === undefined) throw new Error(`apksigner verify did not pass:\n${verified}`);
    if (variant === 'release') {
      const dump = apkDump(tools, signed, path.join(work, 'check'));
      const problems = releaseProblems(dump.manifest, dump.dex);
      if (problems.length > 0) throw new Error(`The release APK has a debug trait, so the build keeps no APK: ${problems.join('; ')}.`);
    }
    const file = `harness-${versionCode}.apk`;
    const apk = path.join(folder, file);
    fs.copyFileSync(signed, apk);
    const bytes = fs.readFileSync(apk);
    const latest: Latest = { versionCode, versionName, sha256: createHash('sha256').update(bytes).digest('hex'), size: bytes.length, file, signer, source: hash };
    const next = path.join(work, 'latest.json');
    fs.writeFileSync(next, `${JSON.stringify(latest, null, 2)}\n`);
    replaceFile(next, path.join(folder, 'latest.json'));
    for (const name of fs.readdirSync(folder)) {
      const code = /^harness-(\d+)\.apk$/i.exec(name)?.[1];
      if (code !== undefined && Number(code) !== versionCode && Number(code) !== last?.versionCode) fs.rmSync(path.join(folder, name), { force: true });
    }
    return { latest, apk, madeKey: made, skipped: false };
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

export type PhoneAppPlan = 'none' | 'current' | 'no-tools' | 'build';

export function phoneAppPlan(probe: { keystore(): boolean; current(): boolean; tools(): boolean }): PhoneAppPlan {
  if (!probe.keystore()) return 'none';
  if (probe.current()) return 'current';
  return probe.tools() ? 'build' : 'no-tools';
}

export function keepPhoneApp(dataDir: string, env: NodeJS.ProcessEnv, source = appSource): string | null {
  const folder = appFolder(dataDir);
  const toolsDir = toolsFolder(env, dataDir);
  const found = { tools: null as Tools | null };
  const plan = phoneAppPlan({
    keystore: () => fs.existsSync(path.join(folder, 'harness.keystore')),
    current: () => {
      const last = readLatest(folder);
      return last !== null && last.source === sourceHash(source) && fs.existsSync(path.join(folder, last.file));
    },
    tools: () => {
      const result = findTools(toolsDir);
      found.tools = 'tools' in result ? result.tools : null;
      return found.tools !== null;
    },
  });
  if (plan === 'none' || plan === 'current') return null;
  if (found.tools === null) return `The phone app has changes, but the Android toolchain is not complete in ${toolsDir}, so this build made no phone app. Run "npm run android -- --fetch-tools".`;
  try {
    const built = buildApk(dataDir, found.tools, { source });
    return built.skipped ? null : `Built the phone app ${built.latest.versionName} (build ${built.latest.versionCode}) for the phones: ${built.apk}`;
  } catch (error) {
    const first = (error instanceof Error ? error.message : String(error)).split(/\r?\n/)[0]?.slice(0, 300) ?? '';
    return `The phone app was not built: ${first} Run "npm run android" to see the whole cause.`;
  }
}

if (import.meta.main) {
  stopInsidePackage('android');
  const args = process.argv.slice(2);
  const dataDir = dataFolder(process.env);
  const folder = toolsFolder(process.env, dataDir);
  if (args.includes('--fetch-tools')) await fetchTools(path.join(dataDir, 'android-tools'));
  const found = findTools(folder);
  if ('missing' in found) {
    process.stderr.write(`${missingText(folder, dataDir, found.missing)}\n`);
    process.exit(1);
  }
  const variant: Variant = args.includes('--debug') ? 'debug' : 'release';
  const built = buildApk(dataDir, found.tools, { force: args.includes('--force'), variant });
  const { latest, apk } = built;
  const name = variant === 'debug' ? 'debug phone app' : 'phone app';
  if (built.skipped) {
    process.stdout.write(`The ${name} has no change since build ${latest.versionCode}: ${apk}\nUse "npm run android -- --force" to build it again.\n`);
  } else {
    process.stdout.write(`Built the ${name} ${latest.versionName} (build ${latest.versionCode}): ${apk} (${Math.ceil(latest.size / 1024)} KB)\nSHA-256 ${latest.sha256}\napksigner verify: OK\n`);
    if (variant === 'release') process.stdout.write('The phone gets it from the device listener at /phone/latest.json and /phone/app.apk.\n');
    else process.stdout.write(`The debug app (${applicationId.debug}) is only for tests with adb. The device listener never gives it to a phone.\n`);
  }
  if (built.madeKey && variant === 'release') process.stdout.write(`New signing key in ${appFolder(dataDir)}. Back up this folder: without it, each phone must uninstall the app and pair again.\n`);
}
