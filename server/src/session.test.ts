import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createSdkMcpServer, tool, type McpSdkServerConfigWithInstance, type SpawnOptions } from '@anthropic-ai/claude-agent-sdk';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { LiveEvent, RegistryProcess, SessionList, SessionRegistry } from '@harness/extension-api';
import type { SessionEvent } from '@harness/protocol';
import { harnessServerName } from './agent-tools.ts';
import { openContext } from './context.ts';
import { createEngines } from './engines.ts';
import { createGrants, type Grants } from './grants.ts';
import { fullMargin, fullText, openKeepWarm, pingCheck } from './keep-warm.ts';
import { migrations } from './migrations.ts';
import { createSentPrompts, type SentPrompts } from './sent-prompts.ts';
import { createCoreServices } from './services.ts';
import { agentPrompt } from '@harness/protocol/agent-message';
import { createSession, hasTranscript, resultText, toolUseTime, untoldOf, type Session, type SessionLaunch, type SessionOptions } from './session.ts';
import type { CompactWindow } from '@harness/protocol/compact';
import { startedCompact } from './compact-windows.ts';
import type { CoreSessionList } from './sessions/session-list.ts';
import { openSideStore, type SideStore } from './side-store.ts';
import { openSessionStates, type CoreSessionStates } from './states/session-states.ts';
import { readFile } from './transcript/lines.ts';
import { readSession } from './transcript/reader.ts';
import type { TranscriptWatcher } from './transcript/watcher.ts';
import { createTurnRecords } from './turn-records.ts';
import { continueText, openLimitWaits } from './usage/limit-waits.ts';
import { limitHitOf } from './usage/limits.ts';
import type { LimitHit } from './usage/usage-record.ts';
import { noSeen } from '../../test/helpers/no-seen.ts';
import { endChildren } from '../../test/helpers/end-children.ts';
import { sessionHooks } from '../../test/helpers/session-fakes.ts';

const repo = path.join(import.meta.dirname, '..', '..');
const fakeEngine = path.join(repo, 'tools', 'fake-engine.ts');
const helloRun = path.join(repo, 'test', 'fixtures', 'runs', 'hello.jsonl');

type RunRecord = { t?: number; dir: string; line: Record<string, unknown> };

let tmp: string;
let claudeDir: string;
let cwd: string;
let dataDir: string;
let store: SideStore;
let sentPrompts: SentPrompts;
let grants: Grants;
let spawned: SpawnOptions[];
let cuts: Array<(() => boolean) | undefined>;
let written: string[];
let started: string[];
let startedAtSpawn: string[][];
let session: Session | undefined;
let children: ChildProcess[];

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-session-'));
  claudeDir = path.join(tmp, 'claude');
  cwd = path.join(tmp, 'project');
  dataDir = path.join(tmp, 'data');
  fs.mkdirSync(claudeDir);
  fs.mkdirSync(cwd);
  store = openSideStore(dataDir, migrations);
  sentPrompts = createSentPrompts(store.db);
  grants = createGrants(store.db);
  spawned = [];
  cuts = [];
  written = [];
  started = [];
  startedAtSpawn = [];
  children = [];
});

afterEach(async () => {
  await session?.close();
  session = undefined;
  await endChildren(children);
  store.close();
  await fs.promises.rm(tmp, { recursive: true, force: true });
});

function writeRun(edit: (record: RunRecord) => RunRecord = (record) => record): void {
  const records = fs
    .readFileSync(helloRun, 'utf8')
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => edit(JSON.parse(line) as RunRecord));
  fs.writeFileSync(path.join(claudeDir, 'fake-engine-run.jsonl'), records.map((r) => JSON.stringify(r)).join('\n') + '\n');
}

const rateLimits: unknown[] = [];

function start(states?: CoreSessionStates, launch?: SessionLaunch, resume?: { sessionId: string; allowedTools: string[] }, extra: Partial<SessionOptions> = {}): Session {
  session = createSession({
    ...sessionHooks(),
    ...extra,
    enginePath: fakeEngine,
    cwd,
    launch,
    resume: resume?.sessionId,
    allowedTools: resume?.allowedTools,
    sentPrompts,
    grants,
    ...(states === undefined ? {} : { states: states.harness }),
    onStart: (sessionId) => started.push(sessionId),
    onRateLimit: (info) => rateLimits.push(info),
    spawn: (options, _sessionId, _attach, cut) => {
      spawned.push(options);
      cuts.push(cut);
      startedAtSpawn.push([...started]);
      const child = spawn(options.command, options.args, {
        cwd: options.cwd,
        env: { Path: process.env.Path ?? process.env.PATH, SystemRoot: process.env.SystemRoot, ...options.env, CLAUDE_CONFIG_DIR: claudeDir },
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
      });
      children.push(child);
      const write = child.stdin.write.bind(child.stdin) as (chunk: unknown, ...rest: unknown[]) => boolean;
      child.stdin.write = ((chunk: unknown, ...rest: unknown[]) => {
        written.push(String(chunk));
        return write(chunk, ...rest);
      }) as typeof child.stdin.write;
      return child;
    },
  });
  return session;
}

test('a message of an agent that Claude Code holds or refuses is one that the Session did not read, and no other message is', () => {
  expect(untoldOf({ type: 'command_lifecycle', state: 'refused', command_uuid: 'm1' })).toBe('m1');
  expect(untoldOf({ type: 'system', subtype: 'peer_message_hold', state: 'held', message_uuid: 'm2' })).toBe('m2');
  expect(untoldOf({ type: 'system', subtype: 'peer_message_hold', state: 'released', message_uuid: 'm2' })).toBeNull();
  expect(untoldOf({ type: 'command_lifecycle', state: 'queued', command_uuid: 'm1' })).toBeNull();
});

function until(current: Session, state: string): Promise<void> {
  return new Promise((resolve) => {
    if (current.view().state === state) resolve();
    current.subscribe(() => {
      if (current.view().state === state) resolve();
    });
  });
}

const sessionIdOf = (options: SpawnOptions | undefined): string =>
  options?.args.find((arg) => arg.startsWith('--session-id='))?.slice('--session-id='.length) ?? '';

const transcriptOf = (id: string): string => path.join(claudeDir, 'projects', cwd.replace(/[^a-zA-Z0-9]/g, '-'), `${id}.jsonl`);

const noWatcher: TranscriptWatcher = { ready: Promise.resolve(), subscribe: () => () => {}, close: async () => {} };
const noSessions: SessionList & Pick<CoreSessionList, 'olderFiles'> = { list: () => [], get: () => undefined, links: (sessionId) => ({ link: null, forks: [], children: [], chain: [sessionId], newest: sessionId }), olderFiles: () => [], subscribe: () => () => {} };
const noRegistry: SessionRegistry = { processes: () => [], subscribe: () => () => {} };

