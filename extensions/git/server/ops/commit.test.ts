import { expect, test } from 'vitest';
import { authorList, joinMessage, mergeMessageText, readMergeMessage, splitMessage, templateText } from './commit.ts';

test('a message splits into the subject and the description, and joins back with one blank line', () => {
  expect(splitMessage('Fix the "odd" $HOME `case`\r\n\r\n\r\nFirst line\n\n  indented\n\n')).toEqual({ subject: 'Fix the "odd" $HOME `case`', description: 'First line\n\n  indented' });
  expect(splitMessage('Only a subject\n')).toEqual({ subject: 'Only a subject', description: '' });
  expect(splitMessage('')).toEqual({ subject: '', description: '' });
  expect(joinMessage('  Subject ', 'Body\r\n# kept\n\n')).toBe('Subject\n\nBody\n# kept');
  expect(joinMessage('Subject', ' \n ')).toBe('Subject');
});

test('the merge message of git shows with its Conflicts lines, and an edit in MERGE_MSG comes back exactly, with an end space or an end line', () => {
  expect(readMergeMessage("Merge branch 'topic' into main\n\n# Conflicts:\n#\ta.txt\n")).toEqual({ subject: "Merge branch 'topic' into main", description: '# Conflicts:\n#\ta.txt' });
  for (const [subject, description] of [['Merge ', '# Conflicts:\n'], ['', ''], ['Merge', ''], ['Merge', '\n\nBody\n\n']] as const) expect(readMergeMessage(mergeMessageText(subject, description))).toEqual({ subject, description });
});

test('a template drops its comment lines, and the authors sort by their commit count', () => {
  expect(templateText('# Write the why\nTicket: \n\n# end\n')).toBe('Ticket:');
  expect(templateText('# only comments\n')).toBe('');
  expect(authorList('B <b@x>\nA <a@x>\nB <b@x>\n <>\n\nC <c@x>\nA <a@x>\nB <b@x>\n')).toEqual(['B <b@x>', 'A <a@x>', 'C <c@x>']);
});
