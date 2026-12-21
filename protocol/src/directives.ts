import { effortLevels } from './launch.ts';

export type Effort = (typeof effortLevels)[number];

export type Mark = { value: number; absolute: boolean };

export type BudgetMarks = { aim: Mark | null; cap: Mark };

export type By = { kind: 'span'; ms: number } | { kind: 'clock'; date: string | null; tomorrow: boolean; hours: number; minutes: number };

export type Level = { model: string; effort: Effort };

export type Allowed = { model: string; efforts: Effort[] };

export type DirectiveError = { line: string; reason: string };

export type Directives = {
  lines: string[];
  overseer: boolean;
  weekly: BudgetMarks | null;
  weeklyFable: BudgetMarks | null;
  by: By | null;
  subagents: Allowed[];
  overseers: Allowed[];
  minAgents: number | null;
  maxAgents: number | null;
  errors: DirectiveError[];
};

export type DirectiveInfo = { description: string; argumentHint: string };

export const directives: Readonly<Record<string, DirectiveInfo>> = {
  overseer: { description: 'Make Claude the overseer of the task: subagents do the work, and Claude answers for the result', argumentHint: '' },
  weekly: { description: 'Budget of the Weekly limit: the aim and the cap, in points from now (20/30) or as marks (@62/@72)', argumentHint: '[aim/cap]' },
  'weekly-fable': { description: 'Budget of the Weekly limit, Fable: the aim and the cap, in points from now (25/40) or as marks (@35/@50)', argumentHint: '[aim/cap]' },
  by: { description: 'The time to aim for: 09:00, tomorrow 09:00, or a span such as 12h', argumentHint: '[time]' },
  'sub-min': { description: 'The least effort of the subagents on a model', argumentHint: '[model] [effort]' },
  'sub-max': { description: 'The top effort of the subagents on a model', argumentHint: '[model] [effort]' },
  'min-agents': { description: 'The fewest subagents at one time', argumentHint: '[count]' },
  'max-agents': { description: 'The most subagents at one time', argumentHint: '[count]' },
  'overseer-min': { description: 'The least effort of a new overseer on a model, for a handoff', argumentHint: '[model] [effort]' },
  'overseer-max': { description: 'The top effort of a new overseer on a model, for a handoff', argumentHint: '[model] [effort]' },
};

export const microManage = ['/overseer', '/weekly @80/@90', '/weekly-fable @70/@80', '/by 09:00', '/sub-min opus high', '/sub-max opus max', '/overseer-max fable max', '/overseer-min fable xhigh'].join('\n');

export const aimPart = 0.75;

const directiveLine = /^[^\S\n]*\/([a-z-]+)(?=\s|$)[^\S\n]*(.*)$/;

const isEffort = (word: string): word is Effort => (effortLevels as readonly string[]).includes(word);

function markOf(word: string): Mark | null {
  const found = /^(@?)(\d+(?:\.\d+)?)%?$/.exec(word);
  const value = Number(found?.[2]);
  return found === null || !(value > 0) || value > 100 ? null : { value, absolute: found[1] === '@' };
}

function marksOf(arg: string): BudgetMarks | null {
  const marks = arg.split('/').map((part) => markOf(part.trim()));
  const [first, second] = marks;
  if (marks.length > 2 || first == null || second === null) return null;
  if (second === undefined) return { aim: null, cap: first };
  return first.absolute === second.absolute && first.value > second.value ? null : { aim: first, cap: second };
}

