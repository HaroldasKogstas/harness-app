import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import WebSocket from 'ws';
import type { ListedSession } from '@harness/extension-api';
import type { ServerMessage } from '@harness/protocol';
import { createTestInstance, repo } from '../helpers/instance.ts';

const helloId = '00000000-0000-4000-8000-000000000000';
const appId = '5e55a0f1-0000-4000-8000-000000000001';
const cliId = '5e55a0f1-0000-4000-8000-000000000002';

function lastAiTitle(file: string): string | undefined {
  return fs
    .readFileSync(file, 'utf8')
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => JSON.parse(line) as { dir?: string; line?: { type?: string; aiTitle?: string }; type?: string; aiTitle?: string })
    .map((record) => (record.dir === undefined ? record : (record.line ?? {})))
    .findLast((line) => line.type === 'ai-title')?.aiTitle;
}

function connect(port: number, token: string): { socket: WebSocket; sessions: Map<string, ListedSession>; messages: ServerMessage[] } {
  const socket = new WebSocket(`ws://127.0.0.1:${port}/ws`, {
    headers: { Host: `127.0.0.1:${port}`, Origin: `http://127.0.0.1:${port}`, Cookie: `harness_token=${token}` },
  });
  const sessions = new Map<string, ListedSession>();
  const messages: ServerMessage[] = [];
  socket.on('message', (data) => {
    const message = JSON.parse(String(data)) as ServerMessage;
    messages.push(message);
    if (message.type === 'snapshot') for (const session of message.sessions) sessions.set(session.sessionId, session);
    else if (message.type === 'session-added' || message.type === 'session-changed') sessions.set(message.session.sessionId, message.session);
    else if (message.type === 'session-removed') sessions.delete(message.sessionId);
  });
  return { socket, sessions, messages };
}

const line = (value: Record<string, unknown>): string => `${JSON.stringify(value)}\n`;

