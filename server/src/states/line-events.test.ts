import { expect, test } from 'vitest';
import type { LiveEvent, TranscriptLine } from '@harness/extension-api';
import { keepWarmPing } from '@harness/protocol/keep-warm';
import { createLineEvents } from './line-events.ts';

type Line = Omit<TranscriptLine, 'sidePath'>;

let second = 0;
const line = (kind: Line['kind'], fields: Partial<Line> = {}): Line => {
  second += 1;
  return { uuid: `u${second}`, parent: null, type: kind === 'reply' || kind === 'api-error' ? 'assistant' : 'user', kind, timestamp: new Date(Date.UTC(2026, 10, 1, 12, 0, second)).toISOString(), ...fields };
};
const reply = (text: string, stopReason: string | null = 'end_turn', fields: Partial<Line> = {}): Line => line('reply', { content: [{ type: 'text', text }], stopReason, messageId: `m${second + 1}`, ...fields });

function run(lines: readonly Line[]): Array<Omit<LiveEvent, 'sessionId' | 'at'>> {
  const events = createLineEvents('s1');
  return lines.flatMap((item) => events.step(item)).map(({ sessionId: _sessionId, at: _at, ...rest }) => rest);
}

test('a Prompt and its end_turn reply give a Prompt and a Finished event with the first line of the last reply text, the line keys, and the turn start', () => {
  expect(run([line('prompt', { uuid: 'p1', content: '\nFix the parser.\nThen the lexer.' }), reply('I look at it.', 'tool_use'), line('tool-result'), reply('The parser works.\nDetails.', 'end_turn', { uuid: 'r2' })])).toEqual([
    { type: 'prompt', text: 'Fix the parser.', key: 'p1' },
    { type: 'finished', text: 'The parser works.', tasks: 0, start: 'prompt', key: 'r2', target: 'p1' },
  ]);
});

test('an API error that ends the turn gives an Error with its error, a stop with Esc gives no event, and a retry notice and side lines give none', () => {
  expect(
    run([
      line('prompt', { content: 'Go.' }),
      line('retry'),
      reply('A side reply.', 'end_turn', { isSidechain: true }),
      line('api-error', { uuid: 'e1', error: 'rate_limit', content: [{ type: 'text', text: 'API Error: Rate limit reached' }] }),
      line('prompt', { content: 'Again.' }),
      line('interrupt', { content: '[Request interrupted by user]' }),
    ]),
  ).toEqual([
    { type: 'prompt', text: 'Go.', key: expect.any(String) },
    { type: 'error', text: 'API Error: Rate limit reached', key: 'e1' },
    { type: 'prompt', text: 'Again.', key: expect.any(String) },
  ]);
});

test('the copied lines of a Fork give no event, and the first Turn of the Fork itself does', () => {
  const forkedFrom = { sessionId: 's0', messageUuid: 'm0' };
  expect(
    run([
      line('prompt', { content: 'Fix the parser.', forkedFrom }),
      reply('The parser works.', 'end_turn', { forkedFrom }),
      line('prompt', { uuid: 'p7', content: 'Now the lexer.' }),
      reply('The lexer works.', 'end_turn', { uuid: 'r7' }),
    ]),
  ).toEqual([
    { type: 'prompt', text: 'Now the lexer.', key: 'p7' },
    { type: 'finished', text: 'The lexer works.', tasks: 0, start: 'prompt', key: 'r7', target: 'p7' },
  ]);
});

test.each([
  ['command', '<command-name>/compact</command-name>\n<command-message>compact</command-message>\n<command-args>keep the tests</command-args>', 'command', '/compact keep the tests'],
  ['task-notification', '<task-notification>\n<task-id>t1</task-id>\n<status>completed</status>\n</task-notification>', 'task', null],
  ['task-notification', '<task-notification>\n<task-id>t1</task-id>\n<event>a new line</event>\n</task-notification>', 'monitor', null],
  ['peer', 'The Subagent is done.', 'handback', null],
  ['cross-session', '<system-reminder><cross-session-message from="x">Hi</cross-session-message></system-reminder>', 'message', null],
  ['scheduled', 'The loop tick.', 'scheduled', null],
  ['auto-continuation', 'Go on.', 'other', null],
  ['user', 'Something.', 'unknown', null],
] as const)('a turn that a %s line starts records its start, and a command is also a Prompt event', (kind, content, start, prompt) => {
  const events = run([line(kind, { content }), reply('Done.')]);
  expect(events.at(-1)).toMatchObject({ type: 'finished', start });
  expect(events.filter((event) => event.type === 'prompt').map((event) => (event as { text?: string }).text)).toEqual(prompt === null ? [] : [prompt]);
});

test('a reply with no turn start line is a turn that starts Not known, an end from the registry gives the Finished event, and the cut gives an Error', () => {
  const events = createLineEvents('s1');
  expect(events.step(reply('Hello.', 'tool_use')).map((event) => event.type)).toEqual([]);
  expect(events.end(99)).toEqual({ type: 'finished', sessionId: 's1', at: 99, text: 'Hello.', tasks: 0, start: 'unknown', target: expect.any(String) });
  expect(events.end(100)).toBeNull();

  events.step(line('prompt', { content: 'Go.' }));
  expect(events.cut(120)).toEqual({ type: 'error', sessionId: 's1', at: 120, text: 'Claude Code stopped during the Turn.' });
  expect(events.cut(121)).toBeNull();
});

test('the text of an AskUserQuestion call and of an ExitPlanMode call give the row of a question wait and of a plan wait, and another call gives its tool and target', () => {
  const events = createLineEvents('s1');
  events.step(line('prompt', { content: 'Go.' }));
  events.step(
    reply('', 'tool_use', {
      content: [
        { type: 'tool_use', id: 'q1', name: 'AskUserQuestion', input: { questions: [{ question: 'Which file?\nPick one.' }] } },
        { type: 'tool_use', id: 'x1', name: 'ExitPlanMode', input: { plan: '\n## Fix the parser.\nThen the lexer.' } },
        { type: 'tool_use', id: 'b1', name: 'Bash', input: { command: 'npm test' } },
      ],
    }),
  );
  expect([events.callText('q1'), events.callText('x1'), events.callText('b1')]).toEqual(['Which file?', 'Fix the parser.', 'Bash: npm test']);
});

test('a Keep warm ping and its reply give no Prompt and no Finished event, so the ping makes no Alert and no Inbox event', () => {
  expect(run([line('prompt', { content: keepWarmPing }), reply('ok'), line('prompt', { uuid: 'p9', content: 'Go on.' }), reply('Done.', 'end_turn', { uuid: 'r9' })])).toEqual([
    { type: 'prompt', text: 'Go on.', key: 'p9' },
    { type: 'finished', text: 'Done.', tasks: 0, start: 'prompt', key: 'r9', target: 'p9' },
  ]);
});

test('a Keep warm ping that ends with an API error gives no Error event, so it makes no Inbox row and no Alert', () => {
  expect(run([line('prompt', { content: keepWarmPing }), line('api-error', { error: 'server_error', content: [{ type: 'text', text: 'API Error: 500' }] })])).toEqual([]);
});