describe('engine driver on the fake Engine', () => {
  test('a resume starts the Engine with resume and the stored launch options and grants, and the Engine writes to the same transcript', async () => {
    writeRun();
    const id = '5e55a0f1-0000-4000-8000-0000000000d1';
    const current = start(undefined, { permissionMode: 'acceptEdits', model: 'sonnet' }, { sessionId: id, allowedTools: ['Bash(git push:*)'] });
    expect(current.id).toBe(id);
    current.send([{ kind: 'text', text: 'Hello' }]);
    await until(current, 'idle');
    const args = spawned[0]?.args ?? [];
    expect(args).toContain(`--resume=${id}`);
    expect(args.some((arg) => arg.startsWith('--session-id='))).toBe(false);
    expect(args).toEqual(expect.arrayContaining(['--permission-mode=acceptEdits', '--model=sonnet']));
    expect(args.join(' ')).toContain('Bash(git push:*)');
    expect(fs.existsSync(transcriptOf(id))).toBe(true);
  });

  test('a resume that the Engine refuses at its start stops the Session with the error, and leaves no unhandled rejection', async () => {
    writeRun();
    fs.writeFileSync(path.join(claudeDir, 'fake-resume-fails'), '');
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown): void => void unhandled.push(reason);
    process.on('unhandledRejection', onUnhandled);
    try {
      const cut: string[] = [];
      const turnRecords = createTurnRecords(store.db);
      const current = start(undefined, undefined, { sessionId: '5e55a0f1-0000-4000-8000-0000000000d9', allowedTools: [] }, { records: turnRecords, onCut: (sessionId) => cut.push(sessionId) });
      const seen: SessionEvent[] = [];
      current.subscribe((event) => void seen.push(event));
      current.send([{ kind: 'text', text: 'Hello' }]);
      await until(current, 'stopped');
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect(seen.find((event) => event.type === 'stopped')).toMatchObject({ reason: expect.stringContaining('Claude Code stopped:') });
      expect(seen.some((event) => event.type === 'ready')).toBe(false);
      expect(current.live()).toBeNull();
      expect(unhandled).toEqual([]);
      expect(cut).toEqual([]);
      expect(turnRecords.open()).toEqual([]);
      expect(current.takeUntaken()).toEqual([{ kind: 'text', text: 'Hello' }]);
      expect(current.takeUntaken()).toEqual([]);
    } finally {
      process.off('unhandledRejection', onUnhandled);
    }
  });

  test('a Session whose folder is gone says so, starts no Engine, and gives the Prompt back', async () => {
    writeRun();
    fs.rmSync(cwd, { recursive: true });
    const current = start(undefined, undefined, { sessionId: '5e55a0f1-0000-4000-8000-0000000000da', allowedTools: [] }, { goneHint: () => ' A made-up hint.' });

    expect(current.send([{ kind: 'text', text: 'Hello' }])).toBe(true);
    expect(current.view().state).toBe('running');
    await until(current, 'stopped');

    expect(current.view().stopReason).toBe(`The folder of this Session is gone, so Claude cannot start in it: ${cwd}. A made-up hint.`);
    expect(spawned).toEqual([]);
    expect(current.takeUntaken()).toEqual([{ kind: 'text', text: 'Hello' }]);
  });

  test('a resume of a Session with no transcript starts the Engine as a new Session with the same ID, so a Prompt that never reached the model can go again', async () => {
    writeRun();
    fs.writeFileSync(path.join(claudeDir, 'fake-resume-fails'), '');
    const id = '5e55a0f1-0000-4000-8000-0000000000da';
    const current = start(undefined, undefined, { sessionId: id, allowedTools: [] }, { hasTranscript: () => false });
    current.send([{ kind: 'text', text: 'Hello' }]);
    await until(current, 'idle');
    expect(sessionIdOf(spawned[0])).toBe(id);
    expect(spawned[0]?.args.some((arg) => arg.startsWith('--resume'))).toBe(false);
    expect(fs.existsSync(transcriptOf(id))).toBe(true);
  });

  test('hasTranscript finds a transcript of the Session in any Project folder of the Claude folder', () => {
    const id = '5e55a0f1-0000-4000-8000-0000000000db';
    expect(hasTranscript(claudeDir, id)).toBe(false);
    fs.mkdirSync(path.join(claudeDir, 'projects', 'C--work-demo'), { recursive: true });
    expect(hasTranscript(claudeDir, id)).toBe(false);
    fs.writeFileSync(path.join(claudeDir, 'projects', 'C--work-demo', `${id}.jsonl`), '');
    expect(hasTranscript(claudeDir, id)).toBe(true);
  });

  test('busy is true while a turn runs and false after it', async () => {
    writeRun();
    const current = start();
    expect(current.busy()).toBe(false);
    current.send([{ kind: 'text', text: 'Hello' }]);
    expect(current.busy()).toBe(true);
    await until(current, 'idle');
    expect(current.busy()).toBe(false);
  });

  test('a close during a turn cuts the Engine, and a close of an idle Session is an idle stop', async () => {
    writeRun();
    const busy = start();
    busy.send([{ kind: 'text', text: 'Hello' }]);
    await expect.poll(() => cuts.length).toBe(1);
    await busy.close(true);
    const idle = start();
    idle.send([{ kind: 'text', text: 'Hello' }]);
    await until(idle, 'idle');
    await idle.close(true);

    expect(cuts.map((cut) => cut?.())).toEqual([true, false]);
  });

  test('the first send passes the launch options of the New Session page: the model, the effort, the permission mode, the extra folders, and the title', async () => {
    writeRun();
    const extra = path.join(tmp, 'shared');
    fs.mkdirSync(extra);
    const current = start(undefined, { model: 'sonnet', effort: 'high', permissionMode: 'acceptEdits', additionalDirectories: [extra], title: 'Fix the motor' });
    current.send([{ kind: 'text', text: 'Hello' }]);
    await until(current, 'idle');
    const args = spawned[0]?.args ?? [];
    const valueOf = (flag: string): string | undefined => args.find((arg) => arg.startsWith(`${flag}=`))?.slice(flag.length + 1) ?? (args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined);
    expect(spawned[0]?.cwd).toBe(cwd);
    expect([valueOf('--model'), valueOf('--effort'), valueOf('--permission-mode'), valueOf('--add-dir')]).toEqual(['sonnet', 'high', 'acceptEdits', extra]);
    expect(written.join('')).toContain('"title":"Fix the motor"');
  });

  test('the view has the mode that the Engine reports; when the Engine left the mode of the Session, the next Prompt asks for that mode again', async () => {
    writeRun((record) => (record.line.type === 'system' && record.line.subtype === 'init' ? { ...record, line: { ...record.line, permissionMode: 'default' } } : record));
    const current = start(undefined, { model: null, effort: null, permissionMode: 'auto', additionalDirectories: [], title: null });
    current.send([{ kind: 'text', text: 'Hello' }]);
    await until(current, 'idle');
    expect(current.view().mode).toBe('default');
    expect(written.join('')).not.toContain('"set_permission_mode"');
    current.send([{ kind: 'text', text: 'Go on' }]);
    await expect.poll(() => written.join('')).toMatch(/"subtype":"set_permission_mode","mode":"auto"/);
    current.change({ permissionMode: 'acceptEdits' });
    expect(current.view().mode).toBe('acceptEdits');
  });

  test('a resume does not pass the title of the New Session page again, so a later rename stays', async () => {
    writeRun();
    const current = start(undefined, { model: null, effort: null, permissionMode: 'acceptEdits', additionalDirectories: [], title: 'Fix the motor' }, { sessionId: '5e55a0f1-0000-4000-8000-0000000000ba', allowedTools: [] });
    current.send([{ kind: 'text', text: 'Hello' }]);
    await until(current, 'idle');
    expect(written.join('')).not.toContain('Fix the motor');
  });

  test('a resume at a rewind point gives the Engine resumeSessionAt, and Restore code sends rewindFiles for the Prompt', async () => {
    writeRun();
    const current = start(undefined, undefined, { sessionId: '5e55a0f1-0000-4000-8000-0000000000bb', allowedTools: [] }, { resumeAt: 'kept-line' });
    expect(await current.rewindFiles('prompt-2')).toEqual({ canRewind: true, filesChanged: ['C:\\work\\demo\\a.ts'] });
    const args = spawned[0]?.args ?? [];
    expect(args.some((arg) => arg === 'kept-line' || arg.endsWith('=kept-line'))).toBe(true);
    expect(args.join(' ')).toMatch(/--resume-session-at/);
    const rewinds = fs.readFileSync(path.join(claudeDir, 'fake-rewinds.jsonl'), 'utf8').trim().split('\n').map((line) => JSON.parse(line) as Record<string, unknown>);
    expect(rewinds).toEqual([{ subtype: 'rewind_files', user_message_id: 'prompt-2', dry_run: true }, { subtype: 'rewind_files', user_message_id: 'prompt-2' }]);
  });

  test('gives each rate_limit_event of the Engine to onRateLimit', async () => {
    writeRun();
    rateLimits.length = 0;
    const current = start();

    current.send([{ kind: 'text', text: 'Hello' }]);
    await until(current, 'idle');

    expect(rateLimits).toEqual([expect.objectContaining({ unifiedWindows: expect.objectContaining({ five_hour: expect.objectContaining({ utilization: 0.12 }) }) })]);
  });

  test('a rejected rate_limit_event is a Limit hit: the Session waits for the reset with no error, and at the reset it continues one time', async () => {
    writeRun((record) =>
      record.dir === 'out' && record.line.type === 'rate_limit_event'
        ? { ...record, line: { ...record.line, rate_limit_info: { ...(record.line.rate_limit_info as object), status: 'rejected', rateLimitType: 'five_hour', resetsAt: 1793505600 } } }
        : record,
    );
    rateLimits.length = 0;
    const states = statesFor();
    const current = start(states);
    current.send([{ kind: 'text', text: 'Hello' }]);
    await until(current, 'idle');
    const hit = limitHitOf(rateLimits[0], current.id, Date.now());
    expect(hit).toMatchObject({ sessionId: current.id, limit: 'five_hour', resetsAt: 1793505600000 });

    const listeners = new Set<(hit: LimitHit) => void>();
    const scheduled: Array<() => void> = [];
    openLimitWaits({
      hits: { onRejected: (listener) => (listeners.add(listener), () => listeners.delete(listener)), limitHits: () => [], repliedAfter: () => false, modelBefore: () => null },
      readings: { latest: () => [] },
      sessions: { get: (sessionId) => (sessionId === current.id ? current : undefined), hold: () => {} },
      states,
      schedule: (run) => (scheduled.push(run), () => {}),
    });
    for (const listener of listeners) if (hit !== null) listener(hit);
    expect(states.state(current.id)).toMatchObject({ needs: null, limitWait: 1793505600000, limitName: '5-hour limit' });

    scheduled[0]?.();
    scheduled[0]?.();

    const prompts = (): unknown[] =>
      fs
        .readFileSync(path.join(claudeDir, 'fake-engine-input.jsonl'), 'utf8')
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line) as { type?: string; message?: { content?: unknown } })
        .filter((line) => line.type === 'user')
        .map((line) => line.message?.content);
    await vi.waitFor(() => expect(prompts()).toHaveLength(2));
    expect(JSON.stringify(prompts()[1])).toContain(continueText);
    expect(states.state(current.id).limitWait).toBeUndefined();
  });

  test('a keep-going Prompt from the Harness reaches the Engine, stays out of the sent Prompts, and reads as a message of the Harness, not as a Prompt of the user', async () => {
    writeRun();
    const current = start();
    current.send([{ kind: 'text', text: 'Keep going.' }], 'harness');
    await until(current, 'idle');
    expect(fs.readFileSync(path.join(claudeDir, 'fake-engine-input.jsonl'), 'utf8')).toContain('Keep going.');
    expect(sentPrompts.of(current.id).size).toBe(0);
    const line = readFile(transcriptOf(current.id), { sentPrompts: new Set(sentPrompts.all()) }).lines.find((item) => item.type === 'user');
    expect(line).toMatchObject({ kind: 'user', entrypoint: 'sdk-ts' });
  });

  test('a Prompt with directive lines reaches the Engine with the note of the Harness, and the sent Prompts and the transcript reader hold the Prompt as the user wrote it', async () => {
    writeRun();
    const typed = 'Fix the build\n/max-agents 3';
    const current = start(undefined, undefined, undefined, { promptNote: (_sessionId, text) => (text.includes('/max-agents') ? '<harness-directives>\nSubagents at one time: at most 3.\n</harness-directives>' : null) });
    current.send([{ kind: 'text', text: typed }]);
    await until(current, 'idle');
    expect(fs.readFileSync(path.join(claudeDir, 'fake-engine-input.jsonl'), 'utf8')).toContain('Subagents at one time: at most 3.');
    expect(sentPrompts.last(current.id)?.parts).toEqual([{ kind: 'text', text: typed }]);
    const line = readFile(transcriptOf(current.id), { sentPrompts: new Set(sentPrompts.all()) }).lines.find((item) => item.kind === 'prompt');
    expect(line?.content).toBe(typed);
    expect(fs.readFileSync(transcriptOf(current.id), 'utf8')).toContain('Subagents at one time: at most 3.');
  });

  test('sends a Prompt to a new Session and streams the reply', async () => {
    writeRun();
    const current = start();
    const seen: SessionEvent[] = [];
    current.subscribe((message) => seen.push(message));

    current.send([{ kind: 'text', text: 'Hello' }]);
    await until(current, 'idle');

    expect(current.view()).toEqual({
      state: 'idle',
      stopReason: null,
      turns: [{ prompt: 'Hello', reply: 'mpor', done: true }],
      waits: [],
    });
    expect(seen.filter((message) => message.type === 'reply-delta')).toHaveLength(1);
  });

  test('after a dialog run, the Engine reloads plugins and skills, reconnects an MCP server, or reads the account again, and each account read goes to onAccount', async () => {
    writeRun();
    const accounts: unknown[] = [];
    const current = start(undefined, undefined, undefined, { onAccount: (account) => accounts.push(account) });
    current.send([{ kind: 'text', text: 'Hello' }]);
    await until(current, 'idle');

    await current.afterDialog({ kind: 'reload' });
    await current.afterDialog({ kind: 'mcp', server: 'docs' });
    await current.afterDialog({ kind: 'login' });

    const subtypes = fs
      .readFileSync(path.join(claudeDir, 'fake-engine-input.jsonl'), 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line) as { request?: { subtype?: string; serverName?: string } })
      .flatMap((line) => (line.request?.subtype === undefined ? [] : [line.request.subtype === 'mcp_reconnect' ? `${line.request.subtype}:${line.request.serverName}` : line.request.subtype]));
    expect(subtypes).toEqual(expect.arrayContaining(['reload_plugins', 'reload_skills', 'mcp_reconnect:docs']));
    expect(accounts).toHaveLength(2);
  });

  test('a reattach after an engine server died before the Prompt reached the Engine sends the lost Prompt again, and the Turn ends with its reply', async () => {
    writeRun();
    const asked: string[] = [];
    const current = start(undefined, undefined, undefined, {
      attach: 'lost-session',
      lostPrompt: () => {
        asked.push('asked');
        return { parts: [{ kind: 'text', text: 'Hello' }] };
      },
    });

    await until(current, 'idle');

    expect(asked).toEqual(['asked']);
    expect(current.view().turns.at(-1)).toMatchObject({ prompt: 'Hello', reply: 'mpor', done: true });
  });

  test('a reattach whose Prompt reached the Engine sends nothing again', async () => {
    writeRun();
    const current = start(undefined, undefined, undefined, { attach: 'kept-session', lostPrompt: () => null });
    await new Promise((resolve) => setTimeout(resolve, 1500));

    const users = fs.existsSync(path.join(claudeDir, 'fake-engine-input.jsonl'))
      ? fs.readFileSync(path.join(claudeDir, 'fake-engine-input.jsonl'), 'utf8').split('\n').filter((line) => line.includes('"type":"user"'))
      : [];
    expect(users).toEqual([]);
    expect(current.view().state).toBe('running');
  });

  test('the full context detail comes from getContextUsage with full detail, as plain rows', async () => {
    writeRun();
    fs.writeFileSync(
      path.join(claudeDir, 'fake-context-usage.json'),
      JSON.stringify({
        categories: [
          { id: 'messages', name: 'Messages', tokens: 30000, color: 'x', kind: 'used' },
          { id: 'mcp_tools_deferred', name: 'MCP tools (deferred)', tokens: 9000, color: 'x', isDeferred: true, kind: 'deferred' },
          { id: 'free_space', name: 'Free space', tokens: 800000, color: 'x', kind: 'free' },
        ],
        totalTokens: 93000,
        maxTokens: 967000,
        rawMaxTokens: 1000000,
        percentage: 9.3,
        gridRows: [],
        model: 'claude-opus-made-up',
        memoryFiles: [{ path: 'C:\\work\\demo\\CLAUDE.md', type: 'Project', tokens: 1200 }],
        mcpTools: [{ name: 'search', serverName: 'docs', tokens: 400 }],
        agents: [{ agentType: 'reviewer', source: 'user', tokens: 300 }],
        skills: { totalSkills: 1, includedSkills: 1, tokens: 200, skillFrontmatter: [{ name: 'tdd', source: 'plugin', tokens: 200 }] },
        isAutoCompactEnabled: true,
        autoCompactThreshold: 900000,
      }),
    );
    const current = start();
    current.send([{ kind: 'text', text: 'Hello' }]);
    await until(current, 'idle');

    const detail = await current.contextDetail();

    expect(detail).toEqual({
      categories: [
        { id: 'messages', name: 'Messages', tokens: 30000, kind: 'used' },
        { id: 'mcp_tools_deferred', name: 'MCP tools (deferred)', tokens: 9000, kind: 'deferred' },
        { id: 'free_space', name: 'Free space', tokens: 800000, kind: 'free' },
      ],
      totalTokens: 93000,
      maxTokens: 967000,
      rawMaxTokens: 1000000,
      memoryFiles: [{ path: 'C:\\work\\demo\\CLAUDE.md', tokens: 1200 }],
      mcpTools: [{ name: 'search', serverName: 'docs', tokens: 400 }],
      skills: [{ name: 'tdd', tokens: 200 }],
      agents: [{ name: 'reviewer', tokens: 300 }],
    });
  });

  test('a context reply with a missing or wrong-type array gives an empty list, and a reply with no token counts gives no detail', async () => {
    writeRun();
    const reply = { totalTokens: 1000, maxTokens: 190000, rawMaxTokens: 200000, categories: 'none', memoryFiles: null, skills: { skillFrontmatter: 'x' }, agents: [{ agentType: 'reviewer', tokens: 30 }, 'bad'] };
    fs.writeFileSync(path.join(claudeDir, 'fake-context-usage.json'), JSON.stringify(reply));
    const current = start();
    current.send([{ kind: 'text', text: 'Hello' }]);
    await until(current, 'idle');

    expect(await current.contextDetail()).toEqual({ categories: [], totalTokens: 1000, maxTokens: 190000, rawMaxTokens: 200000, memoryFiles: [], mcpTools: [], skills: [], agents: [{ name: 'reviewer', tokens: 30 }] });
    fs.writeFileSync(path.join(claudeDir, 'fake-context-usage.json'), JSON.stringify({ categories: [] }));
    expect(await current.contextDetail()).toBeNull();
  });

  test('with no recorded context reply, the fake Engine gives the full shape of a real one', async () => {
    writeRun();
    const current = start();
    current.send([{ kind: 'text', text: 'Hello' }]);
    await until(current, 'idle');

    const detail = await current.contextDetail();
    expect(detail?.categories.map((category) => category.kind)).toEqual(['used', 'free']);
    expect(detail).toMatchObject({ memoryFiles: [], mcpTools: [], skills: [], agents: [] });
  });

  test('an Engine that ends while the Harness reads its MCP servers and its context gives no data, not an error', async () => {
    writeRun();
    const current = start();
    current.send([{ kind: 'text', text: 'Hello' }]);
    await until(current, 'idle');

    const reads = Promise.all([current.mcp(), current.contextDetail()]);
    (children[0] as ChildProcess).kill();
    expect(await reads).toEqual([null, null]);
  });

  test('the MCP servers come from mcpServerStatus with each state; Reconnect and Turn off reach the Engine; a server turned off goes off again in a new Engine', async () => {
    writeRun();
    fs.writeFileSync(
      path.join(claudeDir, 'fake-mcp-status.json'),
      JSON.stringify({
        mcpServers: [
          { name: 'docs', status: 'connected', tools: [{ name: 'search' }, { name: 'read' }] },
          { name: 'tickets', status: 'needs-auth' },
          { name: 'broken', status: 'failed', error: 'The made-up server ended.' },
          { name: 'slow', status: 'pending' },
          { name: 'quiet', status: 'disabled' },
        ],
      }),
    );
    const current = start();
    current.send([{ kind: 'text', text: 'Hello' }]);
    await until(current, 'idle');

    expect(await current.mcp()).toEqual([
      { name: 'docs', status: 'connected', tools: 2, error: null },
      { name: 'tickets', status: 'needs-auth', tools: 0, error: null },
      { name: 'broken', status: 'failed', tools: 0, error: 'The made-up server ended.' },
      { name: 'slow', status: 'pending', tools: 0, error: null },
      { name: 'quiet', status: 'disabled', tools: 0, error: null },
    ]);
    await current.mcpReconnect('broken');
    await current.mcpToggle('docs', false);
    await current.close();

    const requests = (): string[] =>
      fs
        .readFileSync(path.join(claudeDir, 'fake-engine-input.jsonl'), 'utf8')
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line) as { request?: { subtype?: string; serverName?: string; enabled?: boolean } })
        .flatMap((line) => (line.request?.subtype?.startsWith('mcp_') === true && line.request.subtype !== 'mcp_status' ? [`${line.request.subtype}:${line.request.serverName}:${String(line.request.enabled)}`] : []));
    expect(requests()).toEqual(['mcp_reconnect:broken:undefined', 'mcp_toggle:docs:false']);

    const next = start(undefined, undefined, { sessionId: current.id, allowedTools: [] }, { mcpOff: () => ['docs'] });
    next.send([{ kind: 'text', text: 'Again' }]);
    await until(next, 'idle');
    expect(requests()).toEqual(['mcp_reconnect:broken:undefined', 'mcp_toggle:docs:false', 'mcp_toggle:docs:false']);
  });

  test('starts the Engine with the options of Engine start for a new Session', async () => {
    writeRun();
    const current = start();

    current.send([{ kind: 'text', text: 'Hello' }]);
    await until(current, 'idle');

    const options = spawned[0];
    expect(options?.cwd).toBe(cwd);
    expect(options?.args).toEqual(
      expect.arrayContaining([fakeEngine, '--setting-sources=user,project,local', '--include-partial-messages']),
    );
    expect(sessionIdOf(options)).toMatch(/^[0-9a-f-]{36}$/);
    expect(options?.env).toMatchObject({
      CLAUDE_CODE_EMIT_SESSION_STATE_EVENTS: '1',
      CLAUDE_CODE_ENTRYPOINT: 'sdk-ts',
      CLAUDE_CODE_ENABLE_SDK_FILE_CHECKPOINTING: 'true',
    });
    expect(Object.keys(options?.env ?? {}).map((name) => name.toUpperCase())).not.toContain('PATH');
  });

  test('gives the Engine the subagent limit only when the setting has a value', async () => {
    writeRun();
    const plain = start();
    plain.send([{ kind: 'text', text: 'Hello' }]);
    await until(plain, 'idle');
    await plain.close();
    const limited = start(undefined, undefined, undefined, { subagentLimit: 40 });
    limited.send([{ kind: 'text', text: 'Hello' }]);
    await until(limited, 'idle');

    expect(spawned[0]?.env).not.toHaveProperty('CLAUDE_CODE_MAX_CONCURRENT_SUBAGENTS');
    expect(spawned[1]?.env).toMatchObject({ CLAUDE_CODE_MAX_CONCURRENT_SUBAGENTS: '40' });
  });

  test('appends the text to the system prompt of a new and a resumed Session, and keeps the default system prompt', async () => {
    writeRun();
    const current = start(undefined, undefined, undefined, { appendSystemPrompt: 'Name each file with its full path.' });
    current.send([{ kind: 'text', text: 'Hello' }]);
    await until(current, 'idle');
    await current.close();

    const next = start(undefined, undefined, { sessionId: current.id, allowedTools: [] }, { appendSystemPrompt: 'Name each file with its full path.' });
    next.send([{ kind: 'text', text: 'Again' }]);
    await until(next, 'idle');

    for (const options of spawned) expect(options.args.slice(-2)).toEqual(['--append-system-prompt', 'Name each file with its full path.']);
    expect(spawned[1]?.args).toEqual(expect.arrayContaining([`--resume=${current.id}`]));
    const inits = fs
      .readFileSync(path.join(claudeDir, 'fake-engine-input.jsonl'), 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line) as { request?: { subtype?: string; systemPrompt?: unknown; appendSystemPrompt?: unknown } })
      .flatMap((line) => (line.request?.subtype === 'initialize' ? [{ systemPrompt: line.request.systemPrompt, appendSystemPrompt: line.request.appendSystemPrompt }] : []));
    expect(inits).toEqual([
      { systemPrompt: [''], appendSystemPrompt: undefined },
      { systemPrompt: [''], appendSystemPrompt: undefined },
    ]);
  });

  test('tells the engine server the Session ID when the Session starts, before its Engine runs', async () => {
    writeRun();
    const current = start();
    expect(started).toEqual([]);

    current.send([{ kind: 'text', text: 'Hello' }]);
    await until(current, 'idle');

    const id = sessionIdOf(spawned[0]);
    expect(started).toEqual([id]);
    expect(startedAtSpawn).toEqual([[id]]);
  });

  test('gives each Prompt a uuid on its way to the Engine, and records it as sent', async () => {
    writeRun();
    const current = start();

    current.send([{ kind: 'text', text: 'Hello' }]);
    await until(current, 'idle');

    const received = fs
      .readFileSync(path.join(claudeDir, 'fake-engine-input.jsonl'), 'utf8')
      .split('\n')
      .filter((line) => line !== '')
      .map((line) => JSON.parse(line) as { type: string; uuid?: string })
      .filter((line) => line.type === 'user');
    expect(received).toHaveLength(1);
    expect(received[0]?.uuid).toMatch(/^[0-9a-f-]{36}$/);
    expect([...sentPrompts.of(current.id)]).toEqual([received[0]?.uuid]);
  });

  test('a ! Draft goes to onShell with the folder of the Session, and append sends the CLI form: a reply only when one message asks for it', async () => {
    writeRun();
    const shells: unknown[] = [];
    const current = start(undefined, undefined, undefined, { onShell: (...args) => void shells.push(args) });
    const inputs = (): Array<{ type: string; shouldQuery?: boolean; message?: { content: string } }> =>
      fs.existsSync(path.join(claudeDir, 'fake-engine-input.jsonl'))
        ? fs
            .readFileSync(path.join(claudeDir, 'fake-engine-input.jsonl'), 'utf8')
            .split('\n')
            .filter((line) => line !== '')
            .map((line) => JSON.parse(line) as { type: string })
            .filter((line) => line.type === 'user')
        : [];

    expect(current.send([{ kind: 'text', text: '!echo hi' }])).toBe(true);
    expect(shells).toEqual([[current.id, 'echo hi', cwd]]);
    expect(inputs()).toEqual([]);
    expect(sentPrompts.of(current.id).size).toBe(1);

    current.append([{ text: '<bash-input>ls</bash-input>', query: false }, { text: '<bash-stdout>a.txt</bash-stdout><bash-stderr></bash-stderr>', query: false }]);
    await expect.poll(() => inputs().length).toBe(2);
    expect(current.view().state).not.toBe('running');
    expect(inputs().map((line) => line.shouldQuery)).toEqual([false, false]);

    current.append([{ text: '<bash-input>echo hi</bash-input>', query: false }, { text: '<bash-stdout>hi</bash-stdout><bash-stderr></bash-stderr>', query: true }]);
    await until(current, 'running');
    await until(current, 'idle');
    expect(inputs().map((line) => [line.message?.content, line.shouldQuery])).toEqual([
      ['<bash-input>ls</bash-input>', false],
      ['<bash-stdout>a.txt</bash-stdout><bash-stderr></bash-stderr>', false],
      ['<bash-input>echo hi</bash-input>', false],
      ['<bash-stdout>hi</bash-stdout><bash-stderr></bash-stderr>', undefined],
    ]);
    expect(fs.readFileSync(transcriptOf(current.id), 'utf8')).toContain('<bash-input>ls</bash-input>');
  });

  test('a Draft whose first part is a paste chip that starts with ! is a Prompt, never a shell command', async () => {
    writeRun();
    const shells: unknown[] = [];
    const current = start(undefined, undefined, undefined, { onShell: (...args) => void shells.push(args) });

    expect(current.send([{ kind: 'paste', id: 1, text: '!!! made-up paste' }])).toBe(true);
    expect(shells).toEqual([]);
    await until(current, 'idle');
  });

  test('the lines of a ! command that ends during a Turn wait for the end of the Turn', async () => {
    writeVariant((records) => beforeReply(records, [{ dir: 'pause', line: {}, ms: 1200 } as Record_]));
    const current = start(undefined, undefined, undefined, { onShell: () => {} });
    current.send([{ kind: 'text', text: 'Hello' }]);
    await until(current, 'running');

    current.append([{ text: '<bash-input>ls</bash-input>', query: false }, { text: '<bash-stdout>a.txt</bash-stdout><bash-stderr></bash-stderr>', query: false }]);
    await until(current, 'idle');

    const input = (): string[] =>
      fs
        .readFileSync(path.join(claudeDir, 'fake-engine-input.jsonl'), 'utf8')
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line) as { type: string; message?: { content: unknown } })
        .filter((line) => line.type === 'user')
        .map((line) => String(line.message?.content));
    await expect.poll(input).toEqual(['Hello', '<bash-input>ls</bash-input>', '<bash-stdout>a.txt</bash-stdout><bash-stderr></bash-stderr>']);
  });

  test('two ! commands that end during a Turn both reach Claude: the second one waits while Claude answers the first one', async () => {
    writeVariant((records) => beforeReply(records, [{ dir: 'pause', line: {}, ms: 1200 } as Record_]));
    const left: unknown[] = [];
    const current = start(undefined, undefined, undefined, { onShell: () => {}, onLeft: (_sessionId, messages) => void left.push(...messages) });
    current.send([{ kind: 'text', text: 'Hello' }]);
    await until(current, 'running');
    const lines = (name: string) => [{ text: `<bash-input>${name}</bash-input>`, query: false }, { text: `<bash-stdout>${name}</bash-stdout>`, query: true }];
    current.append(lines('one'));
    current.append(lines('two'));
    await until(current, 'idle');
    await expect.poll(() => current.view().state).toBe('running');

    await current.close();

    expect(left).toEqual(lines('two'));
  });

  test('a queued Prompt that you take back before the Engine is ready never reaches the Engine', async () => {
    writeRun();
    const current = start();
    current.send([{ kind: 'text', text: 'Hello' }]);
    current.queue('q-1', [{ kind: 'text', text: 'one' }], 'next');

    current.cancel('q-1');
    await until(current, 'idle');

    expect(fs.readFileSync(path.join(claudeDir, 'fake-engine-input.jsonl'), 'utf8')).not.toContain('"one"');
  });

  test('a Prompt with files sends an image as an image block, an audio file as its path, and every other file as an @path mention, also a picture that is gone or that the model cannot take', async () => {
    writeRun();
    const files = path.join(claudeDir, 'files with space');
    fs.mkdirSync(files, { recursive: true });
    fs.writeFileSync(path.join(files, 'shot.png'), 'png-bytes');
    const current = start();

    current.send([
      { kind: 'text', text: 'Look at these' },
      { kind: 'file', text: '', name: 'shot.png', path: path.join(files, 'shot.png'), size: 9, mime: 'image/png' },
      { kind: 'file', text: '', name: 'spec.pdf', path: path.join(files, 'spec.pdf'), size: 3, mime: 'application/pdf' },
      { kind: 'file', text: '', name: 'memo.mp3', path: 'C:\\memos\\memo.mp3', size: 3, mime: 'audio/mpeg' },
      { kind: 'file', text: '', name: 'gone.png', path: 'C:\\work\\gone.png', size: 3, mime: 'image/png' },
      { kind: 'file', text: '', name: 'logo.svg', path: 'C:\\work\\logo.svg', size: 3, mime: 'image/svg+xml' },
    ]);
    await until(current, 'idle');

    const user = fs
      .readFileSync(path.join(claudeDir, 'fake-engine-input.jsonl'), 'utf8')
      .split('\n')
      .filter((line) => line !== '')
      .map((line) => JSON.parse(line) as { type: string; message?: { content: unknown } })
      .find((line) => line.type === 'user');
    expect(user?.message?.content).toEqual([
      { type: 'image', source: { type: 'base64', media_type: 'image/png', data: Buffer.from('png-bytes').toString('base64') } },
      { type: 'text', text: `Look at these\n\n@"${path.join(files, 'spec.pdf').replaceAll(path.sep, '/')}" C:/memos/memo.mp3 @C:/work/gone.png @C:/work/logo.svg` },
    ]);
  });

  test('the fake Engine writes the transcript lines of its run into the Claude folder', async () => {
    writeRun();
    const current = start();

    current.send([{ kind: 'text', text: 'Hello' }]);
    await until(current, 'idle');

    const id = sessionIdOf(spawned[0]);
    const lines = fs
      .readFileSync(transcriptOf(id), 'utf8')
      .split('\n')
      .filter((line) => line !== '')
      .map((line) => JSON.parse(line));
    expect(lines.filter((line) => line.type === 'user' || line.type === 'assistant').map((line) => [line.type, line.sessionId, line.cwd])).toEqual([
      ['user', id, cwd],
      ['assistant', id, cwd],
    ]);
  });

  test('the fake Engine writes the Prompt line with the uuid that the driver gave the Prompt, as the real Engine does', async () => {
    writeRun();
    const current = start();

    current.send([{ kind: 'text', text: 'Hello' }]);
    await until(current, 'idle');

    const lines = fs
      .readFileSync(transcriptOf(sessionIdOf(spawned[0])), 'utf8')
      .split('\n')
      .filter((line) => line !== '')
      .map((line) => JSON.parse(line) as { type: string; uuid?: string; parentUuid?: string | null });
    const sent = [...sentPrompts.of(current.id)][0];
    expect(lines.find((line) => line.type === 'user')?.uuid).toBe(sent);
    expect(lines.filter((line) => line.parentUuid === sent)).toHaveLength(1);
  });

  test('a sent Prompt is still a Prompt after an engine server restart, when an Extension reads its transcript through the core services', async () => {
    writeRun();
    const current = start();

    current.send([{ kind: 'text', text: 'Hello' }]);
    await until(current, 'idle');
    store.close();
    store = openSideStore(dataDir, migrations);
    const services = createCoreServices(noWatcher, noSessions, createSentPrompts(store.db), { list: () => [], subscribe: () => () => {} }, noRegistry, statesFor(), { usage: { totals: () => ({ input: 0, output: 0, cached: 0, total: 0, cost: 0, noPrice: [], workMs: 0, linesAdded: 0, linesRemoved: 0, words: { you: { words: 0, chars: 0 }, claude: { words: 0, chars: 0 } } }), sums: () => ({ buckets: [], projects: [], sessions: [], noPrice: [] }), wordSums: () => ({ buckets: [] }), stats: () => ({ heatmap: [], streaks: { current: 0, longest: 0, activeDays: 0 }, sessionsByOrigin: {}, promptsByOrigin: {}, workMs: 0, peakHour: null, linesByProject: [], models: [], favoriteModel: null, efforts: [], fastShare: 0, cacheShare: 0, averageContext: 0, tools: [], subagents: 0, webSearches: 0, webFetches: 0, compactions: { manual: 0, auto: 0 }, apiErrors: [], limitHits: 0, records: { biggestDay: null, longestSession: null, costliestSession: null }, limitHistory: [] }), heatmap: () => [], ranks: () => ({ models: [], projects: [] }), partialBefore: () => null, progress: () => ({ filling: false, done: 0, total: 0 }), onChange: () => () => {} }, limits: { latest: () => [], subscribe: () => () => {}, failedAt: () => null, subscribeRun: () => () => {} }, pageStates: { get: async () => null, set: async () => {} }, hits: { list: () => [], subscribe: () => () => {} }, context: { get: async () => null, subscribe: () => () => {} } }, noSeen);
    const model = await services.transcripts.readSession(transcriptOf(current.id));

    expect(model.lines.filter((line) => line.type === 'user').map((line) => line.kind)).toEqual(['prompt']);
  });

  test('the login guard stops the Session before the first Prompt when the account is not the plan login', async () => {
    writeRun((record) => {
      const response = (record.line.response as { response?: { account?: unknown } } | undefined)?.response;
      if (response?.account !== undefined) response.account = { apiKeySource: 'ANTHROPIC_API_KEY' };
      return record;
    });
    const current = start();

    current.send([{ kind: 'text', text: 'Hello' }]);
    await until(current, 'stopped');

    expect(current.view().stopReason).toMatch(/not your Claude plan/);
    expect(fs.existsSync(transcriptOf(sessionIdOf(spawned[0])))).toBe(false);
  });

  test('a logged-off Engine ends the live Turn at once, so no Working timer stays and the Session is not busy', async () => {
    writeRun((record) => {
      const response = (record.line.response as { response?: { account?: unknown } } | undefined)?.response;
      if (response?.account !== undefined) response.account = { tokenSource: 'none', apiKeySource: 'none' };
      return record;
    });
    const current = start();
    const lives: Array<unknown> = [];
    current.onLive(() => void lives.push(current.live()));

    current.send([{ kind: 'text', text: 'Hello' }]);
    expect(current.live()).not.toBeNull();
    await until(current, 'stopped');

    expect(current.view().stopReason).toMatch(/not signed in/);
    expect(current.live()).toBeNull();
    expect(lives.at(-1)).toBeNull();
    expect(current.busy()).toBe(false);
    expect(current.hold()).toBeNull();
  });

  test('the login guard stops the Session when system/init shows an API key source', async () => {
    writeRun((record) => {
      if (record.line.subtype === 'init') record.line.apiKeySource = 'ANTHROPIC_API_KEY';
      return record;
    });
    const current = start();

    current.send([{ kind: 'text', text: 'Hello' }]);
    await until(current, 'stopped');

    expect(current.view().stopReason).toMatch(/ANTHROPIC_API_KEY/);
    expect(current.view().turns[0]?.reply).toBe('');
  });
});

