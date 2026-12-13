import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import type { ChatQuestion, ChatTurn } from '@harness/protocol/chat';
import { readSession } from '../transcript/reader.ts';
import { chatOf } from './model.ts';

type Line = Record<string, unknown>;

let tmp: string;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-ask-'));
});

afterEach(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

const at = (second: number): string => new Date(Date.UTC(2026, 9, 2, 12, 40, 0) + second * 1000).toISOString();

const base = (uuid: string, parentUuid: string | null, second: number, extra: Line): Line => ({ parentUuid, isSidechain: false, uuid, timestamp: at(second), entrypoint: 'sdk-ts', cwd: 'C:\\work\\demo', version: '2.1.346', ...extra });

const prompt = (uuid: string): Line => base(uuid, null, 0, { type: 'user', message: { role: 'user', content: 'Fix the build' }, origin: { kind: 'human' }, promptSource: 'typed' });

const ask = (uuid: string, parent: string, id: string, questions: Line[]): Line =>
  base(uuid, parent, 2, { type: 'assistant', message: { id: `msg_${uuid}`, role: 'assistant', model: 'claude-opus-5-5', content: [{ type: 'tool_use', id, name: 'AskUserQuestion', input: { questions } }], stop_reason: 'tool_use', usage: { input_tokens: 5, output_tokens: 3 } } });

const answer = (uuid: string, parent: string, id: string, content: string, meta: unknown, error = false): Line =>
  base(uuid, parent, 9, { type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content, is_error: error }] }, ...(meta === undefined ? {} : { toolUseResult: meta }) });

const done = (uuid: string, parent: string): Line =>
  base(uuid, parent, 12, { type: 'assistant', message: { id: `msg_${uuid}`, role: 'assistant', model: 'claude-opus-5-5', content: [{ type: 'text', text: 'Done.' }], stop_reason: 'end_turn', usage: { input_tokens: 5, output_tokens: 2 } } });

const options = (...labels: string[]): Line[] => labels.map((label) => ({ label, description: `About ${label}` }));

const library: Line = { question: 'Which library?', header: 'Library', multiSelect: false, options: options('dayjs', 'Luxon', 'date-fns') };
const checks: Line = { question: 'Which checks run?', header: 'Checks', multiSelect: true, options: options('Lint, fast', 'Types', 'Tests') };

async function questionOfLines(lines: readonly Line[], live = true): Promise<{ question: ChatQuestion; turn: ChatTurn }> {
  const file = path.join(tmp, 'c4a7e000-0000-4000-8000-000000000002.jsonl');
  fs.writeFileSync(file, lines.map((line) => `${JSON.stringify(line)}\n`).join(''));
  const turn = chatOf(await readSession(file), [], live).rows.find((row): row is ChatTurn => row.kind === 'turn');
  const question = turn?.work.find((item): item is ChatQuestion => item.kind === 'question');
  if (turn === undefined || question === undefined) throw new Error('no question');
  return { question, turn };
}

test('an answered question with one option is a question item, not a tool call, with the time of the call', async () => {
  const meta = { questions: [library], answers: { 'Which library?': 'dayjs' } };
  const { question, turn } = await questionOfLines([prompt('p1'), ask('a1', 'p1', 'toolu_1', [library]), answer('r1', 'a1', 'toolu_1', 'The user answered: "Which library?"="dayjs". Read the answers carefully.', meta), done('a2', 'r1')]);
  expect(turn.work.map((item) => item.kind)).toEqual(['question']);
  expect(turn.counts.tools).toBe(0);
  expect(question).toEqual({
    kind: 'question',
    id: 'toolu_1',
    time: at(2),
    state: 'answered',
    note: null,
    questions: [{ header: 'Library', question: 'Which library?', multiSelect: false, options: options('dayjs', 'Luxon', 'date-fns'), answer: { picked: ['dayjs'], text: null, note: null } }],
  });
});

test('two questions in one call: more options of a multi-select answer (a label can hold a comma), and a free text answer with a note', async () => {
  const meta = { questions: [checks, library], answers: { 'Which checks run?': 'Lint, fast, Tests, only on push', 'Which library?': 'The one we have' }, annotations: { 'Which library?': { notes: 'Ask me again later' } } };
  const { question } = await questionOfLines([prompt('p1'), ask('a1', 'p1', 'toolu_2', [checks, library]), answer('r1', 'a1', 'toolu_2', 'Your questions have been answered.', meta), done('a2', 'r1')]);
  expect(question.state).toBe('answered');
  expect(question.questions.map((item) => item.answer)).toEqual([
    { picked: ['Lint, fast', 'Tests'], text: 'only on push', note: null },
    { picked: [], text: 'The one we have', note: 'Ask me again later' },
  ]);
});

test('a multi-select answer of the Claude app is a list, and a question that the user skipped has no answer', async () => {
  const meta = { questions: [checks, library], answers: { 'Which checks run?': ['Types', 'Tests'], 'Which library?': '[No preference]' }, annotations: { 'Which library?': { unanswered: 'skipped' } } };
  const { question } = await questionOfLines([prompt('p1'), ask('a1', 'p1', 'toolu_3', [checks, library]), answer('r1', 'a1', 'toolu_3', 'The user answered.', meta), done('a2', 'r1')]);
  expect(question.questions.map((item) => item.answer)).toEqual([{ picked: ['Types', 'Tests'], text: null, note: null }, null]);
});

test('with no result data, the answers come from the result text', async () => {
  const text = 'Your questions have been answered: "Which checks run?"="Lint, fast, Types", "Which library?"="Luxon". You can now continue with these answers in mind.';
  const { question } = await questionOfLines([prompt('p1'), ask('a1', 'p1', 'toolu_4', [checks, library]), answer('r1', 'a1', 'toolu_4', text, undefined), done('a2', 'r1')]);
  expect(question.questions.map((item) => item.answer?.picked)).toEqual([['Lint, fast', 'Types'], ['Luxon']]);
});

test('a refused or stopped question is not answered', async () => {
  const text = "The user doesn't want to proceed with this tool use. The tool use was rejected.";
  const { question } = await questionOfLines([prompt('p1'), ask('a1', 'p1', 'toolu_5', [library]), answer('r1', 'a1', 'toolu_5', text, text, true)]);
  expect(question.state).toBe('not-answered');
  expect(question.questions[0]?.answer).toBeNull();
});

test('a question with no result waits while the Session runs, and is not answered when it does not run', async () => {
  const lines = [prompt('p1'), ask('a1', 'p1', 'toolu_6', [library])];
  expect((await questionOfLines(lines, true)).question.state).toBe('waits');
  expect((await questionOfLines(lines, false)).question.state).toBe('not-answered');
});
