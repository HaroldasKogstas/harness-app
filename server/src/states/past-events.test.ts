import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { readPastEvents } from './past-events.ts';

const at = (minute: number): string => new Date(Date.UTC(2026, 10, 1, 12, minute)).toISOString();
const since = Date.parse(at(10));

let projects: string;

beforeEach(() => {
  projects = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'harness-past-')), 'projects');
  fs.mkdirSync(path.join(projects, 'C--work-demo'), { recursive: true });
});

afterEach(() => fs.rmSync(path.dirname(projects), { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }));

function write(sessionId: string, lines: ReadonlyArray<Record<string, unknown>>, mtime = new Date()): void {
  const file = path.join(projects, 'C--work-demo', `${sessionId}.jsonl`);
  fs.writeFileSync(file, lines.map((line) => `${JSON.stringify(line)}\n`).join(''));
  fs.utimesSync(file, mtime, mtime);
}

const prompt = (uuid: string, minute: number, extra: Record<string, unknown> = { origin: { kind: 'human' }, promptSource: 'typed' }) => ({ type: 'user', uuid, parentUuid: null, timestamp: at(minute), message: { role: 'user', content: `Prompt ${uuid}` }, ...extra });
const reply = (uuid: string, parentUuid: string, minute: number) => ({ type: 'assistant', uuid, parentUuid, timestamp: at(minute), message: { id: `m-${uuid}`, role: 'assistant', model: 'claude-opus-5-5', content: [{ type: 'text', text: `Reply ${uuid}` }], stop_reason: 'end_turn' } });

test('the past events of all transcripts since a time come from a worker thread, with their real times and line keys, and a Harness Prompt counts by the sent Prompts', async () => {
  write('s1', [prompt('p1', 5), reply('r1', 'p1', 6), prompt('p2', 11), reply('r2', 'p2', 12)]);
  write('s2', [prompt('q1', 20, { entrypoint: 'sdk-ts' }), reply('t1', 'q1', 21)]);
  write('s3', [prompt('o1', 30), reply('o2', 'o1', 31)], new Date(since - 60_000));

  const events = await readPastEvents(projects, since, ['q1']);

  expect(events.map((event) => [event.sessionId, event.type, 'key' in event ? event.key : null, event.at])).toEqual([
    ['s1', 'prompt', 'p2', Date.parse(at(11))],
    ['s1', 'finished', 'r2', Date.parse(at(12))],
    ['s2', 'prompt', 'q1', Date.parse(at(20))],
    ['s2', 'finished', 't1', Date.parse(at(21))],
  ]);
  expect(events[1]).toMatchObject({ text: 'Reply r2', start: 'prompt' });
});