type Record_ = RunRecord;
const out = (line: Record<string, unknown>): Record_ => ({ dir: 'out', line });

function writeVariant(change: (records: Record_[]) => Record_[]): void {
  const records = fs
    .readFileSync(helloRun, 'utf8')
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => JSON.parse(line) as Record_)
    .map((record) => (record.line.subtype === 'session_state_changed' ? { ...record, line: { ...record.line, state: 'idle' } } : record));
  fs.writeFileSync(path.join(claudeDir, 'fake-engine-run.jsonl'), change(records).map((record) => JSON.stringify(record)).join('\n') + '\n');
}

const beforeReply = (records: Record_[], extra: Record_[]): Record_[] => {
  const at = records.findIndex((record) => record.dir === 'out' && record.line.type === 'stream_event');
  return [...records.slice(0, at), ...extra, ...records.slice(at)];
};
const permissionRequest = (tool: string, input: Record<string, unknown>): Record_[] => [
  out({ type: 'control_request', request_id: 'perm-1', request: { subtype: 'can_use_tool', tool_name: tool, input, tool_use_id: 'toolu_1' } }),
  { dir: 'in', line: { type: 'control_response' } },
];

function statesFor(): CoreSessionStates {
  return openSessionStates({ transcripts: noWatcher, sessions: { ready: Promise.resolve(), list: () => [] }, registry: noRegistry });
}

