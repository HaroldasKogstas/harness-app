import { expect, test } from 'vitest';
import { commandMarks, completed, menuQuery, menuRows, templated, type MenuCommand } from './SlashMenu.tsx';
import { argMarks } from './commandArgs.ts';

const command = (name: string): MenuCommand => ({ name, description: '', argumentHint: '', skill: true });

const commands = [command('team:my-grill'), command('mattpocock-skills:grilling'), command('mattpocock-skills:grill-with-docs'), command('mattpocock-skills:grill-me'), command('grill-notes')];

const names = (text: string): string[] => menuRows(commands, menuQuery({ parts: [{ kind: 'text', text }], cursor: text.length }), false).map((row) => row.name);

test('"/grill-" lists the names with "grill-", and a name that starts with the typed text comes before a name that only holds it', () => {
  expect(names('/grill')).toEqual(['mattpocock-skills:grilling', 'mattpocock-skills:grill-with-docs', 'mattpocock-skills:grill-me', 'grill-notes', 'team:my-grill']);
  expect(names('/grill-')).toEqual(['mattpocock-skills:grill-with-docs', 'mattpocock-skills:grill-me', 'grill-notes']);
  expect(names('/grill-m')).toEqual(['mattpocock-skills:grill-me']);
  expect(names('Use /grill-w')).toEqual(['mattpocock-skills:grill-with-docs']);
});

test('a name that the Engine sends two times shows one time, with the first entry', () => {
  const twice = [{ ...command('deploy'), description: 'First' }, command('build'), { ...command('deploy'), description: 'Second' }];
  expect(menuRows(twice, null, true).map((row) => [row.name, row.description])).toEqual([['deploy', 'First'], ['build', '']]);
});

test('a picked command name keeps the attached files of the Draft', () => {
  const image = { kind: 'file' as const, text: '' as const, name: 'shot.png', path: 'C:/data/attachments/s1/ab-shot.png', size: 2048, mime: 'image/png' };
  const draft = { parts: [{ kind: 'text' as const, text: 'Look at it, /gri' }, image], cursor: 16 };
  const query = menuQuery(draft);
  expect(query).toEqual({ mode: 'word', query: 'gri', from: 12 });
  expect(completed(draft, query ?? { mode: 'start', query: '', from: 0 }, 'grill-notes')).toEqual({ parts: [{ kind: 'text', text: 'Look at it, /grill-notes ' }, image], cursor: 25 });
});

test('the Prompt marks a real command name at its start, and a real skill name as a separate word later, and nothing else', () => {
  const list = [...commands, { name: 'model', description: '', argumentHint: '', skill: false }];
  const marked = (text: string): string[] => commandMarks(text, list).map(([from, to]) => text.slice(from, to));
  expect(marked('/mattpocock-skills:grill-me\nPlan the parser.')).toEqual(['/mattpocock-skills:grill-me']);
  expect(marked('/model opus')).toEqual(['/model']);
  expect(marked('Use /grill-notes and then /model, then /grill-notes, then /grill-notes')).toEqual(['/grill-notes', '/grill-notes']);
  expect(marked('/made-up-name /grill-notes')).toEqual(['/grill-notes']);
  expect(marked(' /model a/grill-notes /grill-not')).toEqual([]);
});

test('a directive gets the command color only at the start of a line, with spaces before it allowed, and its values get the argument color', () => {
  const list: MenuCommand[] = [{ name: 'weekly', description: '', argumentHint: '[aim/cap]', skill: false, directive: true }, { name: 'sub-min', description: '', argumentHint: '[model] [effort]', skill: false, directive: true }, { name: 'overseer', description: '', argumentHint: '', skill: false, directive: true }];
  const marked = (text: string): string[] => commandMarks(text, list).map(([from, to]) => text.slice(from, to));
  expect(marked('/overseer\n  /weekly 20/30\nKeep /weekly low, and /sub-min')).toEqual(['/overseer', '/weekly']);
  expect(marked('Fix the build /overseer')).toEqual([]);
  const text = 'Fix the build\n/sub-min opus high\n/weekly 20/30';
  expect(argMarks(text, list).map(([from, to]) => text.slice(from, to))).toEqual(['opus', 'high', '20/30']);
});

test('a Prompt template replaces the typed name at the start of a later line, keeps the files, and puts the caret at the end of its text', () => {
  const image = { kind: 'file' as const, text: '' as const, name: 'shot.png', path: 'C:/data/attachments/s1/ab-shot.png', size: 2048, mime: 'image/png' };
  const draft = { parts: [{ kind: 'text' as const, text: 'Fix the build\n/mic' }, image], cursor: 18 };
  const query = menuQuery(draft);
  expect(query).toEqual({ mode: 'line', query: 'mic', from: 14 });
  expect(templated(draft, query ?? { mode: 'start', query: '', from: 0 }, '/overseer\n/by 09:00')).toEqual({ parts: [{ kind: 'text', text: 'Fix the build\n/overseer\n/by 09:00' }, image], cursor: 33 });
});
