import fs from 'node:fs';
import { loadConfig, type HarnessConfig } from '@harness/protocol/config';
import { hostLine } from '@harness/protocol/pipe';
import { connectHost, pipeAnswers } from '@harness/protocol/pipe-client';

export async function quitHost(config: HarnessConfig, options: { limitMs?: number; log?: (line: string) => void } = {}): Promise<'stopped' | 'none' | 'timeout'> {
  if (!fs.existsSync(config.tokenFile)) return 'none';
  const socket = await connectHost(config);
  if (socket === null) return 'none';
  const limitMs = options.limitMs ?? 20_000;
  let timer: NodeJS.Timeout | undefined;
  const closed = await new Promise<boolean>((resolve) => {
    timer = setTimeout(() => resolve(false), limitMs);
    socket.once('close', () => resolve(true));
    socket.once('error', () => resolve(true));
    socket.write(hostLine({ __host: 'quit' }));
  });
  clearTimeout(timer);
  if (!closed) {
    socket.destroy();
    (options.log ?? ((line) => process.stderr.write(`${line}\n`)))(`The Session host did not stop within ${limitMs / 1000} s. See the host log in ${config.logsDir}.`);
    return 'timeout';
  }
  for (let i = 0; i < 100 && (await pipeAnswers(config.pipeName)); i++) await new Promise((resolve) => setTimeout(resolve, 100));
  return 'stopped';
}

if (import.meta.main) {
  const result = await quitHost(loadConfig(process.env));
  if (result !== 'timeout') process.stdout.write(result === 'stopped' ? 'The Session host and the engine server stopped.\n' : 'No Session host runs.\n');
}