async function stateUntil(states: CoreSessionStates, current: Session, check: (state: ReturnType<CoreSessionStates['state']>) => boolean): Promise<void> {
  await new Promise<void>((resolve) => {
    if (check(states.state(current.id))) resolve();
    states.subscribe(() => {
      if (check(states.state(current.id))) resolve();
    });
  });
}

describe('Live events of a Harness Session on the fake Engine', () => {
  function eventsOf(states: CoreSessionStates): LiveEvent[] {
    const events: LiveEvent[] = [];
    states.subscribeEvents((event) => events.push(event));
    return events;
  }
  const brief = (events: LiveEvent[]): unknown[] => events.map(({ sessionId: _sessionId, at: _at, ...rest }) => { const { key: _key, target: _target, ...shown } = rest as typeof rest & { key?: string; target?: string }; return shown; });
  async function firstWait(current: Session): Promise<string> {
    await new Promise<void>((resolve) => {
      if (current.view().waits.length > 0) resolve();
      current.subscribe(() => {
        if (current.view().waits.length > 0) resolve();
      });
    });
    return current.view().waits[0]?.id ?? '';
  }

  test.each([
    ['Bash', { command: 'git push' }, 'once', 'permission', 'Bash: git push', 'Allowed'],
    ['Bash', { command: 'git push' }, 'deny', 'permission', 'Bash: git push', 'Denied'],
    ['AskUserQuestion', { questions: [{ question: 'Which file?\nPick one.', header: 'File', options: [] }] }, { answers: { 'Which file?': 'a.ts' } }, 'question', 'Which file?', 'Answered'],
    ['ExitPlanMode', { plan: '\nFix the parser.\nThen the lexer.' }, { approve: 'ask' }, 'plan', 'Fix the parser.', 'Approved'],
  ] as const)('a Prompt, a %s wait that you answer, and the turn end give the Prompt, the wait with its row text, its outcome, and the first line of the reply', async (tool, input, answer, kind, text, outcome) => {
    writeVariant((records) => beforeReply(records, permissionRequest(tool, input)));
    const states = statesFor();
    const events = eventsOf(states);
    const current = start(states);

    current.send([{ kind: 'text', text: 'Push it.' }]);
    current.answer(await firstWait(current), answer);
    await until(current, 'idle');

    expect(brief(events)).toEqual([
      { type: 'prompt', text: 'Push it.' },
      { type: 'wait', kind, text },
      { type: 'wait-end', outcome },
      ...(answer === 'deny' ? [] : [{ type: 'finished', text: 'mpor', tasks: 0, start: 'unknown' }]),
    ]);
    expect(events.every((event) => event.sessionId === current.id && typeof event.at === 'number')).toBe(true);
    expect(events.find((event) => event.type === 'wait')).toMatchObject({ target: 'toolu_1' });
  });

  test('an error result gives an Error with the error, and a Limit stop gives none', async () => {
    const errorResult = (records: Record_[]): Record_[] => records.map((record) => (record.line.type === 'result' ? { ...record, line: { ...record.line, subtype: 'error_during_execution', is_error: true, errors: ['The turn failed.\nDetails.'] } } : record));
    writeVariant(errorResult);
    let states = statesFor();
    let events = eventsOf(states);
    let current = start(states);
    current.send([{ kind: 'text', text: 'Hello' }]);
    await until(current, 'idle');
    expect(brief(events).at(-1)).toEqual({ type: 'error', text: 'The turn failed.' });
    await current.close();

    writeVariant((records) => errorResult(records).map((record) => (record.line.type === 'rate_limit_event' ? { ...record, line: { ...record.line, rate_limit_info: { status: 'rejected', rateLimitType: 'five_hour' } } } : record)));
    states = statesFor();
    events = eventsOf(states);
    current = start(states);
    current.send([{ kind: 'text', text: 'Hello' }]);
    await until(current, 'idle');
    expect(brief(events)).toEqual([{ type: 'prompt', text: 'Hello' }]);
  });

  test('the text of an Error is the first line that says something, never a diagnostic line of the Engine', () => {
    expect(resultText({ result: '\nOverloaded\nTry again.' })).toBe('Overloaded');
    expect(resultText({ result: "API Error: Claude's response exceeded the 32000 output token maximum. To configure this behavior, set the CLAUDE_CODE_MAX_OUTPUT_TOKENS environment variable." })).toBe('The answer is cut, because it reached its maximum length. Ask Claude to go on.');
    expect(resultText({ errors: ['[ede_diagnostic] result_type=user', 'The model is gone.'] })).toBe('The model is gone.');
    expect(resultText({ errors: ['[ede_diagnostic] result_type=user'] })).toBe('Claude Code stopped the Turn and gave no reason.');
    expect(resultText({ errors: [] })).toBe('');
  });

  test('a stop by the login guard gives an Error with its reason', async () => {
    writeRun((record) => {
      if (record.line.subtype === 'init') record.line.apiKeySource = 'ANTHROPIC_API_KEY';
      return record;
    });
    const states = statesFor();
    const events = eventsOf(states);
    const current = start(states);
    current.send([{ kind: 'text', text: 'Hello' }]);
    await until(current, 'stopped');
    expect(brief(events).at(-1)).toMatchObject({ type: 'error', text: expect.stringMatching(/ANTHROPIC_API_KEY/) });
  });

  test('a turn that you stop with Esc gives no event and no error', async () => {
    writeVariant((records) => beforeReply(records, [{ dir: 'hold', line: {} }]));
    const states = statesFor();
    const events = eventsOf(states);
    const current = start(states);
    current.send([{ kind: 'text', text: 'Hello' }]);
    await expect.poll(() => fs.existsSync(path.join(claudeDir, 'fake-engine-input.jsonl')) && fs.readFileSync(path.join(claudeDir, 'fake-engine-input.jsonl'), 'utf8').includes('"type":"user"'), { timeout: 10000 }).toBe(true);
    current.interrupt();
    await until(current, 'idle');
    expect(brief(events)).toEqual([{ type: 'prompt', text: 'Hello' }]);
    expect(states.state(current.id).needs).toBeNull();
  });
});

describe('Session states of a Harness Session on the fake Engine', () => {
  test.each([
    ['Bash', { command: 'npm test' }, 'permission', 'Bash: npm test'],
    ['AskUserQuestion', { questions: [{ question: 'Which file?', header: 'File', options: [] }] }, 'question', 'Which file?'],
    ['ExitPlanMode', { plan: '# Fix the **parser**.\nThen the lexer.' }, 'plan', 'Fix the parser.'],
  ])('a canUseTool request for %s is Needs you, %s, with the tool and its target, and it is not Busy', async (tool, input, kind, detail) => {
    writeVariant((records) => beforeReply(records, permissionRequest(tool, input)));
    const states = statesFor();
    const current = start(states);

    current.send([{ kind: 'text', text: 'Hello' }]);
    await stateUntil(states, current, (state) => state.state === 'needs-you');

    expect(states.state(current.id)).toEqual({ state: 'needs-you', needs: { kind, detail }, tasks: false, busy: false, turnEnd: null });
  });

  test.each([
    ['after', (records: Record_[]) => records],
    ['before', (records: Record_[]) => [...records.slice(0, -2), records.at(-1) as Record_, records.at(-2) as Record_]],
  ])('the result ends the turn, with the state idle message %s it, and the state never waits for idle', async (_order, change) => {
    writeVariant(change);
    const states = statesFor();
    const events: string[] = [];
    states.subscribe((event) => events.push(event.type));
    const current = start(states);

    current.send([{ kind: 'text', text: 'Hello' }]);
    await stateUntil(states, current, (state) => state.state === 'running');
    await until(current, 'idle');

    expect(states.state(current.id)).toMatchObject({ state: 'idle', needs: null, busy: false, tasks: false, turnEnd: expect.any(Number) });
    expect(events.filter((type) => type === 'turn-finished')).toHaveLength(1);
  });

  test('an error result is Needs you, error, also when the API takes no more requests for a moment, and a Limit stop is not an error', async () => {
    const errorResult = (records: Record_[]): Record_[] => records.map((record) => (record.line.type === 'result' ? { ...record, line: { ...record.line, subtype: 'error_during_execution', is_error: true, errors: ['The turn failed.'] } } : record));
    writeVariant(errorResult);
    let states = statesFor();
    let current = start(states);
    current.send([{ kind: 'text', text: 'Hello' }]);
    await stateUntil(states, current, (state) => state.state === 'needs-you');
    expect(states.state(current.id).needs).toEqual({ kind: 'error', detail: null });
    await current.close();

    writeVariant((records) => errorResult(records).map((record) => (record.line.type === 'rate_limit_event' ? { ...record, line: { ...record.line, rate_limit_info: { status: 'rejected', isUsingOverage: false } } } : record)));
    states = statesFor();
    current = start(states);
    current.send([{ kind: 'text', text: 'Hello' }]);
    await stateUntil(states, current, (state) => state.turnEnd !== null || state.needs !== null);
    expect(states.state(current.id).needs).toEqual({ kind: 'error', detail: null });
    await current.close();

    writeVariant((records) => errorResult(records).map((record) => (record.line.type === 'rate_limit_event' ? { ...record, line: { ...record.line, rate_limit_info: { status: 'rejected', rateLimitType: 'five_hour' } } } : record)));
    states = statesFor();
    current = start(states);
    current.send([{ kind: 'text', text: 'Hello' }]);
    await stateUntil(states, current, (state) => state.turnEnd !== null || state.needs !== null);
    expect([current.view().state, current.view().stopReason]).toEqual(['idle', null]);
    expect(states.state(current.id)).toMatchObject({ state: 'idle', needs: null });
  });

  test('a background task after the main turn gives the tasks fact and Busy, until the task list is empty', async () => {
    writeVariant((records) => [...records, out({ type: 'system', subtype: 'background_tasks_changed', tasks: [{ task_id: 't1', task_type: 'local_agent' }] }), out({ type: 'system', subtype: 'background_tasks_changed', tasks: [] })]);
    const states = statesFor();
    const seen: Array<[boolean, boolean]> = [];
    states.subscribe((event) => {
      if (event.type === 'session-state') seen.push([event.state.tasks, event.state.busy]);
    });
    const current = start(states);

    current.send([{ kind: 'text', text: 'Hello' }]);
    await stateUntil(states, current, (state) => state.state === 'idle' && seen.length >= 3 && !state.busy);

    expect(seen).toEqual([
      [false, true],
      [false, false],
      [true, true],
      [false, false],
    ]);
  });
});

describe('the running Turn on the fake Engine', () => {
  test('the live Turn has the output tokens, the current tool call with its run time, and the reply as it streams; Stop ends the Turn and keeps the work so far', async () => {
    fs.copyFileSync(path.join(repo, 'test', 'fixtures', 'runs', 'running.jsonl'), path.join(claudeDir, 'fake-engine-run.jsonl'));
    const current = start();
    const lives: Array<ReturnType<Session['live']>> = [];
    current.onLive(() => lives.push(current.live()));

    current.send([{ kind: 'text', text: 'Build it.' }]);
    await expect.poll(() => current.live()?.toolSeconds, { timeout: 10000 }).toBe(1);
    expect(current.live()).toMatchObject({ outputTokens: 40, now: 'Bash(npm run build)', reply: '' });
    await expect.poll(() => current.live()?.reply, { timeout: 10000 }).toBe('The made-up build passed, and I check the tests next.');
    await expect.poll(() => current.live()?.outputTokens, { timeout: 10000 }).toBe(65);
    expect(current.live()).toMatchObject({ now: null, toolSeconds: null });
    expect(lives.some((live) => live?.toolSeconds === 5)).toBe(true);

    current.interrupt();
    await until(current, 'idle');

    expect(current.live()).toBeNull();
    const sent = fs.readFileSync(path.join(claudeDir, 'fake-engine-input.jsonl'), 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line) as { request?: { subtype?: string } });
    expect(sent.some((line) => line.request?.subtype === 'interrupt')).toBe(true);
    expect(fs.readFileSync(transcriptOf(sessionIdOf(spawned[0])), 'utf8')).toContain('[Request interrupted by user]');
  });
});

