import { loadConfig, type HarnessConfig } from '@harness/protocol/config';
import { createLineSplitter } from '@harness/protocol/lines';
import { hostLine, parseHostLine, restartParts, type RestartPart } from '@harness/protocol/pipe';
import { connectHost } from '@harness/protocol/pipe-client';

export type { RestartPart };

export async function restart(config: HarnessConfig, part: RestartPart): Promise<string> {
  const socket = await connectHost(config);
  if (socket === null) return 'No Session host runs.';
  return new Promise((resolve) => {
    socket.on(
      'data',
      createLineSplitter((line) => {
        const message = parseHostLine(line);
        if (message?.__host !== 'restarting') return;
        socket.destroy();
        if (message.asks !== undefined) resolve(message.asks === 'window' ? 'The engine server does not run, so nobody knows which Sessions are busy. The window asks you before it restarts.' : 'The engine server does not run, and no window is open to ask you. Nothing restarts. Run npm run quit, then npm start.');
        else resolve(part === 'server' ? 'The engine server restarts. The Engines keep running.' : part === 'window' ? 'The window restarts.' : 'A Full restart waits until no Session is busy. The window shows the busy Sessions.');
      }),
    );
    socket.once('close', () => resolve('The Session host closed the pipe.'));
    socket.write(hostLine({ __host: 'restart', part }));
  });
}

if (import.meta.main) {
  const part = restartParts.find((name) => name === process.argv[2]);
  if (part === undefined) {
    process.stderr.write('Usage: npm run restart -- <server|window|all>\n');
    process.exit(1);
  }
  process.stdout.write(`${await restart(loadConfig(process.env), part)}\n`);
}
