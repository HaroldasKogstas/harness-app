import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, test } from 'vitest';
import { defaultClaudeFolder } from '@harness/protocol/config';
import { readSession } from '../../server/src/transcript/reader.ts';
import { removeScratchSessions } from '../../tools/scratch-sessions.ts';
import { createTestInstance } from '../helpers/instance.ts';
import { promptNewSession } from '../helpers/new-session-prompt.ts';

type Line = Record<string, unknown>;
type RunRecord = { t?: number; dir: 'in' | 'out' | 'transcript'; line: Line };

function readLines<T>(file: string): T[] {
  return fs
    .readFileSync(file, 'utf8')
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => JSON.parse(line) as T);
}

function writeRun(claudeFolder: string, recording: string, target: string): string {
  const records = readLines<RunRecord>(recording);
  const init = records.find((r) => r.dir === 'out' && r.line.type === 'system' && r.line.subtype === 'init')?.line;
  const cwd = String(init?.cwd);
  const transcriptFile = path.join(claudeFolder, 'projects', cwd.replace(/[^a-zA-Z0-9]/g, '-'), `${String(init?.session_id)}.jsonl`);
  const transcript = readLines<Line>(transcriptFile);
  const firstAssistant = transcript.findIndex((line) => line.type === 'assistant');
  const split = firstAssistant < 0 ? transcript.length : firstAssistant;
  const toRecords = (lines: Line[]): RunRecord[] => lines.map((line) => ({ dir: 'transcript', line }));
  const afterPrompt = records.findIndex((r) => r.dir === 'in' && r.line.type === 'user') + 1;
  const beforeResult = records.findIndex((r) => r.dir === 'out' && r.line.type === 'result');
  const run = [
    ...records.slice(0, afterPrompt),
    ...toRecords(transcript.slice(0, split)),
    ...records.slice(afterPrompt, beforeResult),
    ...toRecords(transcript.slice(split)),
    ...records.slice(beforeResult),
  ];
  fs.writeFileSync(target, run.map((record) => JSON.stringify(record)).join('\n') + '\n');
  return transcriptFile;
}

test('one short Prompt to a new Session in a scratch Project gets a reply from the real Engine on the plan login', async () => {
  const claudeFolder = defaultClaudeFolder();
  const instance = await createTestInstance({ claudeFolder });
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-live-'));
  const recording = path.join(out, 'recording.jsonl');
  const scratchRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-live-skeleton-'));
  const project = path.join(scratchRoot, 'project');
  fs.mkdirSync(project);
  try {
    instance.build();
    instance.startHost({ HARNESS_RECORD_RUN: recording }, { engine: 'real' });
    const messages = await promptNewSession(await instance.serverPort(), instance.token(), project, 'Reply with the single word pong.');

    expect(messages.find((message) => message.type === 'engine' && message.engine?.state === 'stopped')).toBeUndefined();
    const run = path.join(out, 'run.jsonl');
    const transcript = writeRun(claudeFolder, recording, run);
    const sent = String(readLines<RunRecord>(recording).find((record) => record.dir === 'in' && record.line.type === 'user')?.line.uuid);
    const model = await readSession(transcript, { sentPrompts: new Set([sent]) });
    expect(model.lines.filter((line) => line.kind === 'prompt').map((line) => line.uuid)).toEqual([sent]);
    const reply = model.lines.flatMap((line) => (line.kind === 'reply' && Array.isArray(line.content) ? line.content.flatMap((block) => (block.type === 'text' && typeof block.text === 'string' ? [block.text] : [])) : [])).join('');
    expect(reply.toLowerCase()).toContain('pong');
    const kept = path.join(out, 'transcript.jsonl');
    fs.copyFileSync(transcript, kept);
    process.stdout.write(`Reply: ${reply}\nTranscript: ${kept}\nRecorded run: ${run}\n`);
  } finally {
    await instance.quit();
    const root = path.dirname(instance.dataDir);
    instance.dispose();
    removeScratchSessions(claudeFolder, root, [path.join(root, 'temp', 'harness-scratch'), path.join(instance.dataDir, 'tmp', 'usage')]);
    removeScratchSessions(claudeFolder, scratchRoot, [project]);
    fs.rmSync(scratchRoot, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
});
