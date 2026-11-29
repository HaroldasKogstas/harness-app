import fs from 'node:fs';
import { loadConfig } from '@harness/protocol/config';
import { hostLine } from '@harness/protocol/pipe';
import { connectHost } from '@harness/protocol/pipe-client';

const pidFile = process.argv[2] ?? '';
const config = loadConfig(process.env);
const socket = await connectHost(config);
if (socket === null) process.exit(1);
if (fs.existsSync(pidFile)) {
  socket.write(hostLine({ __host: 'server-ready', port: 12345 }));
} else {
  const program = `require('node:fs').writeFileSync(${JSON.stringify(pidFile)}, String(process.pid)); setTimeout(() => {}, 60000);`;
  const env = Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined));
  socket.write(hostLine({ __host: 'start-program', command: process.execPath, args: ['-e', program], env, label: 'Made-up editor', checkCode: false }));
  while (!fs.existsSync(pidFile) || fs.readFileSync(pidFile, 'utf8') === '') await new Promise((resolve) => setTimeout(resolve, 50));
  process.exit(3);
}
