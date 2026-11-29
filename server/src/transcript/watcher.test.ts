import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { TranscriptEvent } from '@harness/extension-api';
import { migrations } from '../migrations.ts';
import { createSentPrompts } from '../sent-prompts.ts';
import { openSideStore, type SideStore } from '../side-store.ts';
import { watchTranscripts, type TranscriptWatcher, type TranscriptWatcherOptions } from './watcher.ts';

const sessionId = '5e55a0f1-0000-4000-8000-000000000001';

let tmp: string;
let claudeFolder: string;
let projectDir: string;
let store: SideStore;
const running: TranscriptWatcher[] = [];

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-watcher-'));
  claudeFolder = path.join(tmp, 'claude');
  projectDir = path.join(claudeFolder, 'projects', 'C--work-demo');
  fs.mkdirSync(projectDir, { recursive: true });
  store = openSideStore(path.join(tmp, 'data'), migrations);
});

afterEach(async () => {
  vi.restoreAllMocks();
  await stop();
  store.close();
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 });
});

async function stop(): Promise<void> {
  for (const watcher of running.splice(0)) await watcher.close();
}

async function start(options: Partial<TranscriptWatcherOptions> = {}): Promise<TranscriptEvent[]> {
  const watcher = watchTranscripts({ claudeFolder, db: store.db, ...options });
  running.push(watcher);
  const events: TranscriptEvent[] = [];
  watcher.subscribe((event) => events.push(event));
  await watcher.ready;
  return events;
}

const prompt = (uuid: string, text: string): string =>
  `${JSON.stringify({ type: 'user', uuid, parentUuid: null, sessionId, message: { role: 'user', content: text }, origin: { kind: 'human' } })}\n`;

const transcript = (id = sessionId): string => path.join(projectDir, `${id}.jsonl`);

test('the first start gives no events for old lines, and a whole line that a Session appends then reaches the subscribers as a line event', async () => {
  fs.writeFileSync(transcript(), prompt('p1', 'Before the start'));
  const events = await start();

  fs.appendFileSync(transcript(), prompt('p2', 'After the start'));

  await vi.waitFor(() =>
    expect(events).toEqual([
      expect.objectContaining({
        type: 'lines',
        file: { path: transcript(), kind: 'transcript', projectFolder: 'C--work-demo', sessionId },
        lines: [expect.objectContaining({ uuid: 'p2', kind: 'prompt', content: 'After the start' })],
      }),
    ]),
  );
});

const linesOf = (events: TranscriptEvent[]): Array<{ from: number; to: number; uuids: string[] }> =>
  events.flatMap((event) => (event.type === 'lines' ? [{ from: event.from, to: event.to, uuids: event.lines.map((line) => line.uuid) }] : []));

test('a projects folder that does not exist at the start is watched as soon as it comes, so the first transcript in it reaches the subscribers', async () => {
  fs.rmSync(path.join(claudeFolder, 'projects'), { recursive: true });
  const events = await start();
  fs.mkdirSync(projectDir, { recursive: true });
  fs.writeFileSync(transcript(), prompt('p1', 'The first line'));
  fs.appendFileSync(transcript(), prompt('p2', 'The second line'));
  await vi.waitFor(() => expect(linesOf(events).length).toBeGreaterThan(0), { timeout: 3000 });
});

test('a Claude folder that does not exist at the start is watched as soon as it comes, and so is its projects folder', async () => {
  fs.rmSync(claudeFolder, { recursive: true });
  const events = await start();
  fs.mkdirSync(claudeFolder);
  await new Promise((resolve) => setTimeout(resolve, 200));
  fs.mkdirSync(projectDir, { recursive: true });
  fs.writeFileSync(transcript(), prompt('p1', 'The first line'));
  fs.appendFileSync(transcript(), prompt('p2', 'The second line'));
  await vi.waitFor(() => expect(linesOf(events).length).toBeGreaterThan(0), { timeout: 3000 });
});

test('a new line reaches the subscribers in less than 1 s', async () => {
  fs.writeFileSync(transcript(), prompt('p1', 'Hello'));
  const events = await start();

  const appended = performance.now();
  fs.appendFileSync(transcript(), prompt('p2', 'Timed'));
  await vi.waitFor(() => expect(linesOf(events)).toHaveLength(1), { timeout: 2000, interval: 5 });

  expect(performance.now() - appended).toBeLessThan(1000);
});