function byOf(arg: string): By | null {
  const clock = /^(?:(\d{4}-\d{2}-\d{2})\s+|(tomorrow)\s+)?(\d{1,2}):(\d{2})$/i.exec(arg);
  if (clock !== null) {
    const hours = Number(clock[3]);
    const minutes = Number(clock[4]);
    const date = clock[1] ?? null;
    if (hours > 23 || minutes > 59 || (date !== null && Number.isNaN(new Date(`${date}T00:00:00`).getTime()))) return null;
    return { kind: 'clock', date, tomorrow: clock[2] !== undefined, hours, minutes };
  }
  const span = /^(?:(\d+)\s*d)?\s*(?:(\d+)\s*h)?\s*(?:(\d+)\s*m(?:in)?)?$/i.exec(arg);
  const ms = span === null ? 0 : ((Number(span[1] ?? 0) * 24 + Number(span[2] ?? 0)) * 60 + Number(span[3] ?? 0)) * 60_000;
  return ms > 0 ? { kind: 'span', ms } : null;
}

export function byTime(by: By, now: number): number {
  if (by.kind === 'span') return now + by.ms;
  const at = by.date === null ? new Date(now) : new Date(`${by.date}T00:00:00`);
  at.setHours(by.hours, by.minutes, 0, 0);
  if (by.date === null && (by.tomorrow || at.getTime() <= now)) at.setDate(at.getDate() + 1);
  return at.getTime();
}

function levelOf(arg: string): Level | null {
  const words = arg.toLowerCase().split(/\s+/).filter((word) => word !== '');
  const effort = words.find(isEffort);
  const model = words.find((word) => !isEffort(word));
  return words.length !== 2 || effort === undefined || model === undefined || !/^[a-z][\w.-]*$/.test(model) ? null : { model, effort };
}

function countOf(arg: string): number | null {
  return /^\d+$/.test(arg) && Number(arg) > 0 ? Number(arg) : null;
}

function allowedOf(min: readonly Level[], max: readonly Level[], names: string, errors: DirectiveError[]): Allowed[] {
  const models = [...new Set([...min, ...max].map((level) => level.model))];
  return models.flatMap((model) => {
    const low = effortLevels.indexOf(min.findLast((level) => level.model === model)?.effort ?? 'low');
    const top = effortLevels.indexOf(max.findLast((level) => level.model === model)?.effort ?? 'max');
    if (low <= top) return [{ model, efforts: effortLevels.slice(low, top + 1) }];
    errors.push({ line: `${names} ${model}`, reason: 'The least effort is above the top effort.' });
    return [];
  });
}

const forms = {
  budget: 'Write the aim and the cap in points from now (20/30), as marks (@62/@72), or one number for the cap. The aim is not above the cap.',
  by: 'Write a time (09:00, tomorrow 09:00, 2026-01-31 09:00) or a span (12h, 90m, 1h30m).',
  level: `Write a model and an effort (${effortLevels.join(', ')}), for example: opus high.`,
  count: 'Write a whole number above 0.',
};

export function parseDirectives(text: string): Directives | null {
  const lines: string[] = [];
  const errors: DirectiveError[] = [];
  const levels: Record<'sub-min' | 'sub-max' | 'overseer-min' | 'overseer-max', Level[]> = { 'sub-min': [], 'sub-max': [], 'overseer-min': [], 'overseer-max': [] };
  let overseer = false;
  let weekly: BudgetMarks | null = null;
  let weeklyFable: BudgetMarks | null = null;
  let by: By | null = null;
  let minAgents: number | null = null;
  let maxAgents: number | null = null;
  let any = false;
  for (const raw of text.split(/\r?\n/)) {
    const found = directiveLine.exec(raw);
    const name = found?.[1] ?? '';
    if (found === null || directives[name] === undefined) continue;
    any = true;
    const line = raw.trim();
    const arg = (found[2] ?? '').trim();
    const taken = <T>(value: T | null, form: string): T | null => {
      if (value === null) errors.push({ line, reason: form });
      else lines.push(line);
      return value;
    };
    if (name === 'overseer') {
      overseer = true;
      lines.push('/overseer');
    } else if (name === 'weekly') weekly = taken(marksOf(arg), forms.budget) ?? weekly;
    else if (name === 'weekly-fable') weeklyFable = taken(marksOf(arg), forms.budget) ?? weeklyFable;
    else if (name === 'by') by = taken(byOf(arg), forms.by) ?? by;
    else if (name === 'min-agents') minAgents = taken(countOf(arg), forms.count) ?? minAgents;
    else if (name === 'max-agents') maxAgents = taken(countOf(arg), forms.count) ?? maxAgents;
    else {
      const level = taken(levelOf(arg), forms.level);
      if (level !== null) levels[name as keyof typeof levels].push(level);
    }
  }
  if (!any) return null;
  if (minAgents !== null && maxAgents !== null && minAgents > maxAgents) {
    errors.push({ line: `/min-agents ${minAgents}, /max-agents ${maxAgents}`, reason: 'The fewest subagents are more than the most subagents.' });
    minAgents = null;
  }
  return {
    lines,
    overseer,
    weekly,
    weeklyFable,
    by,
    subagents: allowedOf(levels['sub-min'], levels['sub-max'], '/sub-min and /sub-max', errors),
    overseers: allowedOf(levels['overseer-min'], levels['overseer-max'], '/overseer-min and /overseer-max', errors),
    minAgents,
    maxAgents,
    errors,
  };
}

