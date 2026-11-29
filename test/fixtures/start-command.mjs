import { spawn } from 'node:child_process';
import fs from 'node:fs';

const [mode, pidFile] = process.argv.slice(2);
if (mode === 'fail') {
  console.log('Looking for the editor...');
  console.error('No editor here.');
  process.exit(3);
}
if (mode === 'slow') {
  console.log('Waiting for the editor...');
  setTimeout(() => {}, 20_000);
} else {
  const editor = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 600000)'], { detached: true, stdio: 'ignore', windowsHide: true });
  fs.writeFileSync(pidFile, String(editor.pid));
  editor.unref();
  console.log(`Made-up editor started in ${process.cwd()}`);
}