describe('the full Draft on its way to the Engine', () => {
  test('a Prompt with a paste chip goes with its full text, marked as pasted, and the side store records it with its parts', async () => {
    writeRun();
    const current = start();
    const parts = [
      { kind: 'text' as const, text: 'Look at: ' },
      { kind: 'paste' as const, id: 1, text: 'one\ntwo\nthree\nfour' },
    ];

    current.send(parts);
    await until(current, 'idle');

    const input = fs.readFileSync(path.join(claudeDir, 'fake-engine-input.jsonl'), 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line) as { type?: string; uuid?: string; message?: { content?: unknown }; inline_pastes?: unknown });
    const prompt = input.find((line) => line.type === 'user');
    expect(prompt).toMatchObject({ message: { content: 'Look at: one\ntwo\nthree\nfour' }, inline_pastes: ['one\ntwo\nthree\nfour'] });
    expect(sentPrompts.parts(sessionIdOf(spawned[0]), prompt?.uuid ?? '')).toEqual(parts);
  });
});

describe('permission prompts', () => {
  const pushRule = { type: 'addRules', rules: [{ toolName: 'Bash', ruleContent: 'git push:*' }], behavior: 'allow', destination: 'localSettings' };
  const pushInput = { command: 'git push', description: 'Push the branch' };
  const pushRequest: Record_[] = [
    out({
      type: 'control_request',
      request_id: 'perm-1',
      request: { subtype: 'can_use_tool', tool_name: 'Bash', input: pushInput, tool_use_id: 'toolu_1', permission_suggestions: [pushRule], decision_reason: 'git push changes the remote.' },
    }),
    { dir: 'in', line: { type: 'control_response' } },
  ];

  async function waitFor(current: Session): Promise<string> {
    await new Promise<void>((resolve) => {
      if (current.view().waits.length > 0) resolve();
      current.subscribe(() => {
        if (current.view().waits.length > 0) resolve();
      });
    });
    return current.view().waits[0]?.id ?? '';
  }

  const answerSent = (): unknown => {
    const input = fs.readFileSync(path.join(claudeDir, 'fake-engine-input.jsonl'), 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line) as { type?: string; response?: { request_id?: string; response?: unknown } });
    return input.find((line) => line.type === 'control_response' && line.response?.request_id === 'perm-1')?.response?.response;
  };

  test('a permission prompt is a pending wait with its tool, its target, and its reason, and the live Turn waits for you', async () => {
    writeVariant((records) => beforeReply(records, pushRequest));
    const current = start();

    current.send([{ kind: 'text', text: 'Hello' }]);
    await waitFor(current);

    expect(current.view().waits).toEqual([{ kind: 'permission', id: 'toolu_1', tool: 'Bash', target: 'git push', input: pushInput, reason: 'git push changes the remote.' }]);
    expect(current.live()?.waiting).toEqual({ kind: 'permission', text: 'git push' });
  });

  test('with two permission prompts at one time, the Session still needs you after the first answer', async () => {
    const ask = (id: string, command: string): Record_ => out({ type: 'control_request', request_id: `perm-${id}`, request: { subtype: 'can_use_tool', tool_name: 'Bash', input: { command }, tool_use_id: `toolu_${id}` } });
    writeVariant((records) => beforeReply(records, [ask('a', 'git push'), ask('b', 'npm publish'), { dir: 'in', line: { type: 'control_response' } }, { dir: 'in', line: { type: 'control_response' } }]));
    const states = statesFor();
    const current = start(states);
    current.send([{ kind: 'text', text: 'Hello' }]);
    await expect.poll(() => current.view().waits.length, { timeout: 10000 }).toBe(2);

    current.answer('toolu_b', 'once');
    expect(states.state(current.id)).toMatchObject({ state: 'needs-you', needs: { kind: 'permission', detail: expect.stringContaining('git push') } });
    current.answer('toolu_a', 'once');
    expect(states.state(current.id)).toMatchObject({ state: 'running', needs: null });
    await until(current, 'idle');
  });

  test.each([
    ['once', { behavior: 'allow', updatedInput: pushInput }, []],
    ['session', { behavior: 'allow', updatedInput: pushInput, updatedPermissions: [{ ...pushRule, destination: 'session' }] }, [{ ...pushRule, destination: 'session' }]],
    ['always', { behavior: 'allow', updatedInput: pushInput, updatedPermissions: [pushRule] }, []],
    ['deny', { behavior: 'deny', interrupt: true }, []],
    [{ text: 'Use the dry run first.' }, { behavior: 'deny', message: 'Use the dry run first.' }, []],
  ] as const)('the answer %j goes back to the Engine with its grant rule, and the side store keeps a grant for this Session', async (answer, response, kept) => {
    writeVariant((records) => beforeReply(records, pushRequest));
    const current = start();
    current.send([{ kind: 'text', text: 'Hello' }]);
    const id = await waitFor(current);

    expect(current.answer(id, answer)).toBe(true);
    await expect.poll(answerSent).toMatchObject(response);
    await until(current, 'idle');

    expect(current.view().waits).toEqual([]);
    expect(current.live()).toBeNull();
    expect(grants.of(current.id)).toEqual(kept);
    if (typeof answer === 'object') expect(answerSent()).not.toHaveProperty('interrupt', true);
  });

  test.each(['session', 'always'] as const)('a call that auto mode cannot check comes to you as a permission prompt, and the answer %s allows only this call', async (answer) => {
    writeVariant((records) =>
      beforeReply(records, [
        out({ type: 'control_request', request_id: 'perm-1', request: { subtype: 'can_use_tool', tool_name: 'Bash', input: pushInput, tool_use_id: 'toolu_1', permission_suggestions: [pushRule], auto_mode_unchecked: true } }),
        { dir: 'in', line: { type: 'control_response' } },
      ]),
    );
    const current = start();
    current.send([{ kind: 'text', text: 'Hello' }]);
    const id = await waitFor(current);

    expect(current.view().waits[0]).toMatchObject({ kind: 'permission', reason: 'Auto mode could not check this call, so it asks you. An allow is for this call only.' });
    current.answer(id, answer);
    await expect.poll(answerSent).toMatchObject({ behavior: 'allow', updatedInput: pushInput });
    await until(current, 'idle');

    expect(answerSent()).not.toHaveProperty('updatedPermissions');
    expect(grants.of(current.id)).toEqual([]);
    const sent = fs.readFileSync(path.join(claudeDir, 'fake-engine-input.jsonl'), 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line) as { request?: { subtype?: string; askWhenAutoModeCannotCheck?: unknown } });
    expect(sent.find((line) => line.request?.subtype === 'initialize')?.request?.askWhenAutoModeCannotCheck).toBe(true);
  });
});

describe('questions and MCP forms', () => {
  const questions = [
    { question: 'Which file?', header: 'File', options: [{ label: 'a.ts (Recommended)', description: 'The parser' }, { label: 'b.ts', description: 'The lexer' }], multiSelect: false },
    { question: 'Which checks?', header: 'Checks', options: [{ label: 'lint', description: 'The style rules' }, { label: 'types', description: 'tsc' }], multiSelect: true },
  ];
  const request = (id: string, body: Record<string, unknown>): Record_[] => [out({ type: 'control_request', request_id: id, request: body }), { dir: 'in', line: { type: 'control_response' } }];
  const formSchema = { type: 'object', properties: { space: { type: 'string', title: 'Space', enum: ['eng', 'ops'] }, notify: { type: 'boolean', description: 'Send a note' }, count: { type: 'integer' } }, required: ['space'] };

  async function firstWait(current: Session): Promise<ReturnType<Session['view']>['waits'][number]> {
    await new Promise<void>((resolve) => {
      if (current.view().waits.length > 0) resolve();
      current.subscribe(() => {
        if (current.view().waits.length > 0) resolve();
      });
    });
    return current.view().waits[0] as ReturnType<Session['view']>['waits'][number];
  }

  const responseTo = (id: string): unknown => {
    const input = fs.readFileSync(path.join(claudeDir, 'fake-engine-input.jsonl'), 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line) as { type?: string; response?: { request_id?: string; response?: unknown } });
    return input.find((line) => line.type === 'control_response' && line.response?.request_id === id)?.response?.response;
  };

  test('an AskUserQuestion call is a pending question with its questions, and the answers go back in the input of the tool', async () => {
    writeVariant((records) => beforeReply(records, request('q-1', { subtype: 'can_use_tool', tool_name: 'AskUserQuestion', input: { questions }, tool_use_id: 'toolu_q' })));
    const current = start();
    current.send([{ kind: 'text', text: 'Hello' }]);

    expect(await firstWait(current)).toEqual({ kind: 'question', id: 'toolu_q', questions, at: expect.any(String) });
    expect(current.live()?.waiting).toEqual({ kind: 'question', text: 'Which file?' });
    const answers = { 'Which file?': 'a.ts (Recommended)', 'Which checks?': 'lint, types' };
    current.answer('toolu_q', { answers });

    await expect.poll(() => responseTo('q-1')).toMatchObject({ behavior: 'allow', updatedInput: { questions, answers } });
    await until(current, 'idle');
  });

  test('a question that comes again after a restart of the engine server keeps the time of its tool call in the transcript', async () => {
    writeVariant((records) => beforeReply(records, request('q-1', { subtype: 'can_use_tool', tool_name: 'AskUserQuestion', input: { questions }, tool_use_id: 'toolu_q' })));
    const asked: string[] = [];
    const current = start(undefined, undefined, undefined, { askedAt: (_sessionId, toolUseId) => (asked.push(toolUseId), '2026-11-25T09:28:00.000Z') });
    current.send([{ kind: 'text', text: 'Hello' }]);

    expect(await firstWait(current)).toMatchObject({ id: 'toolu_q', at: '2026-11-25T09:28:00.000Z' });
    expect(asked).toEqual(['toolu_q']);
    const line = (type: string, id: string, timestamp: string): string => JSON.stringify({ type, timestamp, message: { content: [{ type: 'tool_use', id, name: 'AskUserQuestion' }] } });
    expect(toolUseTime([line('assistant', 'toolu_q', '2026-11-25T09:28:00.000Z'), line('assistant', 'toolu_qq', '2026-11-25T09:29:00.000Z'), '{"broken'].join('\n'), 'toolu_q')).toBe('2026-11-25T09:28:00.000Z');
    expect(toolUseTime(line('user', 'toolu_q', '2026-11-25T09:28:00.000Z'), 'toolu_q')).toBeNull();
    current.answer('toolu_q', { answers: { 'Which file?': 'a.ts (Recommended)', 'Which checks?': 'lint' } });
    await until(current, 'idle');
  });

  test.each([
    [{ content: { space: 'eng', notify: true, count: 2 } }, { action: 'accept', content: { space: 'eng', notify: true, count: 2 } }],
    ['deny', { action: 'decline' }],
  ] as const)('an MCP form is a pending wait with one field for each form field, and the answer %j goes back as %j', async (answer, response) => {
    writeVariant((records) => beforeReply(records, request('e-1', { subtype: 'elicitation', mcp_server_name: 'docs', message: 'Pick a space.', mode: 'form', requested_schema: formSchema })));
    const current = start();
    current.send([{ kind: 'text', text: 'Hello' }]);

    const wait = await firstWait(current);
    expect(wait).toEqual({
      kind: 'form',
      id: expect.any(String),
      server: 'docs',
      message: 'Pick a space.',
      url: null,
      fields: [
        { name: 'space', title: 'Space', description: null, type: 'choice', choices: ['eng', 'ops'], required: true },
        { name: 'notify', title: 'notify', description: 'Send a note', type: 'boolean', choices: [], required: false },
        { name: 'count', title: 'count', description: null, type: 'number', choices: [], required: false },
      ],
    });
    current.answer(wait.id, answer);

    await expect.poll(() => responseTo('e-1')).toMatchObject(response);
    await until(current, 'idle');
  });

  test('a browser flow is a pending form with its URL', async () => {
    writeVariant((records) => beforeReply(records, request('e-2', { subtype: 'elicitation', mcp_server_name: 'docs', message: 'Sign in to the docs.', mode: 'url', url: 'https://example.test/sign-in', elicitation_id: 'el-1' })));
    const current = start();
    current.send([{ kind: 'text', text: 'Hello' }]);

    const wait = await firstWait(current);
    expect(wait).toMatchObject({ kind: 'form', url: 'https://example.test/sign-in', fields: [] });
    current.answer(wait.id, { content: {} });

    await expect.poll(() => responseTo('e-2')).toMatchObject({ action: 'accept' });
  });
});

describe('plans and goal proposals', () => {
  const request = (id: string, body: Record<string, unknown>): Record_[] => [out({ type: 'control_request', request_id: id, request: body }), { dir: 'in', line: { type: 'control_response' } }];
  const planRequest = (input: Record<string, unknown>): Record_[] => request('plan-1', { subtype: 'can_use_tool', tool_name: 'ExitPlanMode', input, tool_use_id: 'toolu_plan' });

  async function firstWait(current: Session): Promise<ReturnType<Session['view']>['waits'][number]> {
    await new Promise<void>((resolve) => {
      if (current.view().waits.length > 0) resolve();
      current.subscribe(() => {
        if (current.view().waits.length > 0) resolve();
      });
    });
    return current.view().waits[0] as ReturnType<Session['view']>['waits'][number];
  }

  const responseTo = (id: string): unknown => {
    const input = fs.readFileSync(path.join(claudeDir, 'fake-engine-input.jsonl'), 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line) as { type?: string; response?: { request_id?: string; response?: unknown } });
    return input.find((line) => line.type === 'control_response' && line.response?.request_id === id)?.response?.response;
  };

  test('an ExitPlanMode call is a pending plan with the plan text of its input, else of its plan file', async () => {
    writeVariant((records) => beforeReply(records, planRequest({ plan: 'Fix the parser.\nThen the lexer.', planFilePath: 'C:\plans\a.md' })));
    let current = start();
    current.send([{ kind: 'text', text: 'Hello' }]);
    expect(await firstWait(current)).toEqual({ kind: 'plan', id: 'toolu_plan', plan: 'Fix the parser.\nThen the lexer.', file: 'C:\plans\a.md' });
    expect(current.live()?.waiting).toEqual({ kind: 'plan', text: 'Fix the parser.' });
    await current.close();

    const file = path.join(tmp, 'plan.md');
    fs.writeFileSync(file, 'The plan from the file.');
    fs.rmSync(path.join(claudeDir, 'fake-engine-input.jsonl'), { force: true });
    writeVariant((records) => beforeReply(records, planRequest({ planFilePath: file })));
    current = start();
    current.send([{ kind: 'text', text: 'Hello' }]);
    expect(await firstWait(current)).toMatchObject({ kind: 'plan', plan: 'The plan from the file.', file });
  });

  test.each([
    [{ approve: 'auto' }, { behavior: 'allow', updatedInput: { plan: 'Fix the parser.' }, updatedPermissions: [{ type: 'setMode', mode: 'acceptEdits', destination: 'session' }] }],
    [{ approve: 'ask' }, { behavior: 'allow', updatedInput: { plan: 'Fix the parser.' }, updatedPermissions: [{ type: 'setMode', mode: 'default', destination: 'session' }] }],
    [{ approve: 'auto', plan: 'Fix the parser first.' }, { behavior: 'allow', updatedInput: { plan: 'Fix the parser first.' } }],
    [{ approve: 'clear' }, { behavior: 'deny', interrupt: true }],
    ['deny', { behavior: 'deny', message: 'The user wants to keep planning.' }],
    [{ text: 'Add a test first.' }, { behavior: 'deny', message: 'Add a test first.' }],
  ] as const)('the plan answer %j goes back to the Engine as %j', async (answer, response) => {
    writeVariant((records) => beforeReply(records, planRequest({ plan: 'Fix the parser.' })));
    const current = start();
    current.send([{ kind: 'text', text: 'Hello' }]);
    const wait = await firstWait(current);

    current.answer(wait.id, answer);

    await expect.poll(() => responseTo('plan-1')).toMatchObject(response);
    if (answer === 'deny') expect(responseTo('plan-1')).not.toHaveProperty('interrupt', true);
  });

  test('a goal proposal is a pending wait with its goal text, and Approve and Decline go back to the Engine', async () => {
    writeVariant((records) => beforeReply(records, request('goal-1', { subtype: 'request_user_dialog', dialog_kind: 'goal_proposal', payload: { condition: 'All tests pass.' } })));
    let current = start();
    current.send([{ kind: 'text', text: 'Hello' }]);
    const wait = await firstWait(current);
    expect(wait).toEqual({ kind: 'goal', id: expect.any(String), goal: 'All tests pass.' });
    current.answer(wait.id, 'approve');
    await expect.poll(() => responseTo('goal-1')).toMatchObject({ behavior: 'completed', result: { approved: true } });
    await current.close();

    fs.rmSync(path.join(claudeDir, 'fake-engine-input.jsonl'), { force: true });
    current = start();
    current.send([{ kind: 'text', text: 'Hello' }]);
    current.answer((await firstWait(current)).id, 'deny');
    await expect.poll(() => responseTo('goal-1')).toMatchObject({ behavior: 'completed', result: { approved: false } });
  });
});

