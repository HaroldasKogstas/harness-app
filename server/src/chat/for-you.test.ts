import { expect, test } from 'vitest';
import type { ChatRow, ChatTurn, WorkItem } from '@harness/protocol/chat';
import { isForYou, openQuestionOf } from './for-you.ts';

const turn = (id: string, reply: string, work: WorkItem[] = []): ChatTurn => ({ kind: 'turn', id, work, counts: { tools: 0, subagents: 0, thinking: 0, thinkingMs: 0, errors: 0 }, reply, end: 'reply', ms: null, started: null, model: null, finished: null, outputTokens: null });
const prompt: ChatRow = { kind: 'prompt', id: 'p2', text: 'Fix the build.', time: null, pastes: [] };
const report: ChatRow = { kind: 'report', id: 'r1', title: 'A subagent reported back', text: 'Done.', time: null };

test('an open question is the newest text for you that asks, in a Turn before the last Turn and after the newest Prompt of the user', () => {
  const asked = turn('turn-1', 'Two agents run now.', [{ kind: 'note', id: 'n1', text: '**Questions (I start on the recommendations now)**\n1. Limit 20?\n2. Scratch Project?', forYou: true }]);
  const summary = turn('turn-1', 'Two agents run now.', [{ kind: 'note', id: 'n2', text: 'The plan is ready. Two questions for you: the default limit (20), and one real Prompt in a scratch Project.', forYou: true }]);
  const later = turn('turn-2', 'The first agent is done.');
  expect(openQuestionOf([asked, report, later])).toBe('item:n1');
  expect(openQuestionOf([summary, report, later])).toBe('item:n2');
  expect(openQuestionOf([turn('turn-1', 'Should I merge it now?'), report, later])).toBe('turn-1');
  expect(openQuestionOf([report, asked])).toBeNull();
  expect(openQuestionOf([asked, report, later, prompt, turn('turn-3', 'Merged.')])).toBeNull();
  expect(openQuestionOf([turn('turn-1', 'The question box is merged. The three questions above are open.'), report, later])).toBeNull();
  const box: WorkItem = { kind: 'question', id: 'q1', time: null, state: 'answered', questions: [{ header: 'Limit', question: 'Which limit?', multiSelect: false, options: [], answer: { picked: ['20'], text: null, note: null } }], note: null };
  expect(openQuestionOf([turn('turn-1', 'Done.', [box]), report, later])).toBeNull();
});

test('a short line of narration is no text for you', () => {
  expect(isForYou('Now I run the tests.')).toBe(false);
  expect(isForYou('The build passed. Next I check the smoke specs.\nThen I merge.')).toBe(false);
  expect(isForYou('I read `config.ts?` first, then https://example.com/page?id=4 and the logs.')).toBe(false);
  expect(isForYou('- One step only.')).toBe(false);
});

test('a question outside code is a text for you', () => {
  expect(isForYou('Should I keep the old key?')).toBe(true);
  expect(isForYou('Is that right?** Then I go on.')).toBe(true);
  expect(isForYou('Which one (A or B?)')).toBe(true);
  expect(isForYou('I run `ask --what?` now.')).toBe(false);
});

test('a list of two or more items, a table, or a heading is a text for you', () => {
  expect(isForYou('Two options:\n1. Keep it.\n2. Drop it.')).toBe(true);
  expect(isForYou('- one\n- two')).toBe(true);
  expect(isForYou('| a | b |\n|---|---|')).toBe(true);
  expect(isForYou('## Status')).toBe(true);
  expect(isForYou('#42 is closed.')).toBe(false);
});

test('a long text is a text for you', () => {
  expect(isForYou('x'.repeat(200))).toBe(false);
  expect(isForYou('x'.repeat(201))).toBe(true);
  expect(isForYou('One.\n\nTwo.\n\nThree.')).toBe(true);
});