test('a large append arrives whole, in order, and in consecutive line events, also with a line that is larger than one read', async () => {
  const head = prompt('p1', 'Hello');
  fs.writeFileSync(transcript(), head);
  const events = await start();
  const huge = prompt('huge', 'x'.repeat(5 * 1024 * 1024));
  const many = Array.from({ length: 6000 }, (_, i) => prompt(`m${i}`, `Line ${i} ${'y'.repeat(1000)}`));

  fs.appendFileSync(transcript(), [prompt('p2', 'Before'), huge, ...many].join(''));

  const size = fs.statSync(transcript()).size;
  await vi.waitFor(() => expect(linesOf(events).at(-1)?.to).toBe(size), { timeout: 5000 });
  const reads = linesOf(events);
  expect(reads.flatMap((read) => read.uuids)).toEqual(['p2', 'huge', ...many.map((_, i) => `m${i}`)]);
  expect(reads.map((read) => read.from)).toEqual([head.length, ...reads.slice(0, -1).map((read) => read.to)]);
});

test('reads only the new bytes and only whole lines, so a line with no newline yet waits for the next read', async () => {
  const first = prompt('p1', 'First');
  fs.writeFileSync(transcript(), first);
  const events = await start();
  const second = prompt('p2', 'Second');
  const third = prompt('p3', 'Third');

  fs.appendFileSync(transcript(), second + third.slice(0, 20));
  await vi.waitFor(() => expect(linesOf(events)).toHaveLength(1));
  await new Promise((resolve) => setTimeout(resolve, 300));
  fs.appendFileSync(transcript(), third.slice(20));

  const end = first.length + second.length;
  await vi.waitFor(() =>
    expect(linesOf(events)).toEqual([
      { from: first.length, to: end, uuids: ['p2'] },
      { from: end, to: end + third.length, uuids: ['p3'] },
    ]),
  );
});

test('at the first start, a long last line with no newline yet comes whole when its end comes', async () => {
  const first = prompt('p1', 'First');
  const long = prompt('p2', 'z'.repeat(200 * 1024));
  fs.writeFileSync(transcript(), first + long.slice(0, -10));
  const events = await start();

  fs.appendFileSync(transcript(), long.slice(-10));

  await vi.waitFor(() => expect(linesOf(events)).toEqual([{ from: first.length, to: first.length + long.length, uuids: ['p2'] }]));
});

test('a Prompt that the engine server sent comes as a Prompt in the line event of its transcript', async () => {
  const sentPrompts = createSentPrompts(store.db);
  sentPrompts.record(other, 's1');
  const events = await start({ sentPrompts });
  const sdkLine = (uuid: string): string =>
    `${JSON.stringify({ type: 'user', uuid, parentUuid: null, sessionId, entrypoint: 'sdk-ts', promptSource: 'sdk', message: { role: 'user', content: 'From the Harness' } })}\n`;

  fs.writeFileSync(transcript(other), sdkLine('s1') + sdkLine('s2'));

  await vi.waitFor(() =>
    expect(events.flatMap((event) => (event.type === 'lines' ? event.lines.map((line) => [line.uuid, line.kind]) : []))).toEqual([
      ['s1', 'prompt'],
      ['s2', 'user'],
    ]),
  );
});

test('reads a transcript again in full when it gets shorter', async () => {
  fs.writeFileSync(transcript(), prompt('p1', 'A long first Prompt') + prompt('p2', 'A long second Prompt'));
  const events = await start();

  const shorter = prompt('n1', 'New') + prompt('n2', 'Lines');
  fs.writeFileSync(transcript(), shorter);

  await vi.waitFor(() => expect(linesOf(events)).toEqual([{ from: 0, to: shorter.length, uuids: ['n1', 'n2'] }]));
});

const rel = (file: string): string => path.relative(claudeFolder, file);

const summary = (events: TranscriptEvent[]): string[] =>
  events.map((event) => `${event.type} ${rel(event.file.path)}${event.type === 'lines' ? ` ${event.from} ${event.lines.map((line) => line.uuid).join(',')}` : ''}`);

const other = '5e55a0f1-0000-4000-8000-000000000002';
const third = '5e55a0f1-0000-4000-8000-000000000003';
const paused = (): { close(): void } => ({ close() {} });

test('a new transcript gives an added event and then all its lines', async () => {
  const events = await start();

  fs.writeFileSync(transcript(other), prompt('p1', 'Hello') + prompt('p2', 'Again'));

  await vi.waitFor(() => expect(summary(events)).toEqual([`added ${rel(transcript(other))}`, `lines ${rel(transcript(other))} 0 p1,p2`]));
});

