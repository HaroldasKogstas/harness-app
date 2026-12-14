import type { DatabaseSync } from 'node:sqlite';
import { aimPart, byTime, directiveNote, parseDirectives, type BudgetMarks, type DirectiveError, type Mark } from '@harness/protocol/directives';
import { limitName } from '@harness/protocol/usage';

const minute = 60_000;
const hour = 60 * minute;
const day = 24 * hour;

export const budgetTickMs = 30_000;
export const holdMs = 15 * minute;
export const endAfterMs = day;
export const resetDrop = 5;
export const freshMs = 10 * minute;

type Reading = { limit: string; percent: number; resetsAt: number | null; asOf: number };

export type LimitBudget = { limit: string; aim: Mark | null; cap: Mark; start: number | null; base: number; peak: number; carried: number; window: number | null; told: string[] };

export type Budget = { setAt: number; activeAt: number; limits: LimitBudget[]; by: number | null; told: string[] };

export type BudgetsOptions = {
  db: DatabaseSync;
  now?: () => number;
  readings(): readonly Reading[];
  active(sessionId: string): boolean;
  tell(sessionId: string, text: string): boolean;
  notice(sessionId: string, text: string): void;
  hold(on: boolean): void;
  texts(): { role: string; rules: string };
};

export type Budgets = {
  prompt(sessionId: string, text: string): string | null;
  request(input: { action: 'status' | 'done'; sessionId: string }): string;
  check(): void;
};

const steps = ['half', 'aim', 'room', 'cap'] as const;

type Step = (typeof steps)[number];

const limitNames: ReadonlyArray<[string, string]> = [
  ['seven_day', 'weekly'],
  ['seven_day_fable', 'weekly-fable'],
];

const lineName = (limit: string): string => limitNames.find(([kind]) => kind === limit)?.[1] ?? limit;

const shown = (value: number): string => String(Math.round(value * 10) / 10);

const markText = (mark: Mark): string => `${mark.absolute ? '@' : ''}${shown(mark.value)}`;

const pad = (value: number): string => String(value).padStart(2, '0');

export function clockText(at: number): string {
  const time = new Date(at);
  return `${time.getFullYear()}-${pad(time.getMonth() + 1)}-${pad(time.getDate())} ${pad(time.getHours())}:${pad(time.getMinutes())}`;
}

export function spanText(ms: number): string {
  const minutes = Math.max(0, Math.round(ms / minute));
  const hours = Math.floor(minutes / 60);
  return hours === 0 ? `${minutes} min` : minutes % 60 === 0 ? `${hours} h` : `${hours} h ${minutes % 60} min`;
}

export function pointsOf(item: Pick<LimitBudget, 'aim' | 'cap' | 'start'>): { aim: number; cap: number } | null {
  if (item.start === null) return null;
  const cap = item.cap.absolute ? item.cap.value - item.start : item.cap.value;
  const aim = item.aim === null ? cap * aimPart : item.aim.absolute ? item.aim.value - item.start : item.aim.value;
  return { aim: Math.min(aim, cap), cap };
}

export const spentOf = (item: Pick<LimitBudget, 'base' | 'peak' | 'carried'>): number => item.carried + item.peak - item.base;

export function track(item: LimitBudget, reading: Reading | undefined, freshFrom: number): boolean {
  if (reading === undefined) return false;
  if (item.start === null) {
    if (reading.asOf < freshFrom) return false;
    Object.assign(item, { start: reading.percent, base: reading.percent, peak: reading.percent, window: reading.resetsAt });
    return true;
  }
  const reset = (item.window !== null && reading.resetsAt !== null && reading.resetsAt - item.window > day) || reading.percent + resetDrop < item.peak;
  if (reset) Object.assign(item, { carried: spentOf(item), base: 0, peak: reading.percent, window: reading.resetsAt ?? item.window });
  else if (reading.percent > item.peak) item.peak = reading.percent;
  else if (reading.resetsAt !== null && item.window === null) item.window = reading.resetsAt;
  else return false;
  return true;
}

export function marksOfSteps(points: { aim: number; cap: number }): Record<Step, number> {
  return { half: points.aim / 2, aim: points.aim, room: points.aim + (points.cap - points.aim) / 2, cap: points.cap - Math.max(1.5, points.cap * 0.07) };
}

export function dueStep(item: LimitBudget): Step | null {
  const points = pointsOf(item);
  if (points === null) return null;
  const marks = marksOfSteps(points);
  const spent = spentOf(item);
  const reached = steps.filter((step) => spent >= marks[step] && (step !== 'room' || points.cap - points.aim >= 2));
  const top = reached.at(-1);
  return top === undefined || item.told.includes(top) || steps.indexOf(top) < Math.max(-1, ...item.told.map((step) => steps.indexOf(step as Step))) ? null : top;
}

