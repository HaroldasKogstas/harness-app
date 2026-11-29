import WebSocket from 'ws';
import type { ClientMessage, ServerMessage } from '@harness/protocol';
import type { TestInstance } from './instance.ts';

export async function sendToServer(instance: TestInstance, message: ClientMessage): Promise<void> {
  const origin = `127.0.0.1:${instance.port}`;
  const socket = new WebSocket(`ws://${origin}/ws`, { headers: { Host: origin, Origin: `http://${origin}`, Cookie: `harness_token=${instance.token()}` } });
  await new Promise<void>((resolve, reject) => {
    socket.once('open', () => resolve());
    socket.once('error', reject);
  });
  await new Promise<void>((resolve, reject) => socket.send(JSON.stringify(message), (error) => (error === undefined || error === null ? resolve() : reject(error))));
  socket.close();
}

export async function snapshotOf(instance: TestInstance): Promise<Extract<ServerMessage, { type: 'snapshot' }>> {
  const origin = `127.0.0.1:${instance.port}`;
  const socket = new WebSocket(`ws://${origin}/ws`, { headers: { Host: origin, Origin: `http://${origin}`, Cookie: `harness_token=${instance.token()}` } });
  const snapshot = await new Promise<Extract<ServerMessage, { type: 'snapshot' }>>((resolve, reject) => {
    socket.on('message', (data) => {
      const message = JSON.parse(String(data)) as ServerMessage;
      if (message.type === 'snapshot') resolve(message);
    });
    socket.once('error', reject);
  });
  socket.close();
  return snapshot;
}
