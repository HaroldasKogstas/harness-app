import readline from 'node:readline';

const send = (message: Record<string, unknown>): void => void process.stdout.write(`${JSON.stringify(message)}\n`);

readline.createInterface({ input: process.stdin }).on('line', (line) => {
  const message = JSON.parse(line) as { id?: number; method?: string; params?: { protocolVersion?: string; arguments?: { text?: string } } };
  if (message.method === 'initialize') send({ jsonrpc: '2.0', id: message.id, result: { protocolVersion: message.params?.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'stub', version: '1.0.0' } } });
  else if (message.method === 'tools/list') send({ jsonrpc: '2.0', id: message.id, result: { tools: [{ name: 'slow_echo', description: 'Wait 8 seconds, then echo the text.', inputSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] } }] } });
  else if (message.method === 'tools/call') setTimeout(() => send({ jsonrpc: '2.0', id: message.id, result: { content: [{ type: 'text', text: `echo: ${message.params?.arguments?.text ?? ''}` }] } }), 8000);
  else if (message.id !== undefined) send({ jsonrpc: '2.0', id: message.id, result: {} });
});