test('a transcript that goes away gives a gone event, and when it comes back it gives an added event and all its lines again', async () => {
  fs.writeFileSync(transcript(), prompt('p1', 'Hello'));
  const bin = path.join(tmp, 'bin');
  fs.mkdirSync(bin);
  const events = await start();

  fs.renameSync(transcript(), path.join(bin, `${sessionId}.jsonl`));
  await vi.waitFor(() => expect(summary(events)).toEqual([`gone ${rel(transcript())}`]));
  fs.renameSync(path.join(bin, `${sessionId}.jsonl`), transcript());

  await vi.waitFor(() =>
    expect(summary(events)).toEqual([`gone ${rel(transcript())}`, `added ${rel(transcript())}`, `lines ${rel(transcript())} 0 p1`]),
  );
});

test('the stat pass finds the changes that the watcher missed', async () => {
  const before = prompt('p1', 'Before');
  fs.writeFileSync(transcript(), before);
  fs.writeFileSync(transcript(other), prompt('o1', 'Other'));
  const events = await start({ watchTree: paused, statPassMs: 100 });

  fs.appendFileSync(transcript(), prompt('p2', 'Missed'));
  fs.writeFileSync(transcript(third), prompt('t1', 'New'));
  fs.rmSync(transcript(other));

  await vi.waitFor(() =>
    expect(summary(events).sort()).toEqual(
      [`lines ${rel(transcript())} ${before.length} p2`, `added ${rel(transcript(third))}`, `lines ${rel(transcript(third))} 0 t1`, `gone ${rel(transcript(other))}`].sort(),
    ),
  );
});

test('a read that Windows refuses for a moment comes again at the next stat pass, also when the file does not grow', async () => {
  const before = prompt('p1', 'Before');
  fs.writeFileSync(transcript(), before);
  const events = await start({ watchTree: paused, statPassMs: 100 });
  const open = fsp.open;
  let refused = 0;
  vi.spyOn(fsp, 'open').mockImplementation(async (target, flags, mode) => {
    if (target === transcript() && refused++ === 0) throw Object.assign(new Error('busy'), { code: 'EBUSY' });
    return open(target, flags, mode);
  });

  fs.appendFileSync(transcript(), prompt('p2', 'Refused once'));

  await vi.waitFor(() => expect(linesOf(events)).toEqual([{ from: before.length, to: fs.statSync(transcript()).size, uuids: ['p2'] }]), { timeout: 3000 });
  expect(refused).toBeGreaterThan(1);
});

test('the stat pass lists and stats the files with no sync call', async () => {
  fs.writeFileSync(transcript(), prompt('p1', 'Before'));
  const events = await start({ watchTree: paused, statPassMs: 100 });
  const readdirSync = vi.spyOn(fs, 'readdirSync');
  const statSync = vi.spyOn(fs, 'statSync');

  fs.appendFileSync(transcript(), prompt('p2', 'Found by the pass'));

  await vi.waitFor(() => expect(linesOf(events).map((event) => event.uuids)).toEqual([['p2']]));
  expect(readdirSync).not.toHaveBeenCalled();
  expect(statSync).not.toHaveBeenCalled();
});

test('a folder that the stat pass cannot list keeps its files, and the pass still finds the other changes', async () => {
  const folder = path.join(projectDir, sessionId);
  const subagent = path.join(folder, 'subagents', 'agent-a1.jsonl');
  fs.mkdirSync(path.dirname(subagent), { recursive: true });
  fs.writeFileSync(subagent, prompt('s1', 'Task'));
  fs.writeFileSync(transcript(other), prompt('o1', 'Goes'));
  const user = os.userInfo().username;
  const events = await start({ watchTree: paused, statPassMs: 100 });
  execFileSync('icacls', [folder, '/deny', `${user}:(RD)`], { windowsHide: true });
  try {
    fs.rmSync(transcript(other));

    await vi.waitFor(() => expect(summary(events)).toEqual([`gone ${rel(transcript(other))}`]));
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(summary(events)).toEqual([`gone ${rel(transcript(other))}`]);
  } finally {
    execFileSync('icacls', [folder, '/remove:d', user], { windowsHide: true });
  }
});