const orList = (items: readonly string[]): string => (items.length <= 2 ? items.join(' or ') : `${items.slice(0, -1).join(', ')}, or ${items.at(-1)}`);

export const levelsText = (allowed: readonly Allowed[]): string => allowed.map((item) => `${item.model} with the effort ${orList(item.efforts)}`).join('; or on ');

function countsText(min: number | null, max: number | null): string | null {
  if (min === null && max === null) return null;
  const parts = [min === null ? null : `at least ${min}`, max === null ? null : `at most ${max}`].filter((part) => part !== null);
  return `Subagents at one time: ${parts.join(' and ')}.`;
}

export const noteTag = 'harness-directives';

export function directiveNote(found: Directives, parts: { role: string; rules: string; budget: readonly string[] }): string {
  const out: Array<string | null> = [
    found.lines.length === 0 ? null : `The Harness read these directive lines of the Prompt: ${found.lines.join(', ')}. They are orders of the user for this task, and they hold until the task is done. Their meaning:`,
    found.overseer ? parts.role : null,
    found.subagents.length === 0 ? null : `Subagents: each subagent runs on ${levelsText(found.subagents)}. Name the model and the effort in each Agent call.`,
    countsText(found.minAgents, found.maxAgents),
    found.overseers.length === 0
      ? null
      : `Handoff: you can hand this task to a new overseer when that saves usage, or when the task needs a stronger overseer. The new overseer runs on ${levelsText(found.overseers)}. Start it with the tool mcp__harness__new_session, with the model, the effort, and a Prompt that stands alone: the task, the state of the work, the directive lines of the user that are not budget lines, and the budget lines that the tool mcp__harness__budget shows. Then stop your subagents, end your own budget with the action done of that tool, turn Keep going off if you turned it on, and end your own work.`,
    parts.budget.length === 0 ? null : ['Budget:', ...parts.budget.map((line) => `- ${line}`)].join('\n'),
    parts.budget.length === 0 ? null : parts.rules,
    found.errors.length === 0 ? null : ['The Harness did not understand these directive lines, so they have no effect. Tell the user at the start of your reply:', ...found.errors.map((error) => `- ${error.line}: ${error.reason}`)].join('\n'),
  ];
  return `<${noteTag}>\n${out.filter((part) => part !== null && part.trim() !== '').join('\n\n')}\n</${noteTag}>`;
}

export function withNote(text: string, note: string): string {
  const first = /^\s*\/([^\s/]+)/.exec(text)?.[1];
  return first !== undefined && directives[first] !== undefined ? `${note}\n\n${text}` : `${text}\n\n${note}`;
}

const notePattern = new RegExp(`\\s*<${noteTag}>[\\s\\S]*?</${noteTag}>\\s*`, 'g');

export const withoutNote = (text: string): string => (text.includes(`<${noteTag}>`) ? text.replace(notePattern, '') : text);
