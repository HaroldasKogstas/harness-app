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
  expect(openQuestionOf([asked, report, later])).toEqual({ target: 'item:n1', lines: ['Questions (I start on the recommendations now)', 'Limit 20?', 'Scratch Project?'] });
  expect(openQuestionOf([summary, report, later])?.target).toBe('item:n2');
  expect(openQuestionOf([turn('turn-1', 'It is ready.\n\nShould I **merge** `feature/x` now?'), report, later])).toEqual({ target: 'reply:turn-1', lines: ['Should I merge feature/x now?'] });
  expect(openQuestionOf([report, asked])).toBeNull();
  expect(openQuestionOf([asked, report, later, prompt, turn('turn-3', 'Merged.')])).toBeNull();
  expect(openQuestionOf([turn('turn-1', 'The question box is merged. The three questions above are open.'), report, later])).toBeNull();
  const box: WorkItem = { kind: 'question', id: 'q1', time: null, state: 'answered', questions: [{ header: 'Limit', question: 'Which limit?', multiSelect: false, options: [], answer: { picked: ['20'], text: null, note: null } }], note: null };
  expect(openQuestionOf([turn('turn-1', 'Done.', [box]), report, later])).toBeNull();
});

test('a question that Claude asks itself between two steps is no open question: there a question counts only when it speaks to the user, and in a reply each question counts', () => {
  const steps = (text: string): ChatTurn => turn('turn-1', 'Two agents run now.', [{ kind: 'note', id: 'n1', text, forYou: true }]);
  const later = turn('turn-2', 'The first agent is done.');
  const open = (first: ChatTurn): string | null => openQuestionOf([first, report, later])?.target ?? null;
  expect(open(steps('First: did the copy end, and is the folder empty?'))).toBeNull();
  expect(open(steps('The page is blank here too. Is it the new file or the old one? I try both.'))).toBeNull();
  expect(open(steps('Does it use your last color, or is that a fault?'))).toBeNull();
  expect(open(steps('The lock is held. Should I end the old process?'))).toBe('item:n1');
  expect(open(steps('Do you want the old key? I keep it for now.'))).toBe('item:n1');
  expect(open(steps('Which one do you want: A, B, or C? You can also ask for changes.'))).toBe('item:n1');
  expect(open(turn('turn-1', 'One question is left: a new key, or the old one? Then I go on.'))).toBe('reply:turn-1');
  expect(open(turn('turn-1', 'I closed "Which color is best?" (#3). The issue “Which font?” is next.'))).toBeNull();
  expect(open(turn('turn-1', 'The rows:\n\n| Name | Note |\n|---|---|\n| Demo | Ready? |'))).toBeNull();
  expect(open(turn('turn-1', 'Do you want the name "Demo?" or a new one?'))).toBe('reply:turn-1');
});

test('a question that the user closed stays closed with all the older ones, and a newer one shows', () => {
  const first = turn('turn-1', 'Should I keep the old key?');
  const second = turn('turn-2', 'Do you want the new limit?');
  const last = turn('turn-3', 'All agents are done.');
  expect(openQuestionOf([first, report, second, report, last])?.target).toBe('reply:turn-2');
  expect(openQuestionOf([first, report, second, report, last], 'reply:turn-2')).toBeNull();
  expect(openQuestionOf([first, report, second, report, last], 'reply:turn-1')?.target).toBe('reply:turn-2');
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