describe('the Queue on its way to the Engine', () => {
  test('a queued Prompt goes with priority next, Send now goes with priority now from a human, and a cancel goes as one whole cancel_async_message line', async () => {
    writeVariant((records) => beforeReply(records, [{ dir: 'pause', line: {}, ms: 1500 } as Record_]));
    const current = start();
    current.send([{ kind: 'text', text: 'Hello' }]);
    await until(current, 'running');

    expect(current.queue('q-1', [{ kind: 'text', text: 'one' }], 'next')).toBe(true);
    await expect.poll(() => written.join(''), { timeout: 10000 }).toContain('"q-1"');
    expect(current.sending().map((prompt) => prompt.id)).toContain('q-1');
    current.cancel('q-1');
    expect(current.sending().map((prompt) => prompt.id)).not.toContain('q-1');
    expect(current.queue('q-2', [{ kind: 'text', text: 'two' }], 'now')).toBe(true);
    await until(current, 'idle');

    const input = fs.readFileSync(path.join(claudeDir, 'fake-engine-input.jsonl'), 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line) as Record<string, unknown>);
    expect(input.find((line) => line.uuid === 'q-1')).toMatchObject({ type: 'user', priority: 'next', message: { content: 'one' } });
    expect(input.find((line) => line.type === 'control_request' && (line.request as { subtype?: string }).subtype === 'cancel_async_message')).toEqual({ type: 'control_request', request_id: 'cancel-q-1', request: { subtype: 'cancel_async_message', message_uuid: 'q-1' } });
    expect(input.find((line) => line.uuid === 'q-2')).toMatchObject({ type: 'user', priority: 'now', origin: { kind: 'human' }, message: { content: 'two' } });
  });
});

test.each([['auto', 'prompting'], ['bypassPermissions', 'bypass'], [null, null]])('a message of an agent in the mode %s goes to Claude Code with the declared class %s, and a Prompt of the user has no origin', async (mode, declared) => {
  writeRun();
  const current = start();
  const text = mode === null ? 'Go on.' : agentPrompt({ sessionId: 's9', name: 'Plan', device: '1', deviceName: 'desk-pc', mode }, 'm1', 'Go on.', true);
  current.send([{ kind: 'text', text }]);
  await until(current, 'idle');
  const input = fs.readFileSync(path.join(claudeDir, 'fake-engine-input.jsonl'), 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line) as Record<string, unknown>);
  expect(input.find((line) => line.type === 'user')?.origin).toEqual(mode === null ? undefined : { kind: 'peer', from: `harness:1:s9:m1:${mode}`, fromMode: declared, name: 'Plan', fromSession: 's9' });
});

describe('the command list of the Engine', () => {
  test('the Session gives the command list of supportedCommands, and a commands_changed message replaces it', async () => {
    const changed = { name: 'made-up-skill', description: 'A made-up skill.', argumentHint: '[file]' };
    writeVariant((records) => beforeReply(records, [out({ type: 'system', subtype: 'commands_changed', commands: [changed], uuid: 'c-1', session_id: '' })]));
    const lists: string[][] = [];
    const current = start(undefined, undefined, undefined, { onCommands: (commands) => lists.push(commands.map((command) => command.name)) });

    current.send([{ kind: 'text', text: 'Hello' }]);
    await until(current, 'idle');

    expect(lists.length).toBeGreaterThanOrEqual(2);
    expect(lists.some((names) => names.length > 1 && !names.includes('made-up-skill'))).toBe(true);
    expect(lists.at(-1)).toEqual(['made-up-skill']);
  });
});

describe('the model list of the Engine', () => {
  test('the Session gives the model list of supportedModels when its Engine starts', async () => {
    writeVariant((records) => records);
    const lists: string[][] = [];
    const current = start(undefined, undefined, undefined, { onModels: (models) => lists.push(models.map((model) => `${model.value}=${model.resolvedModel}`)) });

    current.send([{ kind: 'text', text: 'Hello' }]);
    await until(current, 'idle');

    expect(lists).toEqual([['default=claude-opus-5-5', 'opus=claude-opus-5-5', 'claude-fable-5-1[1m]=claude-fable-5-1', 'sonnet=claude-sonnet-5-5', 'haiku=claude-haiku-5-5']]);
  });
});

describe('the context data at each turn end', () => {
  test('at each turn end the Session asks getContextUsage with summary detail and passes its auto-compaction point and window on', async () => {
    writeVariant((records) => records);
    fs.writeFileSync(path.join(claudeDir, 'fake-context-usage.json'), JSON.stringify({ model: 'claude-opus-5-5', totalTokens: 93_000, maxTokens: 967_000, rawMaxTokens: 1_000_000, percentage: 9.3, autoCompactThreshold: 160_000, isAutoCompactEnabled: true }));
    const usages: unknown[] = [];
    const current = start(undefined, undefined, undefined, { onContextUsage: (sessionId, usage) => usages.push([sessionId, usage]) });

    current.send([{ kind: 'text', text: 'Hello' }]);
    await until(current, 'idle');

    await vi.waitFor(() => expect(usages).toEqual([[current.id, { model: 'claude-opus-5-5', rawMaxTokens: 1_000_000, autoCompactThreshold: 160_000, isAutoCompactEnabled: true }]]));
    const requests = fs.readFileSync(path.join(claudeDir, 'fake-engine-input.jsonl'), 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line) as { request?: { subtype?: string; detail?: string } });
    expect(requests.flatMap((line) => (line.request?.subtype === 'get_context_usage' ? [line.request.detail] : []))).toEqual(['summary']);
  });
});

describe('a model change and the context data', () => {
  test('a model change on a running Engine reads the context usage again, so the point of the new model shows before the next Turn', async () => {
    writeVariant((records) => records);
    fs.writeFileSync(path.join(claudeDir, 'fake-context-usage.json'), JSON.stringify({ model: 'claude-opus-5-5', rawMaxTokens: 1_000_000, autoCompactThreshold: 967_000, isAutoCompactEnabled: true }));
    const usages: unknown[] = [];
    const current = start(undefined, undefined, undefined, { onContextUsage: (_sessionId, usage) => usages.push(usage) });
    current.send([{ kind: 'text', text: 'Hello' }]);
    await until(current, 'idle');
    await vi.waitFor(() => expect(usages).toHaveLength(1));

    fs.writeFileSync(path.join(claudeDir, 'fake-context-usage.json'), JSON.stringify({ model: 'claude-sonnet-5-5', rawMaxTokens: 200_000, autoCompactThreshold: 167_000, isAutoCompactEnabled: true }));
    current.change({ model: 'sonnet' });

    await vi.waitFor(() => expect(usages.at(-1)).toEqual({ model: 'claude-sonnet-5-5', rawMaxTokens: 200_000, autoCompactThreshold: 167_000, isAutoCompactEnabled: true }));
    const subtypes = fs.readFileSync(path.join(claudeDir, 'fake-engine-input.jsonl'), 'utf8').split('\n').filter(Boolean).flatMap((line) => (JSON.parse(line) as { request?: { subtype?: string } }).request?.subtype ?? []);
    expect(subtypes.slice(subtypes.indexOf('set_model'))).toEqual(['set_model', 'get_context_usage']);
  });
});

describe('a Keep warm ping and the point of the Engine that takes it', () => {
  test('a stored point of 967k from an older build lets a ping of a 500k context through, but the Engine reports 367k, so no ping goes; with the point of the Engine above the context the ping goes', async () => {
    writeVariant((records) => records);
    const sessionId = '5e55a0f1-0000-4000-8000-0000000009a1';
    const file = path.join(tmp, 'kept', `${sessionId}.jsonl`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const reply = { type: 'assistant', uuid: 'k1', parentUuid: null, isSidechain: false, sessionId, cwd, timestamp: new Date().toISOString(), message: { id: 'msg_k1', role: 'assistant', model: 'claude-opus-5-5[1m]', content: [{ type: 'text', text: 'Done.' }], stop_reason: 'end_turn', usage: { input_tokens: 500_000, output_tokens: 10 } } };
    fs.writeFileSync(file, `${JSON.stringify(reply)}\n`);
    store.db.prepare('INSERT INTO context_points (model, point, window) VALUES (?, ?, ?)').run('claude-opus-5-5', 967_000, 1_000_000);
    store.db.prepare('INSERT INTO context_windows (session_id, window) VALUES (?, ?)').run(sessionId, 1_000_000);
    const context = openContext({ db: store.db, readSession, fileOf: () => file, launchOf: () => null });
    expect(await context.get(sessionId)).toMatchObject({ length: 500_000, point: 967_000 });
    const sent: string[] = [];
    let engine: Session | undefined;
    const keepWarm = openKeepWarm({
      db: store.db,
      settings: () => ({ hours: 1, minutes: 1 }),
      readings: () => [],
      idle: () => true,
      blocked: () => null,
      cache: async (id) => {
        const view = await context.get(id);
        return { at: Date.now() - 2 * 60_000, full: view !== null && view.length !== null && view.point !== null && view.length + fullMargin >= view.point };
      },
      check: async (id) => {
        engine ??= start(undefined, undefined, undefined, { onContextUsage: (_engineId, usage) => context.record(id, usage) });
        return pingCheck(() => engine?.usage() ?? Promise.resolve(null), (await context.get(id))?.length ?? null);
      },
      send: (id) => sent.push(id),
      onStopped: () => {},
    });
    fs.writeFileSync(path.join(claudeDir, 'fake-context-usage.json'), JSON.stringify({ model: 'claude-opus-5-5', rawMaxTokens: 400_000, autoCompactThreshold: 367_000, isAutoCompactEnabled: true }));
    keepWarm.set(sessionId, true);
    await keepWarm.tick();

    expect(sent).toEqual([]);
    expect(keepWarm.views()[sessionId]?.blocked).toBe(fullText);
    expect(await context.get(sessionId)).toMatchObject({ point: 367_000 });

    fs.writeFileSync(path.join(claudeDir, 'fake-context-usage.json'), JSON.stringify({ model: 'claude-opus-5-5', rawMaxTokens: 1_000_000, autoCompactThreshold: 967_000, isAutoCompactEnabled: true }));
    await engine?.close();
    engine = undefined;
    store.db.prepare('UPDATE context_windows SET window = ?, point = NULL WHERE session_id = ?').run(1_000_000, sessionId);
    keepWarm.set(sessionId, true, 2);
    await keepWarm.tick();

    expect(sent).toEqual([sessionId]);
  });
});

describe('a context usage reply with no model or window', () => {
  test('passes nothing on, and a listener that throws ends nothing', async () => {
    writeVariant((records) => records);
    fs.writeFileSync(path.join(claudeDir, 'fake-context-usage.json'), JSON.stringify({}));
    const usages: unknown[] = [];
    const current = start(undefined, undefined, undefined, { onContextUsage: (sessionId, usage) => usages.push([sessionId, usage]) });
    current.send([{ kind: 'text', text: 'Hello' }]);
    await until(current, 'idle');
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(usages).toEqual([]);
    await current.close();

    fs.writeFileSync(path.join(claudeDir, 'fake-context-usage.json'), JSON.stringify({ model: 'claude-opus-5-5', rawMaxTokens: 1_000_000, isAutoCompactEnabled: true }));
    const failing = vi.fn(() => {
      throw new Error('The made-up listener fails.');
    });
    const next = start(undefined, undefined, undefined, { onContextUsage: failing });
    next.send([{ kind: 'text', text: 'Hello' }]);
    await until(next, 'idle');
    await vi.waitFor(() => expect(failing).toHaveBeenCalled());
  });
});

describe('the Prompt row pickers', () => {
  test('each picker change goes to the Engine of this Session, and a new Engine starts with the stored mode, model, effort, and fast mode', async () => {
    writeVariant((records) => beforeReply(records, [{ dir: 'pause', line: {}, ms: 1200 } as Record_]));
    let current = start();
    current.send([{ kind: 'text', text: 'Hello' }]);
    await until(current, 'running');
    current.change({ permissionMode: 'plan', model: 'haiku', effort: 'high', fastMode: true });
    await until(current, 'idle');

    const requests = (): Array<Record<string, unknown>> =>
      fs.readFileSync(path.join(claudeDir, 'fake-engine-input.jsonl'), 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line) as { request?: Record<string, unknown> }).flatMap((line) => (line.request === undefined ? [] : [line.request]));
    expect(requests()).toEqual(expect.arrayContaining([
      expect.objectContaining({ subtype: 'set_permission_mode', mode: 'plan' }),
      expect.objectContaining({ subtype: 'set_model', model: 'haiku' }),
      expect.objectContaining({ subtype: 'apply_flag_settings', settings: { effortLevel: 'high' } }),
      expect.objectContaining({ subtype: 'apply_flag_settings', settings: { fastMode: true } }),
    ]));
    await current.close();

    fs.rmSync(path.join(claudeDir, 'fake-engine-input.jsonl'), { force: true });
    current = start(undefined, { model: 'haiku', effort: 'high', permissionMode: 'plan', fastMode: true });
    current.send([{ kind: 'text', text: 'Hello' }]);
    await until(current, 'idle');
    const args = spawned.at(-1)?.args.join(' ') ?? '';
    expect(args).toContain('--permission-mode=plan');
    expect(args).toContain('--model=haiku');
    expect(requests()).toEqual(expect.arrayContaining([expect.objectContaining({ subtype: 'apply_flag_settings', settings: { fastMode: true } })]));
  });
});

