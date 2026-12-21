import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { systemTool } from '@harness/protocol/config';

export const toolDownloads = [
  {
    part: 'jdk',
    url: 'https://github.com/adoptium/temurin17-binaries/releases/download/jdk-17.0.19%2B10/OpenJDK17U-jdk_x64_windows_hotspot_17.0.19_10.zip',
    sha256: 'b5b235c48adf6a081874b812c630b9f4b5f637b7a5ed18b9174d08a41ec4c235',
    size: 190_807_860,
  },
  {
    part: 'build-tools',
    url: 'https://dl.google.com/android/repository/build-tools_r34-windows.zip',
    sha256: '9be665ad74ef22bf0e489b37db465074484df79b95f26d759945d5c25a47b326',
    size: 58_253_258,
  },
  {
    part: 'platform',
    url: 'https://dl.google.com/android/repository/platform-33_r02.zip',
    sha256: 'f851b13fe89f8510a1250df5e8593e86176b2428f4f3cbe0e304a85818c07bc8',
    size: 67_334_130,
  },
] as const;

async function download(url: string, file: string, sha256: string, size: number): Promise<void> {
  const reply = await fetch(url, { redirect: 'follow' });
  if (!reply.ok || reply.body === null) throw new Error(`The download of ${url} failed: HTTP ${reply.status}.`);
  const hash = createHash('sha256');
  const out = fs.createWriteStream(file);
  let done = 0;
  let shown = 0;
  for await (const chunk of reply.body as unknown as AsyncIterable<Uint8Array>) {
    hash.update(chunk);
    done += chunk.length;
    if (!out.write(chunk)) await new Promise((resolve) => out.once('drain', resolve));
    if (done - shown > size / 10) {
      shown = done;
      process.stdout.write(`  ${Math.round(done / 1048576)} of ${Math.round(size / 1048576)} MB\n`);
    }
  }
  await new Promise<void>((resolve, reject) => out.end((error?: Error | null) => (error ? reject(error) : resolve())));
  const got = hash.digest('hex');
  if (got !== sha256) {
    fs.rmSync(file, { force: true });
    throw new Error(`The SHA-256 of ${url} is ${got}, not ${sha256}. The file was deleted. Nothing was installed.`);
  }
}

export async function fetchTools(folder: string): Promise<void> {
  const zips = path.join(folder, 'downloads');
  fs.mkdirSync(zips, { recursive: true });
  for (const item of toolDownloads) {
    const into = path.join(folder, item.part);
    if (fs.existsSync(into) && fs.readdirSync(into).length > 0) {
      process.stdout.write(`${item.part}: already in ${into}\n`);
      continue;
    }
    const zip = path.join(zips, path.basename(new URL(item.url).pathname));
    process.stdout.write(`${item.part}: downloading ${item.url}\n`);
    await download(item.url, zip, item.sha256, item.size);
    const staging = `${into}.part`;
    fs.rmSync(staging, { recursive: true, force: true });
    fs.mkdirSync(staging, { recursive: true });
    execFileSync(systemTool('tar.exe'), ['-xf', zip, '-C', staging], { stdio: 'ignore', windowsHide: true });
    fs.renameSync(staging, into);
    fs.rmSync(zip, { force: true });
    process.stdout.write(`${item.part}: ready in ${into}\n`);
  }
}