test('when Windows reports that it dropped watcher events, a stat pass runs at once', async () => {
  let report: (event: string, name: string | null) => void = () => {};
  fs.writeFileSync(transcript(), prompt('p1', 'Hello'));
  const events = await start({
    watchTree: (_folder, onChange) => {
      report = onChange;
      return { close() {} };
    },
  });

  fs.appendFileSync(transcript(), prompt('p2', 'Dropped'));
  report('change', null);

  await vi.waitFor(() => expect(linesOf(events).map((event) => event.uuids)).toEqual([['p2']]));
});

test('with no projects folder at the start, the watcher starts when the folder comes', async () => {
  fs.rmSync(path.join(claudeFolder, 'projects'), { recursive: true });
  const events = await start({ statPassMs: 2000 });

  fs.mkdirSync(projectDir, { recursive: true });
  fs.writeFileSync(transcript(), prompt('p1', 'First'));
  await vi.waitFor(() => expect(summary(events)).toEqual([`added ${rel(transcript())}`, `lines ${rel(transcript())} 0 p1`]), { timeout: 5000 });
  fs.appendFileSync(transcript(), prompt('p2', 'Second'));

  await vi.waitFor(() => expect(linesOf(events).map((event) => event.uuids)).toEqual([['p1'], ['p2']]), { timeout: 1000 });
});

test('at each start, reads only the new lines of each transcript that changed while the Harness was off', async () => {
  const fourth = '5e55a0f1-0000-4000-8000-000000000004';
  const unchanged = '5e55a0f1-0000-4000-8000-000000000005';
  fs.writeFileSync(transcript(), prompt('p1', 'First'));
  fs.writeFileSync(transcript(other), prompt('o1', 'Goes while off'));
  fs.writeFileSync(transcript(third), prompt('t1', 'A long line that gets shorter while off'));
  fs.writeFileSync(transcript(unchanged), prompt('u1', 'Stays the same'));
  const live = await start();
  fs.appendFileSync(transcript(), prompt('p2', 'While on'));
  await vi.waitFor(() => expect(linesOf(live)).toHaveLength(1));
  await stop();
  const readTo = fs.statSync(transcript()).size;

  fs.appendFileSync(transcript(), prompt('p3', 'While off'));
  fs.rmSync(transcript(other));
  fs.writeFileSync(transcript(third), prompt('t2', 'Short'));
  fs.writeFileSync(transcript(fourth), prompt('f1', 'New while off'));
  const events = await start();

  expect(summary(events).sort()).toEqual(
    [
      `lines ${rel(transcript())} ${readTo} p3`,
      `gone ${rel(transcript(other))}`,
      `lines ${rel(transcript(third))} 0 t2`,
      `added ${rel(transcript(fourth))}`,
      `lines ${rel(transcript(fourth))} 0 f1`,
    ].sort(),
  );
});

test('after a first start with no transcripts, the next start reads the transcripts that came while the Harness was off', async () => {
  await start();
  await stop();

  fs.writeFileSync(transcript(), prompt('p1', 'Hello'));
  const events = await start();

  expect(summary(events)).toEqual([`added ${rel(transcript())}`, `lines ${rel(transcript())} 0 p1`]);
});

const reply = (uuid: string, parent: string, call: { id: string; name: string }): string =>
  `${JSON.stringify({ type: 'assistant', uuid, parentUuid: parent, sessionId, message: { id: `msg-${uuid}`, role: 'assistant', content: [{ type: 'tool_use', ...call, input: { file_path: 'C:\\work\\notes.md' } }] } })}\n`;

const result = (uuid: string, parent: string, toolUseId: string): string =>
  `${JSON.stringify({ type: 'user', uuid, parentUuid: parent, sessionId, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: toolUseId, content: 'Done' }] }, toolUseResult: { filePath: 'C:\\work\\notes.md', structuredPatch: [{ lines: ['+One line'] }] } })}\n`;

test('a tool result that comes after a restart still gets the name of its tool call, from the facts in the side store', async () => {
  fs.writeFileSync(transcript(), prompt('p1', 'Edit the notes'));
  const live = await start();
  fs.appendFileSync(transcript(), reply('r1', 'p1', { id: 'toolu_1', name: 'Edit' }));
  await vi.waitFor(() => expect(linesOf(live)).toHaveLength(1));
  await stop();

  fs.appendFileSync(transcript(), result('tr1', 'r1', 'toolu_1'));
  const events = await start();

  expect(events).toEqual([
    expect.objectContaining({
      type: 'lines',
      lines: [expect.objectContaining({ uuid: 'tr1', kind: 'tool-result', toolName: 'Edit', toolUseResult: expect.objectContaining({ structuredPatch: [{ lines: ['+One line'] }] }) })],
    }),
  ]);
});