describe('the Auto-compact window', () => {
  const controlRequests = (): Array<Record<string, unknown>> =>
    fs.existsSync(path.join(claudeDir, 'fake-engine-input.jsonl'))
      ? fs.readFileSync(path.join(claudeDir, 'fake-engine-input.jsonl'), 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line) as { request?: Record<string, unknown> }).flatMap((line) => (line.request === undefined ? [] : [line.request]))
      : [];

  test('an Engine starts with the window of that moment in its flag settings and tells it, and the next Engine of the Session starts with the new window', async () => {
    writeVariant((records) => records);
    let value: CompactWindow = 150_000;
    const first = start(undefined, undefined, undefined, { compactWindow: () => value });
    expect(first.compactStart()).toBeNull();
    first.send([{ kind: 'text', text: 'Hello' }]);
    await until(first, 'idle');
    expect(spawned.at(-1)?.args.join(' ')).toContain(JSON.stringify({ autoCompactWindow: 150_000 }));
    expect(startedCompact([spawned.at(-1)?.command ?? '', ...(spawned.at(-1)?.args ?? [])])).toBe(150_000);
    value = 120_000;
    expect(first.compactStart()).toBe(150_000);
    await first.close();
    expect(first.compactStart()).toBeNull();

    const next = start(undefined, undefined, { sessionId: first.id, allowedTools: [] }, { compactWindow: () => value });
    next.send([{ kind: 'text', text: 'Again' }]);
    await until(next, 'idle');
    expect(spawned.at(-1)?.args.join(' ')).toContain(JSON.stringify({ autoCompactWindow: 120_000 }));
    expect(next.compactStart()).toBe(120_000);
    expect(controlRequests().filter((request) => request.subtype === 'apply_flag_settings')).toEqual([]);
  });

  test('an Engine that the engine server attaches to again tells the window of its start command and gets no new window', async () => {
    writeRun();
    const current = start(undefined, undefined, undefined, { attach: 'kept-session', attachIdle: true, attachCompact: 400_000, compactWindow: () => 'auto' });
    await vi.waitFor(() => expect(current.compactStart()).toBe(400_000));
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(spawned.at(-1)?.args.join(' ')).not.toContain('autoCompactWindow');
    expect(controlRequests().filter((request) => request.subtype === 'apply_flag_settings')).toEqual([]);
  });
});

test('an Engine that the engine server attaches to again learns that its tools changed, and a new Engine needs no such message', async () => {
  writeRun();
  const server = (): McpSdkServerConfigWithInstance => createSdkMcpServer({ name: harnessServerName, version: '1.0.0', tools: [tool('made_up', 'A made-up tool.', {}, async () => ({ content: [] }))] });
  const told = (): number => written.filter((line) => line.includes(`"server_name":"${harnessServerName}"`) && line.includes('notifications/tools/list_changed')).length;

  start(undefined, undefined, undefined, { attach: 'kept-session', attachIdle: true, tools: { server, quiet: [] } });
  await vi.waitFor(() => expect(told()).toBe(1));
  await session?.close();
  written = [];

  const fresh = start(undefined, undefined, undefined, { tools: { server, quiet: [] } });
  fresh.send([{ kind: 'text', text: 'Hello' }]);
  await until(fresh, 'idle');
  expect(told()).toBe(0);
});

describe('the sweep of an Engine that the engine server attaches to again', () => {
  const snapshot = (tasks: Array<Record<string, unknown>>): Record_ => out({ type: 'system', subtype: 'background_tasks_changed', tasks, uuid: randomUuid(), session_id: 'kept-session' });
  const randomUuid = (): string => `5e55a0f1-0000-4000-8000-${String(Math.floor(Math.random() * 1e12)).padStart(12, '0')}`;
  const shell = { task_id: 'b1', task_type: 'local_bash', description: 'npm run build' };

  function attachRun(after: (turn: Record_[]) => Record_[]): void {
    writeVariant((records) => {
      const user = records.findIndex((record) => record.dir === 'in' && record.line.type === 'user');
      const turn = records.slice(user + 1);
      const first = turn.findIndex((record) => record.dir === 'out' && record.line.type === 'stream_event');
      return [...records.slice(0, user), ...after([...turn.slice(0, first + 1), { dir: 'pause', line: {}, ms: 1200 } as Record_, ...turn.slice(first + 1)])];
    });
  }

  async function exited(current: Session): Promise<void> {
    await current.close();
    await Promise.all(children.map((child) => (child.exitCode !== null || child.signalCode !== null ? undefined : new Promise((resolve) => child.once('exit', resolve)))));
  }

  function attached(sessionId: string): { engines: ReturnType<typeof createEngines>; current: Session } {
    const engines = createEngines(({ attach }) => start(undefined, undefined, undefined, { attach: attach?.sessionId, attachIdle: attach?.idle }));
    const current = engines.attach(sessionId, cwd, true);
    engines.retire(sessionId);
    return { engines, current };
  }

  test('a retired Engine with a background command stays until it can judge it, while the command runs, and while it starts a Turn by itself when the command ends; after that Turn it stops', async () => {
    attachRun((turn) => [
      snapshot([shell]),
      { dir: 'pause', line: {}, ms: 1500 } as Record_,
      out({ type: 'system', subtype: 'task_notification', task_id: 'b1', status: 'completed', summary: 'The command ended.', output_file: '', uuid: randomUuid(), session_id: 'kept-session' }),
      snapshot([]),
      { dir: 'pause', line: {}, ms: 1500 } as Record_,
      ...turn,
    ]);
    const { engines, current } = attached('kept-session');

    expect(engines.sweep(Date.now(), new Set())).toEqual([]);
    await vi.waitFor(() => expect(current.hold()).toBe('task'));
    expect(engines.sweep(Date.now(), new Set())).toEqual([]);
    await vi.waitFor(() => expect(current.hold()).not.toBe('task'), { timeout: 5000 });
    expect(current.view().state).toBe('idle');
    expect(current.hold()).not.toBeNull();
    expect(engines.sweep(Date.now(), new Set())).toEqual([]);
    await until(current, 'running');
    expect(engines.sweep(Date.now(), new Set())).toEqual([]);
    await until(current, 'idle');
    await vi.waitFor(() => expect(current.hold()).toBeNull());
    expect(engines.sweep(Date.now(), new Set())).toEqual(['kept-session']);
    await exited(current);
  });

  test('a Prompt that the Engine still holds at the end of a turn keeps the Session busy until its own turn starts, so a Full restart does not cut it', async () => {
    const quiet = (records: Record_[]): Record_[] => records.filter((record) => record.line.subtype !== 'session_state_changed');
    writeVariant((records) => [...beforeReply(quiet(records), [{ dir: 'pause', line: {}, ms: 2500 } as Record_]), { dir: 'pause', line: {}, ms: 2500 } as Record_, ...quiet(records).filter((record) => record.dir === 'out' && record.line.type !== 'control_response')]);
    const current = start();
    current.send([{ kind: 'text', text: 'Hello' }]);
    await vi.waitFor(() => expect(current.untaken()).toEqual([]), { timeout: 10_000 });
    expect(current.queue('00000000-0000-4000-8000-00000000000a', [{ kind: 'text', text: 'Then fix the build' }], 'next')).toBe(true);
    await until(current, 'idle');
    expect(current.hold()).toBe('turn');
    await until(current, 'running');
    await until(current, 'idle');
    expect(current.hold()).toBeNull();
  });

  test('an idle report of the Engine after a turn says that it holds no Prompt', async () => {
    writeVariant((records) => beforeReply(records, [{ dir: 'pause', line: {}, ms: 2500 } as Record_]));
    const current = start();
    current.send([{ kind: 'text', text: 'Hello' }]);
    await vi.waitFor(() => expect(current.untaken()).toEqual([]), { timeout: 10_000 });
    current.queue('00000000-0000-4000-8000-00000000000b', [{ kind: 'text', text: 'Then fix the build' }], 'next');
    await until(current, 'idle');
    await vi.waitFor(() => expect(current.hold()).toBeNull());
  });

  test('a retired Engine that is idle at the reattach stops once the Engine tells its background tasks', async () => {
    attachRun(() => [snapshot([])]);
    const { engines, current } = attached('idle-session');

    await vi.waitFor(() => expect(current.hold()).toBeNull());
    expect(engines.sweep(Date.now(), new Set())).toEqual(['idle-session']);
    await exited(current);
  });
});

describe('launch changes and stops of a Session', () => {
  async function waitOf(current: Session): Promise<string> {
    await new Promise<void>((resolve) => {
      if (current.view().waits.length > 0) resolve();
      current.subscribe(() => {
        if (current.view().waits.length > 0) resolve();
      });
    });
    return current.view().waits[0]?.id ?? '';
  }

  test.each([
    [{ approve: 'ask' } as const, 'default'],
    [{ approve: 'auto' } as const, 'acceptEdits'],
  ])('an approved plan %j stores its mode in the launch options of the Session, so the next Engine keeps it', async (answer, mode) => {
    writeVariant((records) => beforeReply(records, permissionRequest('ExitPlanMode', { plan: 'Fix the parser.' })));
    const changes: unknown[] = [];
    const current = start(undefined, undefined, undefined, { onLaunchChange: (_sessionId, change) => void changes.push(change) });
    current.send([{ kind: 'text', text: 'Make a plan.' }]);

    current.answer(await waitOf(current), answer);

    await expect.poll(() => changes).toEqual([{ permissionMode: mode }]);
  });

  test('a grant for this Session with a mode and a folder stores both in the launch options of the Session', async () => {
    const suggestions = [
      { type: 'setMode', mode: 'acceptEdits', destination: 'session' },
      { type: 'addDirectories', directories: ['C:\shared'], destination: 'session' },
    ];
    writeVariant((records) =>
      beforeReply(records, [
        out({ type: 'control_request', request_id: 'perm-1', request: { subtype: 'can_use_tool', tool_name: 'Edit', input: { file_path: 'C:\shared\a.ts' }, tool_use_id: 'toolu_1', permission_suggestions: suggestions } }),
        { dir: 'in', line: { type: 'control_response' } },
      ]),
    );
    const changes: unknown[] = [];
    const current = start(undefined, { additionalDirectories: ['C:\docs'] }, undefined, { onLaunchChange: (_sessionId, change) => void changes.push(change) });
    current.send([{ kind: 'text', text: 'Edit it.' }]);

    current.answer(await waitOf(current), 'session');

    await expect.poll(() => changes).toEqual([{ permissionMode: 'acceptEdits' }, { additionalDirectories: ['C:\docs', 'C:\shared'] }]);
  });

  test('a launch change while the Engine closes stops nothing', async () => {
    writeRun();
    const current = start();
    current.send([{ kind: 'text', text: 'Hello' }]);
    await until(current, 'idle');

    const closing = current.close();
    current.change({ model: 'sonnet', effort: 'high', permissionMode: 'default', additionalDirectories: ['C:\shared'] });
    current.mode('plan');
    await closing;
    await new Promise((resolve) => setTimeout(resolve, 300));
  });

  test('a Prompt that a stop kept from the Engine comes back from untaken', async () => {
    writeRun((record) => {
      const response = (record.line.response as { response?: { account?: unknown } } | undefined)?.response;
      if (response?.account !== undefined) response.account = { apiKeySource: 'ANTHROPIC_API_KEY' };
      return record;
    });
    const current = start();
    const parts = [{ kind: 'text' as const, text: 'Hello' }];

    current.send(parts);
    await until(current, 'stopped');

    expect(current.untaken()).toEqual(parts);
  });
});

describe('stops that you ask for', () => {
  test('with tool calls side by side, a queued Prompt counts as read only when the last one of them ends, or when the next message of Claude comes', async () => {
    const call = (id: string, message = 'msg_1'): Record_ => out({ type: 'assistant', parent_tool_use_id: null, message: { id: message, role: 'assistant', content: [{ type: 'tool_use', id, name: 'Bash', input: { command: 'npm test' } }] } });
    const done = (id: string): Record_ => out({ type: 'user', parent_tool_use_id: null, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: 'ok' }] } });
    writeVariant((records) => beforeReply(records, [call('toolu_1'), call('toolu_2'), done('toolu_1'), done('toolu_2'), call('toolu_dropped', 'msg_2'), call('toolu_3', 'msg_3'), done('toolu_3')]));
    const edges: string[] = [];
    const current = start(undefined, undefined, undefined, { onTurnEdge: (_sessionId, edge) => void edges.push(edge) });

    current.send([{ kind: 'text', text: 'Hello' }]);
    await until(current, 'idle');

    expect(edges).toEqual(['tools', 'tools', 'tools', 'end']);
  });

  test('a stop that you ask for during a turn ends its turn record, so a restart does not continue it as a cut-off, and a shutdown close keeps it', async () => {
    writeVariant((records) => beforeReply(records, permissionRequest('Bash', { command: 'npm test' })));
    const records = createTurnRecords(store.db);
    const asked = start(undefined, undefined, undefined, { records });
    asked.send([{ kind: 'text', text: 'Run the tests.' }]);
    await new Promise<void>((resolve) => asked.subscribe(() => asked.view().waits.length > 0 && resolve()));
    expect(records.open().map((turn) => turn.sessionId)).toEqual([asked.id]);

    await asked.close(true);

    expect(records.open()).toEqual([]);
    writeVariant((records) => beforeReply(records, permissionRequest('Bash', { command: 'npm test' })));
    const kept = start(undefined, undefined, undefined, { records });
    kept.send([{ kind: 'text', text: 'Run the tests.' }]);
    await new Promise<void>((resolve) => kept.subscribe(() => kept.view().waits.length > 0 && resolve()));
    await kept.close();
    expect(records.open().map((turn) => turn.sessionId)).toEqual([kept.id]);
  });
});

