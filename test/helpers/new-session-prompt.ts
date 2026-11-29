import WebSocket from 'ws';
import type { ClientMessage, ServerMessage } from '@harness/protocol';
import { newSessionStateOf } from '@harness/protocol/launch';

export async function promptNewSession(port: number, token: string, folder: string, text: string, open: ClientMessage = { type: 'tab-new-session', folder }): Promise<ServerMessage[]> {
  const origin = `127.0.0.1:${port}`;
  const socket = new WebSocket(`ws://${origin}/ws`, { headers: { Host: origin, Origin: `http://${origin}`, Cookie: `harness_token=${token}` } });
  const messages: ServerMessage[] = [];
  let step: 'snapshot' | 'page' | 'reply' = 'snapshot';
  let ran = false;
  try {
    return await new Promise<ServerMessage[]>((resolve, reject) => {
      socket.on('error', reject);
      socket.on('close', () => reject(new Error('The engine server closed the socket.')));
      socket.on('message', (data) => {
        const message = JSON.parse(String(data)) as ServerMessage;
        messages.push(message);
        if (message.type === 'snapshot' && step === 'snapshot') {
          step = 'page';
          socket.send(JSON.stringify(open));
        } else if (message.type === 'tabs' && step === 'page') {
          const tab = message.tabs.tabs.find((item) => item.id === message.tabs.active);
          const pageFolder = tab?.page?.id === 'new-session' ? newSessionStateOf(tab.page.state).folder : null;
          if (tab === undefined || pageFolder !== folder) {
            reject(new Error(`The New Session page is on ${String(pageFolder)}, not on the scratch folder ${folder}. No Prompt was sent.`));
            return;
          }
          step = 'reply';
          const prompt: ClientMessage = { type: 'send-prompt', tab: tab.id, draft: { parts: [{ kind: 'text', text }], cursor: 0 } };
          socket.send(JSON.stringify(prompt));
        } else if (message.type === 'ask' && message.ask !== null) {
          reject(new Error(`The engine server asks before the Prompt: ${JSON.stringify(message.ask)}`));
        } else if (message.type === 'engine' && step === 'reply') {
          if (message.engine?.state === 'running') ran = true;
          if (message.engine?.state === 'stopped' || (ran && message.engine?.state === 'idle')) resolve(messages);
        }
      });
    });
  } finally {
    socket.close();
  }
}
