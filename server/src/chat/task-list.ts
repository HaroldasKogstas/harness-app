import type { ChatTask } from '@harness/protocol/chat';

type Input = Readonly<Record<string, unknown>>;

export type TaskResult = { text: string; meta: Input | null };

export const listTools = new Set(['TodoWrite', 'TaskCreate', 'TaskUpdate', 'mcp__ccd_turn__update_plan']);

export const listReads = new Set(['TaskList', 'mcp__ccd_turn__wrap_up']);

const str = (value: unknown): string => (typeof value === 'string' ? value : '');

const record = (value: unknown): Input => (value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Input) : {});

const list = (value: unknown): Input[] => (Array.isArray(value) ? value.map(record) : []);

function replace(tasks: Map<string, ChatTask>, entries: ReadonlyArray<[string, ChatTask]>): void {
  tasks.clear();
  for (const [key, task] of entries) tasks.set(key, task);
}

function setStatus(tasks: Map<string, ChatTask>, at: number, status: string): void {
  const key = [...tasks.keys()][at];
  const task = key === undefined ? undefined : tasks.get(key);
  if (key !== undefined && task !== undefined) tasks.set(key, { ...task, status });
}

function plan(tasks: Map<string, ChatTask>, input: Input): void {
  if (Array.isArray(input.items)) {
    replace(
      tasks,
      list(input.items).map((item, index) => [String(index), { subject: str(item.content), active: str(item.content), status: str(item.status) || 'pending' }]),
    );
    return;
  }
  if (input.advance === true) {
    const statuses = [...tasks.values()].map((task) => task.status);
    const at = statuses.indexOf('in_progress');
    if (at >= 0) setStatus(tasks, at, 'completed');
    const next = statuses.findIndex((status, index) => index > at && status === 'pending');
    if (next >= 0) setStatus(tasks, next, 'in_progress');
  }
  for (const step of Array.isArray(input.done) ? input.done : []) if (typeof step === 'number') setStatus(tasks, step - 1, 'completed');
  if (typeof input.start === 'number') setStatus(tasks, input.start - 1, 'in_progress');
}

export function nextTasks(tasks: Map<string, ChatTask>, name: string, input: Input, result: TaskResult | undefined): void {
  if (name === 'TodoWrite') {
    replace(
      tasks,
      list(input.todos).map((item, index) => [String(index), { subject: str(item.content), active: str(item.activeForm) || str(item.content), status: str(item.status) }]),
    );
  } else if (name === 'TaskCreate') {
    const id = str(record(result?.meta?.task).id) || (/#(\d+)/.exec(result?.text ?? '')?.[1] ?? '');
    if (tasks.has(id) || [...tasks.values()].every((task) => task.status === 'completed')) tasks.clear();
    tasks.set(id || String(tasks.size + 1), { subject: str(input.subject), active: str(input.activeForm) || str(input.subject), status: 'pending' });
  } else if (name === 'TaskUpdate') {
    const key = str(input.taskId);
    const task = tasks.get(key);
    if (str(input.status) === 'deleted') tasks.delete(key);
    else if (task !== undefined) tasks.set(key, { subject: str(input.subject) || task.subject, active: str(input.activeForm) || task.active, status: str(input.status) || task.status });
  } else if (name === 'TaskList' && Array.isArray(result?.meta?.tasks)) {
    replace(
      tasks,
      list(result.meta.tasks).map((item) => [str(item.id), { subject: str(item.subject), active: tasks.get(str(item.id))?.active ?? str(item.subject), status: str(item.status) }]),
    );
  } else if (name === 'mcp__ccd_turn__wrap_up') {
    for (const [key, task] of tasks) tasks.set(key, { ...task, status: 'completed' });
  } else if (name === 'mcp__ccd_turn__update_plan') {
    plan(tasks, input);
  }
}
