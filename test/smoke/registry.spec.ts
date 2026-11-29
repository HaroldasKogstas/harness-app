import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import WebSocket from 'ws';
import type { ListedSession, RegistryProcess } from '@harness/extension-api';
import { buildFolder, processHelper, readCurrent } from '@harness/protocol/builds';
import type { ServerMessage } from '@harness/protocol';
import { createTestInstance, repo } from '../helpers/instance.ts';

const riderId = '5e55a0f1-0000-4000-8000-000000000003';
const sleeperScript = 'setTimeout(() => {}, 600000)';

function connect(port: number, token: string): { socket: WebSocket; registry: () => RegistryProcess[]; sessions: Map<string, ListedSession> } {
  const socket = new WebSocket(`ws://127.0.0.1:${port}/ws`, {
    headers: { Host: `127.0.0.1:${port}`, Origin: `http://127.0.0.1:${port}`, Cookie: `harness_token=${token}` },
  });
  let registry: RegistryProcess[] = [];
  const sessions = new Map<string, ListedSession>();
  socket.on('message', (data) => {
    const message = JSON.parse(String(data)) as ServerMessage;
    if (message.type === 'snapshot') {
      registry = message.registry;
      for (const session of message.sessions) sessions.set(session.sessionId, session);
    } else if (message.type === 'registry') {
      registry = message.processes;
    } else if (message.type === 'session-added' || message.type === 'session-changed') {
      sessions.set(message.session.sessionId, message.session);
    }
  });
  return { socket, registry: () => registry, sessions };
}

test('the snapshot holds the live registry facts of a CLI in Rider, its changes reach the UI, and its Session gets the Origin Rider', async () => {
  const instance = await createTestInstance();
  const children: ChildProcess[] = [];
  try {
    instance.seedFakeEngine();
    instance.build();
    const rider = path.join(path.dirname(instance.dataDir), 'rider64.exe');
    fs.copyFileSync(process.execPath, rider);
    const script = `const c = require('node:child_process').spawn(process.argv[1], ['-e', ${JSON.stringify(sleeperScript)}], { stdio: 'ignore', windowsHide: true }); process.stdout.write(String(c.pid)); ${sleeperScript};`;
    const parent = spawn(rider, ['-e', script, process.execPath], { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
    children.push(parent);
    const pid = await new Promise<number>((resolve) => parent.stdout?.once('data', (data: Buffer) => resolve(Number(String(data).trim()))));
    const current = readCurrent(instance.dataDir)?.current ?? 0;
    const table = execFileSync(processHelper(buildFolder(instance.dataDir, current)), { encoding: 'utf8', windowsHide: true });
    const procStart = table
      .split('\n')
      .filter((row) => row !== '')
      .map((row) => JSON.parse(row) as { pid: number; start: string | null })
      .find((row) => row.pid === pid)?.start;
    const sessions = path.join(instance.claudeDir, 'sessions');
    fs.mkdirSync(sessions);
    const record = { pid, sessionId: riderId, procStart, kind: 'interactive', entrypoint: 'cli', status: 'waiting', waitingFor: 'permission prompt', statusUpdatedAt: 1793534564151 };
    fs.writeFileSync(path.join(sessions, `${pid}.json`), JSON.stringify(record));

    instance.startHost({ HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
    const client = connect(await instance.serverPort(), instance.token());

    await expect.poll(client.registry).toEqual([{ pid, procStart, sessionId: riderId, kind: 'interactive', entrypoint: 'cli', status: 'waiting', waitingFor: 'permission prompt', statusUpdatedAt: 1793534564151 }]);
    fs.writeFileSync(path.join(sessions, `${pid}.json`), JSON.stringify({ ...record, status: 'busy', waitingFor: undefined }));
    await expect.poll(() => client.registry().map((process) => [process.status, process.waitingFor])).toEqual([['busy', null]]);

    const project = path.join(instance.claudeDir, 'projects', 'C--work-rider');
    fs.mkdirSync(project, { recursive: true });
    const prompt = { type: 'user', uuid: 'p1', parentUuid: null, entrypoint: 'cli', cwd: 'C:\\work\\rider', timestamp: '2026-10-20T12:00:00.000Z' };
    fs.writeFileSync(path.join(project, `${riderId}.jsonl`), `${JSON.stringify({ ...prompt, message: { role: 'user', content: 'Hello from Rider' }, origin: { kind: 'human' } })}\n`);
    await expect.poll(() => client.sessions.get(riderId)?.origin).toBe('rider');

    fs.rmSync(path.join(sessions, `${pid}.json`));
    await expect.poll(client.registry).toEqual([]);
    client.socket.close();
  } finally {
    for (const child of children) child.kill();
    await instance.quit();
    instance.dispose();
  }
});
