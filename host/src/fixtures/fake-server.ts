import fs from 'node:fs';
import path from 'node:path';
import { loadConfig } from '@harness/protocol/config';
import { hostLine } from '@harness/protocol/pipe';
import { connectHost } from '@harness/protocol/pipe-client';

const config = loadConfig(process.env);
const report = {
  names: Object.keys(process.env),
  HARNESS_DATA_DIR: process.env.HARNESS_DATA_DIR ?? null,
  CLAUDE_CONFIG_DIR: process.env.CLAUDE_CONFIG_DIR ?? null,
  places: { LOCALAPPDATA: process.env.LOCALAPPDATA, APPDATA: process.env.APPDATA, TEMP: process.env.TEMP, USERPROFILE: process.env.USERPROFILE, HOME: process.env.HOME },
};
fs.writeFileSync(path.join(config.dataDir, 'fake-server-env.json'), JSON.stringify(report));
const socket = await connectHost(config);
if (socket === null) process.exit(1);
socket.write(hostLine({ __host: 'server-ready', port: 12345 }));
socket.on('data', (data) => fs.appendFileSync(path.join(config.dataDir, 'fake-server-in.txt'), data));
socket.on('close', () => process.exit(0));