test('the snapshot holds the Session list of the Claude folder, and live events add, change, and remove Sessions, also a new Harness Session with its Session states and its turn end', async () => {
  const instance = await createTestInstance();
  try {
    instance.seedFakeEngine();
    const project = path.join(instance.claudeDir, 'projects', 'C--work-app');
    fs.mkdirSync(project, { recursive: true });
    fs.copyFileSync(path.join(repo, 'test', 'fixtures', 'transcripts', 'sessions', 'app.jsonl'), path.join(project, `${appId}.jsonl`));
    instance.build();
    instance.startHost({ HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
    const client = connect(await instance.serverPort(), instance.token());

    await expect.poll(() => client.sessions.get(appId)).toMatchObject({
      name: 'Build fix',
      origin: 'app',
      project: { path: 'C:\\work\\app3', name: 'app3', folderGone: true },
      folder: 'C:\\work\\app3',
      created: Date.parse('2026-10-04T08:00:01.000Z'),
      length: 5,
    });
    expect(client.sessions.get(helloId)).toMatchObject({ name: lastAiTitle(path.join(repo, 'test', 'fixtures', 'transcripts', 'hello.jsonl')), origin: 'harness', length: 1 });

    const cliFile = path.join(project, `${cliId}.jsonl`);
    const prompt = { type: 'user', uuid: 'p1', parentUuid: null, entrypoint: 'cli', cwd: 'C:\\work\\cli', timestamp: '2026-10-20T12:00:00.000Z' };
    fs.writeFileSync(cliFile, line({ ...prompt, message: { role: 'user', content: 'Hello from a CLI' }, origin: { kind: 'human' } }));
    await expect.poll(() => client.sessions.get(cliId)?.name).toBe('Hello from a CLI');
    fs.appendFileSync(cliFile, line({ type: 'custom-title', customTitle: 'Renamed in the CLI' }));
    await expect.poll(() => client.sessions.get(cliId)?.name).toBe('Renamed in the CLI');
    fs.rmSync(cliFile);
    await expect.poll(() => client.sessions.has(cliId)).toBe(false);

    const tab = client.messages.find((message) => message.type === 'snapshot')?.tabs.active;
    client.socket.send(JSON.stringify({ type: 'send-prompt', tab, draft: { parts: [{ kind: 'text', text: 'Hello' }], cursor: 0 } }));
    const harness = (): ListedSession | undefined => [...client.sessions.values()].find((session) => ![helloId, appId].includes(session.sessionId));
    await expect.poll(harness).toMatchObject({ origin: 'harness', name: lastAiTitle(path.join(repo, 'test', 'fixtures', 'runs', 'hello.jsonl')), length: 2 });
    const harnessId = harness()?.sessionId ?? '';
    await expect.poll(() => client.messages.some((message) => message.type === 'turn-finished' && message.sessionId === harnessId)).toBe(true);
    expect(client.messages.flatMap((message) => (message.type === 'session-state' && message.sessionId === harnessId ? [message.state.state] : []))).toEqual(['running', 'idle']);
    expect(client.messages.find((message) => message.type === 'snapshot')).toHaveProperty('states');

    expect(client.messages.filter((message) => message.type === 'snapshot')).toHaveLength(1);
    const cliEvents = client.messages.flatMap((message) => {
      if (message.type === 'session-removed') return message.sessionId === cliId ? [message.type] : [];
      if (message.type === 'session-added' || message.type === 'session-changed') return message.session.sessionId === cliId ? [message.type] : [];
      return [];
    });
    expect(cliEvents).toEqual(['session-added', 'session-changed', 'session-removed']);
    client.socket.close();
  } finally {
    await instance.quit();
    instance.dispose();
  }
});

test('the snapshot holds the links of the app records in the LOCALAPPDATA of the test instance, and a new app record and an app rewind reach the UI with no restart', async () => {
  const instance = await createTestInstance();
  try {
    const sourceId = '5e55a0f1-0000-4000-8000-000000000011';
    const forkId = '5e55a0f1-0000-4000-8000-000000000012';
    const childId = '5e55a0f1-0000-4000-8000-000000000013';
    const project = path.join(instance.claudeDir, 'projects', 'C--work-app');
    fs.mkdirSync(project, { recursive: true });
    const app = { entrypoint: 'claude-desktop', cwd: 'C:\work\app', timestamp: '2026-10-20T12:00:00.000Z' };
    const prompt = (uuid: string, parentUuid: string | null, sessionId: string, text: string): Record<string, unknown> => ({
      ...app,
      type: 'user',
      uuid,
      parentUuid,
      sessionId,
      message: { role: 'user', content: text },
      origin: { kind: 'human' },
    });
    fs.writeFileSync(path.join(project, `${sourceId}.jsonl`), [prompt('s1', null, sourceId, 'Start'), prompt('s2', 's1', sourceId, 'Go on')].map(line).join(''));
    fs.writeFileSync(path.join(project, `${forkId}.jsonl`), [prompt('s1', null, sourceId, 'Start'), prompt('f2', 's1', forkId, 'Another way')].map(line).join(''));
    fs.writeFileSync(path.join(project, `${childId}.jsonl`), line(prompt('c1', null, childId, 'A side task')));
    const records = path.join(instance.env.LOCALAPPDATA ?? '', 'Claude-Data', 'claude_test', 'claude-code-sessions', 'account-1', 'org-1');
    fs.mkdirSync(records, { recursive: true });
    fs.writeFileSync(path.join(records, 'local_source.json'), JSON.stringify({ cliSessionId: sourceId, title: 'Name from the app' }));
    fs.writeFileSync(path.join(records, 'local_fork.json'), JSON.stringify({ cliSessionId: forkId, forkedFromSessionId: 'local_source' }));
    instance.build();
    instance.startHost({ HARNESS_ENGINE: path.join(repo, 'tools', 'fake-engine.ts') });
    const client = connect(await instance.serverPort(), instance.token());

    await expect.poll(() => client.sessions.get(forkId)?.link).toEqual({ kind: 'fork', source: sourceId, forkPoint: 's1' });
    expect(client.sessions.get(sourceId)).toMatchObject({ name: 'Start', link: null });

    fs.writeFileSync(path.join(records, 'local_child.json'), JSON.stringify({ cliSessionId: childId, spawnedFrom: { sessionId: 'local_source' } }));
    await expect.poll(() => client.sessions.get(childId)?.link).toEqual({ kind: 'child', parent: sourceId });

    const rewoundId = '5e55a0f1-0000-4000-8000-000000000014';
    fs.writeFileSync(path.join(project, `${rewoundId}.jsonl`), [prompt('s1', null, rewoundId, 'Start'), prompt('r2', 's1', rewoundId, 'Go back')].map(line).join(''));
    fs.writeFileSync(path.join(records, 'local_source.json'), JSON.stringify({ cliSessionId: rewoundId, priorCliSessionIds: [sourceId] }));
    await expect.poll(() => client.sessions.has(sourceId)).toBe(false);
    expect(client.sessions.get(rewoundId)).toMatchObject({ name: 'Start', link: null });
    await expect.poll(() => client.sessions.get(forkId)?.link).toEqual({ kind: 'fork', source: rewoundId, forkPoint: 's1' });
    client.socket.close();
  } finally {
    await instance.quit();
    instance.dispose();
  }
});
