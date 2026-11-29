import { expect, test } from 'vitest';
import { commandMarks, completed, menuQuery, menuRows, type MenuCommand } from './SlashMenu.tsx';

const command = (name: string): MenuCommand => ({ name, description: '', argumentHint: '', skill: true });

const commands = [command('team:my-grill'), command('mattpocock-skills:grilling'), command('mattpocock-skills:grill-with-docs'), command('mattpocock-skills:grill-me'), command('grill-notes')];

const names = (text: string): string[] => menuRows(commands, menuQuery({ parts: [{ kind: 'text', text }], cursor: text.length }), false).map((row) => row.name);

test('"/grill-" lists the names with "grill-", and a name that starts with the typed text comes before a name that only holds it', () => {
  expect(names('/grill')).toEqual(['mattpocock-skills:grilling', 'mattpocock-skills:grill-with-docs', 'mattpocock-skills:grill-me', 'grill-notes', 'team:my-grill']);
  expect(names('/grill-')).toEqual(['mattpocock-skills:grill-with-docs', 'mattpocock-skills:grill-me', 'grill-notes']);
  expect(names('/grill-m')).toEqual(['mattpocock-skills:grill-me']);
  expect(names('Use /grill-w')).toEqual(['mattpocock-skills:grill-with-docs']);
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
