import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { loadConfig } from '@harness/protocol/config';
import { stopInsidePackage } from './app-package.ts';

stopInsidePackage('start');
const exe = path.join(loadConfig(process.env).dataDir, 'window', 'Harness.exe');
if (!fs.existsSync(exe)) {
  process.stderr.write(`${exe} is missing. Run npm run build first.\n`);
  process.exit(1);
}
spawn(exe, [], { detached: true, stdio: 'ignore' }).unref();