export function dueTime(budget: Budget, at: number): 'half-time' | 'time' | null {
  if (budget.by === null) return null;
  if (at >= budget.by) return budget.told.includes('time') ? null : 'time';
  return at >= budget.setAt + (budget.by - budget.setAt) / 2 && !budget.told.includes('half-time') ? 'half-time' : null;
}

function limitLine(item: LimitBudget): string {
  const name = limitName(item.limit);
  const points = pointsOf(item);
  const marks = `${item.aim === null ? '' : `aim ${markText(item.aim)}, `}cap ${markText(item.cap)}`;
  if (points === null || item.start === null) return `${name}: the Harness has no reading yet. The budget: ${marks}. It starts at the first reading.`;
  const spent = spentOf(item);
  const spend = `Spent ${shown(spent)} of ${shown(points.aim)} points to the aim, and ${shown(spent)} of ${shown(points.cap)} to the cap.`;
  if (item.carried > 0) return `${name}: ${shown(item.peak)}% now, after a reset of the limit. The budget counts on from the start at ${shown(item.start)}%. ${spend}`;
  return `${name}: ${shown(item.peak)}% now. Start ${shown(item.start)}%, aim ${shown(item.start + points.aim)}%, cap ${shown(item.start + points.cap)}%. ${spend}`;
}

export function summaryLines(budget: Budget): string[] {
  const limits = budget.limits.map((item) => {
    const name = limitName(item.limit);
    const points = pointsOf(item);
    if (points === null || item.start === null) return `${name}: ${item.aim === null ? '' : `aim ${markText(item.aim)}, `}cap ${markText(item.cap)}, from the first reading.`;
    return `${name}: ${shown(item.start)}% now, aim ${shown(item.start + points.aim)}%, cap ${shown(item.start + points.cap)}%.`;
  });
  return budget.by === null ? limits : [...limits, `Finish by ${clockText(budget.by)}.`];
}

function timeLine(budget: Budget, at: number): string | null {
  if (budget.by === null) return null;
  const whole = budget.by - budget.setAt;
  if (at >= budget.by) return `Time: the time to aim for was ${clockText(budget.by)}. It passed ${spanText(at - budget.by)} ago.`;
  return `Time: aim to finish by ${clockText(budget.by)}. ${spanText(at - budget.setAt)} of ${spanText(whole)} are used.`;
}

export function statusLines(budget: Budget, at: number): string[] {
  return [...budget.limits.map(limitLine), timeLine(budget, at)].filter((line) => line !== null);
}

export function handoffLines(budget: Budget): string[] {
  const left = (value: number): string => shown(Math.max(0.1, value));
  const lines = budget.limits.flatMap((item) => {
    const points = pointsOf(item);
    if (points === null) return [`/${lineName(item.limit)} ${item.aim === null ? '' : `${markText(item.aim)}/`}${markText(item.cap)}`];
    const spent = spentOf(item);
    return [`/${lineName(item.limit)} ${left(points.aim - spent)}/${left(points.cap - spent)}`];
  });
  return budget.by === null ? lines : [...lines, `/by ${clockText(budget.by)}`];
}

const headlines: Record<Step, (name: string) => string> = {
  half: (name) => `Half of the aim of the ${name} is spent.`,
  aim: (name) => `The aim of the ${name} is passed.`,
  room: (name) => `Half of the room between the aim and the cap of the ${name} is spent.`,
  cap: (name) => `The cap of the ${name} is near. Stop now: stop the subagents, write the handoff, tell the user, and end.`,
};

const timeHeadlines = { 'half-time': 'Half of the time is used.', time: 'The time to aim for has passed. The budget still holds.' };

const rulesLine = 'The rules: the skill harness:budget.';

