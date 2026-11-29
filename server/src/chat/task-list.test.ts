import { expect, test } from 'vitest';
import type { ChatTask } from '@harness/protocol/chat';
import { nextTasks, type TaskResult } from './task-list.ts';

type Call = [name: string, input: Record<string, unknown>, result?: TaskResult];

const run = (calls: readonly Call[], tasks = new Map<string, ChatTask>()): Map<string, ChatTask> => {
  for (const [name, input, result] of calls) nextTasks(tasks, name, input, result);
  return tasks;
};

const shown = (tasks: Map<string, ChatTask>): string[] => [...tasks.values()].map((task) => `${task.status}: ${task.subject}`);

const created = (id: string, subject: string): TaskResult => ({ text: `Task #${id} created successfully: ${subject}`, meta: { task: { id, subject } } });

const create = (id: string, subject: string): Call => ['TaskCreate', { subject, description: 'Made up.', activeForm: `${subject}ing` }, created(id, subject)];

test('TaskCreate adds a pending task under the ID of its result, and TaskUpdate sets the status, the subject, and the active form, and deletes a task', () => {
  const tasks = run([
    create('1', 'Write the test'),
    create('2', 'Fix the code'),
    create('3', 'Ship it'),
    ['TaskUpdate', { taskId: '1', status: 'completed' }],
    ['TaskUpdate', { taskId: '2', status: 'in_progress', activeForm: 'Fixing the code' }],
    ['TaskUpdate', { taskId: '3', subject: 'Ship the fix' }],
    ['TaskUpdate', { taskId: '9', status: 'completed' }],
  ]);
  expect(shown(tasks)).toEqual(['completed: Write the test', 'in_progress: Fix the code', 'pending: Ship the fix']);
  expect(tasks.get('2')?.active).toBe('Fixing the code');

  run([['TaskUpdate', { taskId: '3', status: 'deleted' }]], tasks);
  expect(shown(tasks)).toEqual(['completed: Write the test', 'in_progress: Fix the code']);
});

test('a TaskCreate with no result yet takes the next number, and the ID of the result text works with no result data', () => {
  const tasks = run([['TaskCreate', { subject: 'One' }, { text: 'Task #7 created successfully: One', meta: null }], ['TaskCreate', { subject: 'Two' }]]);
  expect([...tasks.keys()]).toEqual(['7', '2']);
  expect(tasks.get('2')).toEqual({ subject: 'Two', active: 'Two', status: 'pending' });
});

test('a new list replaces an old list: a TaskCreate after every task is completed, or a TaskCreate whose ID is in the list', () => {
  const tasks = run([create('1', 'Old one'), create('2', 'Old two'), ['TaskUpdate', { taskId: '1', status: 'completed' }], ['TaskUpdate', { taskId: '2', status: 'completed' }], create('1', 'New one')]);
  expect(shown(tasks)).toEqual(['pending: New one']);

  run([create('2', 'New two'), create('1', 'Newer one')], tasks);
  expect(shown(tasks)).toEqual(['pending: Newer one']);
});

test('TaskList puts in the list of its result and keeps the active form of each known task', () => {
  const tasks = run([create('1', 'Look'), ['TaskList', {}, { text: '', meta: { tasks: [{ id: '1', subject: 'Look', status: 'in_progress', blockedBy: [] }, { id: '4', subject: 'Fix', status: 'pending', blockedBy: [] }] } }]]);
  expect(shown(tasks)).toEqual(['in_progress: Look', 'pending: Fix']);
  expect(tasks.get('1')?.active).toBe('Looking');

  run([['TaskList', {}, { text: 'No tasks', meta: null }]], tasks);
  expect(shown(tasks)).toEqual(['in_progress: Look', 'pending: Fix']);
});

test('TodoWrite replaces the whole list', () => {
  const tasks = run([create('1', 'Old'), ['TodoWrite', { todos: [{ content: 'One', status: 'completed', activeForm: 'Doing one' }, { content: 'Two', status: 'pending', activeForm: 'Doing two' }] }]]);
  expect([...tasks.values()]).toEqual([
    { subject: 'One', active: 'Doing one', status: 'completed' },
    { subject: 'Two', active: 'Doing two', status: 'pending' },
  ]);
});

const plan = (input: Record<string, unknown>): Call => ['mcp__ccd_turn__update_plan', input];

test('update_plan with items replaces the list; advance completes the step in progress and starts the next pending one; done and start set steps by number', () => {
  const items = ['Read', 'Build', 'Test', 'Report'].map((content, index) => ({ content, status: index === 0 ? 'in_progress' : 'pending' }));
  const tasks = run([create('1', 'Old'), plan({ items, scope: 'first_task' })]);
  expect(shown(tasks)).toEqual(['in_progress: Read', 'pending: Build', 'pending: Test', 'pending: Report']);
  expect(tasks.get('0')?.active).toBe('Read');

  run([plan({ advance: true })], tasks);
  expect(shown(tasks)).toEqual(['completed: Read', 'in_progress: Build', 'pending: Test', 'pending: Report']);

  run([plan({ done: [2, 3], start: 4 })], tasks);
  expect(shown(tasks)).toEqual(['completed: Read', 'completed: Build', 'completed: Test', 'in_progress: Report']);

  run([plan({ advance: true })], tasks);
  expect(shown(tasks)).toEqual(['completed: Read', 'completed: Build', 'completed: Test', 'completed: Report']);
});

test('update_plan advance with no step in progress starts the first pending step, and wrap_up completes every step', () => {
  const tasks = run([plan({ items: [{ content: 'One', status: 'completed' }, { content: 'Two', status: 'pending' }, { content: 'Three', status: 'pending' }] }), plan({ advance: true })]);
  expect(shown(tasks)).toEqual(['completed: One', 'in_progress: Two', 'pending: Three']);

  run([['mcp__ccd_turn__wrap_up', { recap: 'Done.' }]], tasks);
  expect(shown(tasks)).toEqual(['completed: One', 'completed: Two', 'completed: Three']);
});