describe('background tasks on the fake Engine', () => {
  test('the tasks come from background_tasks_changed and the task messages, with their recorded start times; Stop and the live output reach the Engine', async () => {
    writeVariant((records) => [
      ...records,
      out({ type: 'system', subtype: 'task_started', task_id: 'sh1', description: 'npm run dev', task_type: 'local_bash' }),
      out({ type: 'system', subtype: 'task_started', task_id: 'ag1', description: 'Review the diff', task_type: 'local_agent', subagent_type: 'reviewer' }),
      out({ type: 'system', subtype: 'task_started', task_id: 'ag2', description: 'Check the tests', task_type: 'local_agent' }),
      out({ type: 'system', subtype: 'background_tasks_changed', tasks: [{ task_id: 'sh1', task_type: 'local_bash', description: 'npm run dev' }, { task_id: 'ag1', task_type: 'local_agent', description: 'Review the diff' }] }),
      out({ type: 'system', subtype: 'task_progress', task_id: 'ag1', description: 'Review the diff', usage: { total_tokens: 10, tool_uses: 2, duration_ms: 3000 }, last_tool_name: 'Read', summary: 'Reading the files' }),
      out({ type: 'system', subtype: 'task_notification', task_id: 'ag2', status: 'completed', output_file: 'C:\\out\\ag2.txt', summary: 'All tests pass', usage: { total_tokens: 10, tool_uses: 1, duration_ms: 4000 } }),
    ]);
    fs.writeFileSync(path.join(claudeDir, 'fake-task-output.json'), JSON.stringify({ output: `${'x'.repeat(9000)}the end` }));
    const starts = new Map<string, number>([['sh1', 1000]]);
    const current = start(undefined, undefined, undefined, { taskStart: (_sessionId, taskId) => starts.get(taskId) ?? (starts.set(taskId, 2000), 2000) });
    current.send([{ kind: 'text', text: 'Hello' }]);
    await vi.waitFor(() => expect(current.tasks()?.finished).toHaveLength(1), { timeout: 10000 });

    expect(current.tasks()).toEqual({
      running: [
        { id: 'sh1', kind: 'shell', name: 'npm run dev', startedAt: 1000, lastTool: null, summary: null },
        { id: 'ag1', kind: 'agent', name: 'Review the diff', startedAt: 2000, lastTool: 'Read', summary: 'Reading the files' },
      ],
      finished: [{ id: 'ag2', name: 'Check the tests', status: 'completed', summary: 'All tests pass', durationMs: 4000, outputFile: 'C:\\out\\ag2.txt' }],
    });
    await current.stopTask('sh1');
    const text = await current.taskOutput('sh1');
    expect(text.length).toBe(8192);
    expect(text.endsWith('the end')).toBe(true);
    const sent = fs.readFileSync(path.join(claudeDir, 'fake-engine-input.jsonl'), 'utf8');
    expect(sent).toContain('"subtype":"stop_task","task_id":"sh1"');
  });
});

describe('turns that the Engine starts by itself', () => {
  test('a reply that the Engine starts after the turn end, as for a task report, is a turn: Running, held by a Quit, recorded, a Prompt waits in the Queue, and Stop reaches the Engine', async () => {
    writeVariant((records) => {
      const reply = records.filter((record) => record.dir === 'out' && (record.line.type === 'stream_event' || record.line.type === 'assistant' || record.line.type === 'result'));
      return [...records, { dir: 'pause', line: {}, ms: 300 }, ...reply.slice(0, 1), { dir: 'hold', line: {} }, ...reply.slice(1)];
    });
    const states = statesFor();
    const turnRecords = createTurnRecords(store.db);
    const current = start(states, undefined, undefined, { records: turnRecords });
    current.send([{ kind: 'text', text: 'Hello' }]);
    await until(current, 'idle');

    await until(current, 'running');
    expect(states.state(current.id).state).toBe('running');
    expect(current.hold()).toBe('turn');
    expect(turnRecords.open().map((turn) => turn.sessionId)).toEqual([current.id]);
    expect(current.send([{ kind: 'text', text: 'Next' }])).toBe(false);
    current.interrupt();
    await until(current, 'idle');

    expect(states.state(current.id).state).toBe('idle');
    expect(turnRecords.open()).toEqual([]);
    expect(fs.readFileSync(path.join(claudeDir, 'fake-engine-input.jsonl'), 'utf8')).toContain('"subtype":"interrupt"');
  });

  test('a Stop that the Engine does not answer in time tells you one time, and a Stop that ends the turn does not', async () => {
    writeVariant((records) => beforeReply(records, [{ dir: 'pause', line: {}, ms: 1500 } as Record_]));
    const stuck: string[] = [];
    const current = start(undefined, undefined, undefined, { onStuck: (sessionId) => void stuck.push(sessionId), stuckMs: 200 });
    let ready = false;
    current.subscribe((event) => event.type === 'ready' && (ready = true));
    current.send([{ kind: 'text', text: 'Hello' }]);
    await expect.poll(() => ready, { timeout: 10000 }).toBe(true);

    current.interrupt();
    await expect.poll(() => stuck).toEqual([current.id]);
    await until(current, 'idle');

    writeRun();
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(stuck).toEqual([current.id]);
  });

  test('a Stop before the Engine is ready keeps the Prompt from the Engine: the turn ends, its record ends, and the Prompt is untaken', async () => {
    writeVariant((records) => [records[0] as Record_, { dir: 'pause', line: {}, ms: 1500 }, ...records.slice(1)]);
    const turnRecords = createTurnRecords(store.db);
    const current = start(undefined, undefined, undefined, { records: turnRecords });
    const parts = [{ kind: 'text' as const, text: 'Hello' }];
    current.send(parts);
    let given: unknown[] = [];
    current.subscribe(() => {
      if (current.view().state === 'idle') given = current.untaken();
    });

    current.interrupt();

    expect(current.view().state).toBe('idle');
    expect(given).toEqual(parts);
    expect(turnRecords.open()).toEqual([]);
    await expect.poll(() => fs.existsSync(path.join(claudeDir, 'fake-engine-input.jsonl')) && fs.readFileSync(path.join(claudeDir, 'fake-engine-input.jsonl'), 'utf8').includes('"subtype":"initialize"'), { timeout: 10000 }).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 2000));
    expect(fs.readFileSync(path.join(claudeDir, 'fake-engine-input.jsonl'), 'utf8')).not.toContain('"type":"user"');
  });

  test('a Prompt that a Stop before the Engine is ready gave back is not untaken after the next turn, so it does not come back into the draft again', async () => {
    writeVariant((records) => [records[0] as Record_, { dir: 'pause', line: {}, ms: 1500 }, ...records.slice(1)]);
    const current = start();
    current.send([{ kind: 'text', text: 'Hello' }]);
    current.interrupt();

    expect(current.send([{ kind: 'text', text: 'Next' }])).toBe(true);
    await until(current, 'idle');

    expect(current.untaken()).toEqual([]);
  });
});

describe('Sessions whose Engine is gone', () => {
  test('a Prompt that the side store cannot record, as on a full disk, does not leave the Session Running', () => {
    writeRun();
    const full = (): never => {
      throw new Error('database or disk is full');
    };
    const current = start(undefined, undefined, undefined, { records: { ...sessionHooks().records, start: full } });

    expect(() => current.send([{ kind: 'text', text: 'Hello' }])).toThrow('disk is full');
    expect(current.view().state).toBe('new')
    expect(spawned).toEqual([]);
  });

  test('a closed Session takes no Prompt', async () => {
    writeRun();
    const current = start();
    current.send([{ kind: 'text', text: 'Hello' }]);
    await until(current, 'idle');
    await current.close();

    expect(current.send([{ kind: 'text', text: 'Again' }])).toBe(false);
  });

  test.each([
    ['ends with no error', (child: ChildProcess) => void child.stdin?.end()],
    ['crashes', (child: ChildProcess) => void child.kill()],
  ])('an Engine that %s while the Session is idle is gone as after an idle stop: no stop and no error, and no Prompt goes to a dead Engine', async (_kind, end) => {
    writeRun();
    const gone: string[] = [];
    const stopped: string[] = [];
    const current = start(undefined, undefined, undefined, { onGone: (sessionId) => void gone.push(sessionId), states: () => ({ ...sessionHooks().states(''), stopped: (kind) => void stopped.push(kind) }) });
    current.send([{ kind: 'text', text: 'Hello' }]);
    await until(current, 'idle');

    end(children[0] as ChildProcess);

    await expect.poll(() => gone).toEqual([current.id]);
    expect(current.view()).toMatchObject({ state: 'idle', stopReason: null });
    expect(stopped).toEqual([]);
    expect(current.send([{ kind: 'text', text: 'Again' }])).toBe(false);
  });

  test('an Engine that crashes during a turn with a background task leaves no busy Session, so a Full restart does not wait for it', async () => {
    writeVariant((records) => beforeReply(records, [out({ type: 'system', subtype: 'background_tasks_changed', tasks: [{ task_id: 'sh1', task_type: 'local_bash', description: 'npm run dev' }] }), { dir: 'hold', line: {} }]));
    const current = start();
    current.send([{ kind: 'text', text: 'Hello' }]);
    await vi.waitFor(() => expect(current.tasks()?.running).toHaveLength(1), { timeout: 10000 });

    (children[0] as ChildProcess).kill();
    await until(current, 'stopped');

    expect(current.busy()).toBe(false);
    expect(current.hold()).toBe(null);
  });
  test('an Engine that crashes while the Session is idle and a background task runs says so as an Error, and leaves no busy Session', async () => {
    writeVariant((records) => [...records, out({ type: 'system', subtype: 'background_tasks_changed', tasks: [{ task_id: 'sh1', task_type: 'local_bash', description: 'npm run dev' }] }), { dir: 'hold', line: {} }]);
    const states = statesFor();
    const current = start(states);
    current.send([{ kind: 'text', text: 'Hello' }]);
    await until(current, 'idle');
    await vi.waitFor(() => expect(current.tasks()?.running).toHaveLength(1), { timeout: 10000 });

    (children[0] as ChildProcess).kill();
    await until(current, 'stopped');

    expect(current.view().stopReason).toBe('Claude Code stopped while a background task ran, so the task stopped too. Your next Prompt starts it again.');
    expect(states.state(current.id)).toMatchObject({ state: 'needs-you', needs: { kind: 'error' }, tasks: false, busy: false });
  });

  test('a stop that you ask for during a turn ends the Running state, and after the stop the state comes from the registry again', async () => {
    writeVariant((records) => beforeReply(records, [{ dir: 'hold', line: {} }]));
    let processes: RegistryProcess[] = [];
    const registryListeners = new Set<(processes: readonly RegistryProcess[]) => void>();
    const states = openSessionStates({ transcripts: noWatcher, sessions: { ready: Promise.resolve(), list: () => [] }, registry: { processes: () => processes, subscribe: (listener) => (registryListeners.add(listener), () => registryListeners.delete(listener)) } });
    await states.ready;
    const current = start(states);
    current.send([{ kind: 'text', text: 'Hello' }]);
    await stateUntil(states, current, (state) => state.state === 'running');

    await current.close(true);

    expect(states.state(current.id).state).toBe('idle');
    processes = [{ pid: 783, procStart: '5', sessionId: current.id, kind: 'interactive', entrypoint: 'cli', status: 'busy', waitingFor: null, statusUpdatedAt: null }];
    for (const listener of registryListeners) listener(processes);
    expect(states.state(current.id).state).toBe('running');
    await expect.poll(() => children[0]?.exitCode !== null || children[0]?.signalCode !== null).toBe(true);
  });
});

describe('Remote Control from the phone on the fake Engine', () => {
  test('a Prompt from the phone while the Session is idle is a Turn of its own: Running, the reply streams, the turn ends, and the transcript reads it as a Prompt that the Harness did not send', async () => {
    writeVariant((records) => {
      const stream = records.filter((record) => record.dir === 'out' && (record.line.type === 'stream_event' || record.line.type === 'assistant'));
      const reply = records.find((record) => record.dir === 'transcript' && record.line.type === 'assistant') as Record_;
      const end = records.find((record) => record.dir === 'out' && record.line.type === 'result') as Record_;
      const phone = { dir: 'transcript' as const, line: { parentUuid: '7b2b43da-0000-4000-8000-000000000001', isSidechain: false, type: 'user', uuid: 'f0e00000-0000-4000-8000-000000000001', timestamp: '', sessionId: '', cwd: '', entrypoint: 'sdk-ts', origin: { kind: 'human' }, message: { role: 'user', content: 'Run the tests.' } } };
      const answer = { dir: 'transcript' as const, line: { ...reply.line, uuid: 'f0e00000-0000-4000-8000-000000000002', parentUuid: phone.line.uuid, message: { ...(reply.line.message as Record<string, unknown>), id: 'msg_phone' } } };
      return [...records, { dir: 'pause', line: {}, ms: 300 }, phone, ...stream.slice(0, 3), { dir: 'pause', line: {}, ms: 500 }, ...stream.slice(3), answer, end];
    });
    const states = statesFor();
    const finished: string[] = [];
    states.subscribe((event) => event.type === 'turn-finished' && finished.push(event.type));
    const current = start(states);
    current.send([{ kind: 'text', text: 'Hello' }]);
    await until(current, 'idle');

    await until(current, 'running');
    expect(states.state(current.id).state).toBe('running');
    await expect.poll(() => current.live()?.reply ?? '').not.toBe('');
    await until(current, 'idle');

    expect(finished).toHaveLength(2);
    expect(states.state(current.id)).toMatchObject({ state: 'idle', needs: null });
    const prompts = readFile(transcriptOf(current.id), { sentPrompts: new Set(sentPrompts.all()) }).lines.filter((line) => line.type === 'user' && line.kind === 'prompt');
    expect(prompts.map((line) => line.uuid)).toEqual([[...sentPrompts.all()][0], 'f0e00000-0000-4000-8000-000000000001']);
  });

  test.each([
    ['Bash', { command: 'npm test' }],
    ['AskUserQuestion', { questions: [{ question: 'Which file?', header: 'File', options: [] }] }],
  ])('a %s prompt that you answer on the phone closes in the Harness when the Engine takes it back, and the Turn goes on with no error', async (tool, input) => {
    writeVariant((records) =>
      beforeReply(records, [
        out({ type: 'control_request', request_id: 'perm-1', request: { subtype: 'can_use_tool', tool_name: tool, input, tool_use_id: 'toolu_1' } }),
        { dir: 'pause', line: {}, ms: 300 } as Record_,
        out({ type: 'control_cancel_request', request_id: 'perm-1' }),
      ]),
    );
    const states = statesFor();
    const current = start(states);
    current.send([{ kind: 'text', text: 'Hello' }]);
    await stateUntil(states, current, (state) => state.state === 'needs-you');

    await until(current, 'idle');

    expect(current.view().waits).toEqual([]);
    expect(current.view().stopReason).toBeNull();
    expect(states.state(current.id)).toMatchObject({ state: 'idle', needs: null });
  });
});

test('an Engine that ends after it lost lines of the transcript on a full drive says so, also after its last reply', async () => {
  writeVariant((records) => [...records, out({ type: 'system', subtype: 'session_writes_lost', error_code: 'ENOSPC', lost: ['transcript'], uuid: 'w-1', session_id: '' }), { dir: 'exit', line: {} }]);
  const lost: Array<[string, boolean]> = [];
  const current = start(undefined, undefined, undefined, { onWritesLost: (sessionId, transcript) => lost.push([sessionId, transcript]) });

  current.send([{ kind: 'text', text: 'Hello' }]);

  await expect.poll(() => lost).toEqual([[current.id, true]]);
});