export function openBudgets(options: BudgetsOptions): Budgets {
  const { db } = options;
  const now = options.now ?? Date.now;
  const select = db.prepare('SELECT session_id, data FROM budgets');
  const one = db.prepare('SELECT data FROM budgets WHERE session_id = ?');
  const upsert = db.prepare('INSERT INTO budgets (session_id, data, set_at) VALUES (?, ?, ?) ON CONFLICT (session_id) DO UPDATE SET data = excluded.data, set_at = excluded.set_at');
  const remove = db.prepare('DELETE FROM budgets WHERE session_id = ?');

  const parsed = (data: unknown): Budget | null => {
    try {
      const budget = JSON.parse(String(data)) as Budget;
      return Array.isArray(budget.limits) && Array.isArray(budget.told) ? budget : null;
    } catch {
      return null;
    }
  };
  const load = (sessionId: string): Budget | null => {
    const row = one.get(sessionId);
    return row === undefined ? null : parsed(row.data);
  };
  const save = (sessionId: string, budget: Budget): void => void upsert.run(sessionId, JSON.stringify(budget), budget.setAt);
  const readingOf = (limit: string): Reading | undefined => options.readings().find((reading) => reading.limit === limit);
  const fiveHourLine = (): string[] => {
    const reading = readingOf('five_hour');
    return reading === undefined ? [] : [`5-hour limit: ${shown(reading.percent)}%${reading.resetsAt === null ? '' : `, resets ${clockText(reading.resetsAt)}`}.`];
  };

  function limitOf(limit: string, marks: BudgetMarks, errors: DirectiveError[]): LimitBudget[] {
    const item: LimitBudget = { limit, aim: marks.aim, cap: marks.cap, start: null, base: 0, peak: 0, carried: 0, window: null, told: [] };
    track(item, readingOf(limit), now() - freshMs);
    const points = pointsOf(item);
    if (points === null || points.cap > 0) return [item];
    errors.push({ line: `/${lineName(limit)}`, reason: `The ${limitName(limit)} is at ${shown(item.peak)}% now, at or above the cap. The Harness set no budget for it.` });
    return [];
  }

  function hold(): void {
    const at = now();
    options.hold(select.all().some((row) => at - (parsed(row.data)?.activeAt ?? 0) < holdMs));
  }

  function prompt(sessionId: string, text: string): string | null {
    const found = parseDirectives(text);
    if (found === null) return null;
    const at = now();
    const errors = [...found.errors];
    const limits = [...(found.weekly === null ? [] : limitOf('seven_day', found.weekly, errors)), ...(found.weeklyFable === null ? [] : limitOf('seven_day_fable', found.weeklyFable, errors))];
    const by = found.by === null ? null : byTime(found.by, at);
    const budget: Budget | null = limits.length === 0 && by === null ? null : { setAt: at, activeAt: at, limits, by, told: [] };
    if (budget !== null) {
      save(sessionId, budget);
      hold();
    }
    const lines = budget === null ? [] : statusLines(budget, at);
    const told = [...(budget === null ? [] : [`Budget set. ${summaryLines(budget).join(' ')}`]), ...errors.map((error) => `The Harness did not understand "${error.line}": ${error.reason}`)];
    if (told.length > 0) options.notice(sessionId, told.join(' '));
    return directiveNote({ ...found, errors }, { ...options.texts(), budget: lines });
  }

  function check(): void {
    const at = now();
    for (const row of select.all()) {
      const sessionId = String(row.session_id);
      const budget = parsed(row.data);
      if (budget === null || at - budget.activeAt > endAfterMs) {
        remove.run(sessionId);
        continue;
      }
      let changed = false;
      for (const item of budget.limits) changed = track(item, readingOf(item.limit), budget.setAt - freshMs) || changed;
      const active = options.active(sessionId);
      if (active && at - budget.activeAt > holdMs / 3) {
        budget.activeAt = at;
        changed = true;
      }
      const due = budget.limits.flatMap((item) => {
        const step = dueStep(item);
        return step === null ? [] : [{ item, step }];
      });
      const time = dueTime(budget, at);
      if (active && (due.length > 0 || time !== null)) {
        const stop = due.some(({ step }) => step === 'cap');
        const message = [
          `[Harness budget] ${[...due.map(({ item, step }) => headlines[step](limitName(item.limit))), ...(time === null ? [] : [timeHeadlines[time]])].join(' ')}`,
          ...[...statusLines(budget, at), ...fiveHourLine()].map((line) => `- ${line}`),
          ...(stop ? [] : ['Compare the spend with the work that is done. If the spend is ahead of the work, save usage as the rules say.']),
          rulesLine,
        ].join('\n');
        if (options.tell(sessionId, message)) {
          for (const { item, step } of due) item.told.push(step);
          if (time !== null) budget.told.push(time);
          changed = true;
        }
      }
      if (changed) save(sessionId, budget);
    }
    hold();
  }

  function request(input: { action: 'status' | 'done'; sessionId: string }): string {
    const budget = load(input.sessionId);
    if (budget === null) return 'This Session has no budget. The user sets one with directive lines in a Prompt: /weekly, /weekly-fable, and /by.';
    if (input.action === 'done') {
      remove.run(input.sessionId);
      hold();
      return 'The budget of this Session ended. The Harness sends no more budget messages.';
    }
    const at = now();
    let changed = false;
    for (const item of budget.limits) changed = track(item, readingOf(item.limit), budget.setAt - freshMs) || changed;
    if (changed) save(input.sessionId, budget);
    return [
      `Budget of this Session, set ${clockText(budget.setAt)}. The limits count the usage of all Sessions of the user.`,
      ...[...statusLines(budget, at), ...fiveHourLine()].map((line) => `- ${line}`),
      'Budget lines for the Prompt of a new overseer in a handoff (what is left of this budget):',
      ...handoffLines(budget),
      rulesLine,
    ].join('\n');
  }

  return { prompt, request, check };
}
