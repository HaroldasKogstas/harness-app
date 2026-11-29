import { spawn } from 'node:child_process';
import fs from 'node:fs';

const [mode, pidFile] = [process.argv[2], process.argv[3] ?? ''];

if (mode === 'hold') {
  setTimeout(() => process.exit(0), 60_000);
} else if (mode === 'middle') {
  const holder = spawn(process.execPath, [import.meta.filename, 'hold', pidFile], { stdio: 'inherit', windowsHide: true, detached: true });
  fs.writeFileSync(pidFile, String(holder.pid));
  process.exit(0);
} else {
  spawn(process.execPath, [import.meta.filename, 'middle', mode ?? ''], { stdio: 'inherit', windowsHide: true }).once('exit', () => process.stdout.write('{"type":"ready"}\n'));
  setInterval(() => {}, 1000);
}