test('covers the Session folder: Subagent files give line events, tool output files give added, changed, and gone events, and the memory folder gives none', async () => {
  fs.writeFileSync(transcript(), prompt('p1', 'Hello'));
  const events = await start();
  const subagents = path.join(projectDir, sessionId, 'subagents');
  const toolResults = path.join(projectDir, sessionId, 'tool-results');
  const subagent = path.join(subagents, 'agent-a1.jsonl');
  const output = path.join(toolResults, 'toolu_1.txt');
  const memory = path.join(projectDir, 'memory');

  fs.mkdirSync(subagents, { recursive: true });
  fs.writeFileSync(subagent, prompt('s1', 'Task for the Subagent'));
  await vi.waitFor(() => expect(summary(events)).toEqual([`added ${rel(subagent)}`, `lines ${rel(subagent)} 0 s1`]));
  expect(events[0]?.file).toEqual({ path: subagent, kind: 'subagent', projectFolder: 'C--work-demo', sessionId, agentId: 'a1' });

  fs.mkdirSync(toolResults);
  fs.writeFileSync(output, 'Large tool output');
  await vi.waitFor(() => expect(summary(events).slice(2)).toEqual([`added ${rel(output)}`]));
  expect(events[2]?.file).toEqual({ path: output, kind: 'tool-output', projectFolder: 'C--work-demo', sessionId });
  fs.appendFileSync(output, ', and more');
  await vi.waitFor(() => expect(summary(events).slice(3)).toEqual([`changed ${rel(output)}`]));
  fs.rmSync(output);
  await vi.waitFor(() => expect(summary(events).slice(4)).toEqual([`gone ${rel(output)}`]));

  fs.mkdirSync(memory);
  fs.writeFileSync(path.join(memory, 'MEMORY.md'), 'Auto memory');
  await new Promise((resolve) => setTimeout(resolve, 300));
  expect(events).toHaveLength(5);
});

test('a Session folder that goes away gives a gone event for each file in it, and when it comes back each file gives an added event', async () => {
  const folder = path.join(projectDir, sessionId);
  const subagent = path.join(folder, 'subagents', 'agent-a1.jsonl');
  const output = path.join(folder, 'tool-results', 'toolu_1.txt');
  fs.mkdirSync(path.dirname(subagent), { recursive: true });
  fs.mkdirSync(path.dirname(output));
  fs.writeFileSync(subagent, prompt('s1', 'Task'));
  fs.writeFileSync(output, 'Output');
  const bin = path.join(tmp, 'bin');
  fs.mkdirSync(bin);
  const events = await start();

  fs.renameSync(folder, path.join(bin, sessionId));
  await vi.waitFor(() => expect(summary(events).sort()).toEqual([`gone ${rel(output)}`, `gone ${rel(subagent)}`].sort()));
  fs.renameSync(path.join(bin, sessionId), folder);

  await vi.waitFor(() =>
    expect(summary(events).slice(2).sort()).toEqual([`added ${rel(output)}`, `added ${rel(subagent)}`, `lines ${rel(subagent)} 0 s1`].sort()),
  );
});

test('the side store keeps the read point of each file, never a copy of the transcript', async () => {
  fs.writeFileSync(transcript(), prompt('p1', 'Text of the first Prompt'));
  const live = await start();
  fs.appendFileSync(transcript(), prompt('p2', 'Text of the second Prompt'));
  await vi.waitFor(() => expect(linesOf(live)).toHaveLength(1));
  await stop();
  store.close();

  const files = fs.readdirSync(path.join(tmp, 'data')).filter((name) => name.startsWith('side-store.db'));
  expect(files.length).toBeGreaterThan(0);
  for (const name of files) expect(fs.readFileSync(path.join(tmp, 'data', name)).includes('Text of the')).toBe(false);
  store = openSideStore(path.join(tmp, 'data'), migrations);
});

test('a listener that throws stops no other listener: each listener gets each event', async () => {
  const watcher = watchTranscripts({ claudeFolder, db: store.db });
  running.push(watcher);
  watcher.subscribe(() => {
    throw new Error('A broken listener.');
  });
  const events: TranscriptEvent[] = [];
  watcher.subscribe((event) => events.push(event));
  await watcher.ready;

  fs.writeFileSync(transcript(), prompt('p1', 'Hello'));

  await vi.waitFor(() => expect(linesOf(events).flatMap((event) => event.uuids)).toEqual(['p1']));
});
