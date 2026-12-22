import { expect, test } from 'vitest';
import { autosquash, changeOf, messageOf, moveRows, planRows, problemOf, setAction, shiftRows, stepsOf, typeMessage, type PlanRow } from './plan.ts';

const row = (sha: string, subject = `Subject ${sha}`, body = '', pushed = false): PlanRow => ({ ...planRows([{ sha: sha.repeat(8), subject, body, author: 'Ann', time: 0, pushed }])[0]!, sha: sha.repeat(8) });
const shas = (rows: readonly PlanRow[]): string => rows.map((item) => `${item.sha[0]}:${item.action}`).join(' ');
const pick = (...ids: string[]): Set<string> => new Set(ids.map((id) => id.repeat(8)));

test('a squash plans the joined message on the head, a reword its own message, and a fixup no message', () => {
  let rows = [row('a', 'One', 'Body one'), row('b', 'Two'), row('c', 'Three'), row('d', 'Four'), row('e', 'Five')];
  rows = setAction(rows, pick('b'), 'squash');
  rows = setAction(rows, pick('c'), 'drop');
  rows = setAction(rows, pick('d'), 'reword');
  rows = setAction(rows, pick('e'), 'fixup');
  expect(stepsOf(rows).map((step) => step.message)).toEqual(['One\n\nBody one\n\nTwo', null, null, 'Four', null]);
  rows = rows.map((item) => (item.sha.startsWith('d') ? { ...item, message: 'Four, new' } : item));
  expect(stepsOf(rows)[3]?.message).toBe('Four, new');
});

test('a typed reword and then a squash join the typed text with the squashed message, and a typed joined message stays', () => {
  let rows = setAction([row('a', 'One'), row('b', 'Two'), row('c', 'Three')], pick('a'), 'reword');
  rows = typeMessage(rows, 0, 'One, typed');
  rows = setAction(rows, pick('b'), 'squash');
  expect(messageOf(rows, 0)).toBe('One, typed\n\nTwo');
  rows = typeMessage(rows, 0, 'All typed');
  expect(stepsOf(rows)[0]?.message).toBe('All typed');
  rows = setAction(rows, pick('c'), 'squash');
  expect(stepsOf(rows)[0]?.message).toBe('All typed\n\nThree');
});

test('a squash after a dropped commit joins the commit before the drop', () => {
  const rows = setAction(setAction([row('a', 'One'), row('b'), row('c', 'Three')], pick('b'), 'drop'), pick('c'), 'squash');
  expect(stepsOf(rows)[0]?.message).toBe('One\n\nThree');
});

test('the problems of a plan', () => {
  expect(problemOf(setAction([row('a'), row('b')], pick('a', 'b'), 'drop'))).toBe('Keep at least one commit.');
  expect(problemOf(setAction([row('a'), row('b')], pick('a'), 'fixup'))).toMatch('oldest commit');
  expect(problemOf(setAction([row('a'), row('b')], pick('a'), 'drop').map((item) => (item.sha.startsWith('b') ? { ...item, action: 'reword' as const, message: ' ' } : item)))).toMatch('needs a message');
  expect(problemOf([row('a'), row('b')])).toBeNull();
});

test('a move puts the rows at the place, and a shift moves a block one step', () => {
  const rows = [row('a'), row('b'), row('c'), row('d')];
  expect(shas(moveRows(rows, pick('a'), 3))).toBe('b:pick c:pick a:pick d:pick');
  expect(shas(moveRows(rows, pick('d'), 0))).toBe('d:pick a:pick b:pick c:pick');
  expect(shas(moveRows(rows, pick('b', 'c'), 4))).toBe('a:pick d:pick b:pick c:pick');
  expect(shas(shiftRows(rows, pick('b', 'c'), 1))).toBe('a:pick d:pick b:pick c:pick');
  expect(shas(shiftRows(rows, pick('b', 'c'), -1))).toBe('b:pick c:pick a:pick d:pick');
  expect(shas(shiftRows(rows, pick('d'), 1))).toBe('a:pick b:pick c:pick d:pick');
  expect(shas(shiftRows(rows, pick('a'), -1))).toBe('a:pick b:pick c:pick d:pick');
});

test('autosquash moves each fixup!, squash!, and amend! commit after its target', () => {
  const rows = [row('a', 'Add parser'), row('b', 'Add view'), row('c', 'fixup! Add parser'), row('d', 'squash! Add view'), row('e', 'fixup! fixup! Add parser'), row('f', 'amend! Add view', 'Add the view\n\nWith a body'), row('g', 'fixup! Not here')];
  const result = autosquash(rows);
  expect(shas(result)).toBe('a:pick c:fixup e:fixup b:reword d:squash f:fixup g:pick');
  expect(result.find((item) => item.sha.startsWith('b'))?.message).toBe('Add the view\n\nWith a body');
  expect(shas(autosquash([row('a', `fixup! ${'b'.repeat(8)}`), row('b', 'Target')]))).toBe('a:pick b:pick');
  expect(shas(autosquash([row('b', 'Target'), row('a', `fixup! ${'b'.repeat(6)}`)]))).toBe('b:pick a:fixup');
});

test('the change counts start at the first changed row and name the pushed commits there', () => {
  const initial = [row('a', 'One', '', true), row('b', 'Two', '', true), row('c'), row('d')];
  const rows = setAction(moveRows(initial, pick('d'), 2), pick('c'), 'drop');
  const change = changeOf(rows, initial);
  expect(change.from).toBe(2);
  expect(change.rewritten).toBe(1);
  expect(change.dropped).toBe(1);
  expect(change.pushed).toEqual([]);
  expect(changeOf(setAction(initial, pick('b'), 'fixup'), initial).pushed.map((item) => item.subject)).toEqual(['Two']);
  expect(changeOf(initial, initial).from).toBeNull();
  expect(changeOf(rows, initial, 1).from).toBe(0);
});
