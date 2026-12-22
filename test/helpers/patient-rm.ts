import fs from 'node:fs';
import { setTimeout as pause } from 'node:timers/promises';

const { rmSync } = fs;
const { rm } = fs.promises;
const { now } = Date;
const held = new Set(['EBUSY', 'EPERM', 'ENOTEMPTY']);

fs.rmSync = (target, options) => rmSync(target, options?.recursive === true ? { maxRetries: 4, retryDelay: 100, ...options } : options);

fs.promises.rm = async (target, options) => {
  if (options?.recursive !== true) return rm(target, options);
  for (const end = now() + 90_000; ; await pause(100)) {
    try {
      return await rm(target, { ...options, maxRetries: 0 });
    } catch (error) {
      if (!held.has((error as NodeJS.ErrnoException).code ?? '') || now() > end) throw error;
    }
  }
};
