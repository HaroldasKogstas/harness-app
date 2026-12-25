import fs from 'node:fs';
import path from 'node:path';
import { readBuildInfo, startCommand } from '@harness/protocol/builds';
import { ConfigError, loadConfig, sidVariable } from '@harness/protocol/config';
import { createLog, keepRunning } from '@harness/protocol/log';
import { raisePriority } from '@harness/protocol/priority';
import { startHost } from './host.ts';
import { ownSid } from './own-sid.ts';

const buildDir = path.join(import.meta.dirname, '..');

raisePriority();

const sid = ownSid();
if (sid !== undefined) process.env[sidVariable] = sid;

try {
  const config = loadConfig(process.env);
  const host = await startHost({
    config,
    server: (build) => startCommand(config.dataDir, 'server', build),
    processEnv: process.env,
    goodWaitMs: Number(process.env.HARNESS_GOOD_WAIT_MS) || undefined,
    onQuit: () => process.exit(0),
    build: fs.existsSync(path.join(buildDir, 'build.json')) ? readBuildInfo(buildDir).number : undefined,
  });
  if (host === 'pipe-in-use') process.exit(0);
  keepRunning(createLog(config.logsDir, 'host'));
} catch (error) {
  if (!(error instanceof ConfigError)) throw error;
  process.stderr.write(`${error.message}\n`);
  process.exit(1);
}
