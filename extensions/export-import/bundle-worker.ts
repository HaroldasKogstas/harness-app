import fs from 'node:fs';
import { parentPort, workerData } from 'node:worker_threads';
import { strToU8, Zip, ZipDeflate } from 'fflate';
import type { DataPlace } from '@harness/extension-api';
import type { BundleEntry } from './bundle.ts';

const chunk = 4 * 1024 * 1024;
const { target, entries } = workerData as { target: string; entries: BundleEntry[] };
const temp = `${target}.part`;

function snapshotSize(file: string): number {
  const size = fs.statSync(file).size;
  const fd = fs.openSync(file, 'r');
  try {
    const tail = Buffer.alloc(Math.min(size, chunk));
    for (let end = size; end > 0; end -= tail.length) {
      const start = Math.max(0, end - tail.length);
      const read = fs.readSync(fd, tail, 0, end - start, start);
      const newline = tail.subarray(0, read).lastIndexOf(10);
      if (newline !== -1) return start + newline + 1;
    }
    return 0;
  } finally {
    fs.closeSync(fd);
  }
}

function base64At({ file, from, length }: DataPlace): string {
  const fd = fs.openSync(file, 'r');
  try {
    const data = Buffer.alloc(length);
    fs.readSync(fd, data, 0, length, from);
    return data.toString('latin1');
  } finally {
    fs.closeSync(fd);
  }
}

let out: number | null = null;

try {
  const sizes = entries.map((entry) => ('file' in entry ? (entry.snapshot === true ? snapshotSize(entry.file) : fs.statSync(entry.file).size) : 0));
  const total = sizes.reduce((sum, size) => sum + size, 0);
  let done = 0;
  let last = 0;
  const sink = fs.openSync(temp, 'w');
  out = sink;
  let failure: Error | null = null;
  const zip = new Zip((error, data) => {
    if (error !== null) failure = error;
    else fs.writeSync(sink, data);
  });
  for (const [index, entry] of entries.entries()) {
    const file = new ZipDeflate(entry.name, { level: 6 });
    zip.add(file);
    if ('text' in entry) file.push(strToU8(entry.text), true);
    else if ('base64' in entry || 'at' in entry) file.push(Buffer.from('at' in entry ? base64At(entry.at) : entry.base64, 'base64'), true);
    else {
      const size = sizes[index] ?? 0;
      const fd = fs.openSync(entry.file, 'r');
      try {
        const buffer = Buffer.alloc(chunk);
        let at = 0;
        do {
          const read = fs.readSync(fd, buffer, 0, Math.min(chunk, size - at), at);
          at += read;
          done += read;
          file.push(buffer.subarray(0, read), at >= size || read === 0);
          if (read === 0) break;
          if (done - last >= chunk) {
            last = done;
            parentPort?.postMessage({ type: 'progress', done, total });
          }
        } while (at < size);
      } finally {
        fs.closeSync(fd);
      }
    }
  }
  zip.end();
  fs.closeSync(sink);
  out = null;
  if (failure !== null) throw failure;
  fs.renameSync(temp, target);
  parentPort?.postMessage({ type: 'progress', done: total, total });
  parentPort?.postMessage({ type: 'done' });
} catch (error) {
  if (out !== null) fs.closeSync(out);
  fs.rmSync(temp, { force: true });
  parentPort?.postMessage({ type: 'error', message: error instanceof Error ? error.message : String(error) });
}
