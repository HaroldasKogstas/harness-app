import type { z } from '@harness/extension-api';
import type { RebaseAction, RebaseRow, RebaseStep } from '../../shared.ts';

export type Action = z.infer<typeof RebaseAction>;
export type PlanRow = z.infer<typeof RebaseRow> & { action: Action; message: string | null; covers: readonly string[] };
export type Step = z.infer<typeof RebaseStep>;

export const actionNames: ReadonlyArray<[Action, string]> = [
  ['pick', 'Pick'],
  ['reword', 'Reword'],
  ['edit', 'Edit'],
  ['squash', 'Squash'],
  ['fixup', 'Fixup'],
  ['drop', 'Drop'],
];

export const actionLooks: Record<Action, string> = {
  pick: 'text-muted',
  reword: 'text-acc',
  edit: 'text-acc2',
  squash: 'text-lane-3',
  fixup: 'text-lane-5',
  drop: 'text-red',
};

export const joins = (action: Action): boolean => action === 'squash' || action === 'fixup';

export const fullMessage = (row: { subject: string; body: string }): string => (row.body === '' ? row.subject : `${row.subject}\n\n${row.body}`);

export function headOf(rows: readonly PlanRow[], index: number): number | null {
  const row = rows[index];
  if (row === undefined || row.action === 'drop') return null;
  for (let at = index; at >= 0; at--) {
    const item = rows[at];
    if (item !== undefined && item.action !== 'drop' && !joins(item.action)) return at;
  }
  return null;
}

export function chainOf(rows: readonly PlanRow[], head: number): PlanRow[] {
  const chain: PlanRow[] = [];
  for (let at = head + 1; at < rows.length; at++) {
    const row = rows[at];
    if (row === undefined || (row.action !== 'drop' && !joins(row.action))) break;
    if (row.action !== 'drop') chain.push(row);
  }
  return chain;
}

export type MessageKind = 'reword' | 'squash' | null;

export function messageKind(rows: readonly PlanRow[], head: number): MessageKind {
  const row = rows[head];
  if (row === undefined) return null;
  if (chainOf(rows, head).some((item) => item.action === 'squash')) return 'squash';
  return row.action === 'reword' ? 'reword' : null;
}

export function messageOf(rows: readonly PlanRow[], head: number): string {
  const row = rows[head];
  if (row === undefined) return '';
  const squashed = chainOf(rows, head).filter((item) => item.action === 'squash');
  if (row.message === null) return [row, ...squashed].map(fullMessage).join('\n\n');
  return [row.message, ...squashed.filter((item) => !row.covers.includes(item.sha)).map(fullMessage)].join('\n\n');
}

export function typeMessage(rows: readonly PlanRow[], head: number, message: string): PlanRow[] {
  const covers = chainOf(rows, head)
    .filter((item) => item.action === 'squash')
    .map((item) => item.sha);
  return rows.map((row, at) => (at === head ? { ...row, message, covers } : row));
}

export function stepsOf(rows: readonly PlanRow[]): Step[] {
  return rows.map((row, index) => ({ sha: row.sha, action: row.action, message: headOf(rows, index) === index && messageKind(rows, index) !== null ? messageOf(rows, index) : null }));
}

export function problemOf(rows: readonly PlanRow[]): string | null {
  const first = rows.find((row) => row.action !== 'drop');
  if (first === undefined) return 'Keep at least one commit.';
  if (joins(first.action)) return 'The oldest commit cannot join the commit before it. Pick it, or move it up.';
  for (let index = 0; index < rows.length; index++) {
    if (messageKind(rows, index) !== null && headOf(rows, index) === index && messageOf(rows, index).trim() === '') return `The commit ${rows[index]?.sha.slice(0, 7) ?? ''} needs a message.`;
  }
  return null;
}

export function firstChange(rows: readonly PlanRow[], initial: readonly { sha: string }[]): number | null {
  const index = rows.findIndex((row, at) => row.sha !== initial[at]?.sha || row.action !== 'pick');
  return index === -1 ? null : index;
}

export function changeOf(rows: readonly PlanRow[], initial: readonly { sha: string }[], merges = 0) {
  const first = firstChange(rows, initial);
  const from = first !== null && merges > 0 ? 0 : first;
  const touched = from === null ? [] : rows.slice(from);
  return {
    from,
    rewritten: touched.filter((row) => row.action !== 'drop' && !joins(row.action)).length,
    joined: touched.filter((row) => joins(row.action)).length,
    dropped: touched.filter((row) => row.action === 'drop').length,
    pushed: touched.filter((row) => row.pushed),
  };
}

export function setAction(rows: readonly PlanRow[], shas: ReadonlySet<string>, action: Action): PlanRow[] {
  return rows.map((row) => (shas.has(row.sha) ? { ...row, action } : row));
}

export function moveRows(rows: readonly PlanRow[], shas: ReadonlySet<string>, to: number): PlanRow[] {
  const moving = rows.filter((row) => shas.has(row.sha));
  const rest = rows.filter((row) => !shas.has(row.sha));
  const at = rows.slice(0, Math.max(0, to)).filter((row) => !shas.has(row.sha)).length;
  return [...rest.slice(0, at), ...moving, ...rest.slice(at)];
}

export function shiftRows(rows: readonly PlanRow[], shas: ReadonlySet<string>, step: 1 | -1): PlanRow[] {
  const places = rows.flatMap((row, index) => (shas.has(row.sha) ? [index] : []));
  if (places.length === 0) return [...rows];
  if (step > 0) {
    const last = Math.max(...places);
    return last >= rows.length - 1 ? [...rows] : moveRows(rows, shas, last + 2);
  }
  const first = Math.min(...places);
  return first <= 0 ? [...rows] : moveRows(rows, shas, first - 1);
}

const prefix = /^(fixup|squash|amend)! /;

export const hasAutosquash = (rows: readonly { subject: string }[]): boolean => rows.some((row) => prefix.test(row.subject));

export function autosquash(rows: readonly PlanRow[]): PlanRow[] {
  const result = [...rows];
  const moved = new Set<string>();
  for (const row of rows) {
    const kind = prefix.exec(row.subject)?.[1];
    if (kind === undefined) continue;
    let target = row.subject;
    while (prefix.test(target)) target = target.replace(prefix, '');
    const from = result.findIndex((item) => item.sha === row.sha);
    const at = result.findIndex((item, index) => index < from && item.sha !== row.sha && (item.subject === target || (target.length >= 4 && /^[0-9a-f]+$/.test(target) && item.sha.startsWith(target))));
    if (at === -1) continue;
    result.splice(from, 1);
    let place = at + 1;
    while (place < result.length && moved.has(result[place]?.sha ?? '')) place++;
    const head = result[at];
    if (kind === 'amend' && head !== undefined && row.body !== '') result[at] = { ...head, action: head.action === 'pick' ? 'reword' : head.action, message: row.body };
    result.splice(place, 0, { ...row, action: kind === 'squash' ? 'squash' : 'fixup' });
    moved.add(row.sha);
  }
  return result;
}

export const planRows = (rows: readonly z.infer<typeof RebaseRow>[]): PlanRow[] => rows.map((row) => ({ ...row, action: 'pick', message: null, covers: [] }));
